import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError, errorText, mediaUrl, uploadImage } from '@/auth/api';
import { useAuth, type Me } from '@/auth/context';
import { countryByCode } from '@/auth/countries';
import { useT } from '@/auth/i18n';
import { Icon, Note, usePalette } from '@/auth/kit';
import { BrandMark } from '@/components/brand-mark';
import { TopWaves } from '@/components/waves';
import { ChurchSheet, type MyChurches } from './church-sheet';
import { contactStatus, ContactSheet, useNow, type Channel, type PendingChange } from './contact-change';
import { Badge, ContactField, Field, NavCard, SaveButton, SectionHeader, SmallButton } from './edit-fields';
import { initialsOf } from './tokens';

const USERNAME = /^[a-z0-9_.]{3,30}$/;
const BIO_MAX = 300; // same limit as the backend
const NAME_MAX = 80;

type UsernameState = 'same' | 'checking' | 'available' | 'taken' | 'invalid';

/** Name, username and bio: what "Save changes" sends. Photo, church and contact save on their own. */
function useProfileForm(me: Me | null) {
  const [name, setName] = useState(me?.name && !me.name.includes('@') ? me.name : '');
  const [username, setUsername] = useState(me?.username ?? '');
  const [bio, setBio] = useState(me?.bio ?? '');
  const [lookup, setLookup] = useState<{ name: string; available: boolean } | null>(null);

  const uname = username.trim().toLowerCase();
  const same = uname === (me?.username ?? '');
  const wellFormed = USERNAME.test(uname);
  useEffect(() => {
    if (same || !wellFormed) return;
    let live = true;
    const id = setTimeout(() => {
      api<{ available: boolean }>(`/v1/auth/username/${encodeURIComponent(uname)}`, { auth: false })
        .then((r) => live && setLookup({ name: uname, available: r.available }))
        .catch(() => live && setLookup({ name: uname, available: true })); // offline: the server checks again on save
    }, 400);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [uname, same, wellFormed]);
  const unameState: UsernameState = same ? 'same' : !wellFormed ? 'invalid' : lookup?.name === uname ? (lookup.available ? 'available' : 'taken') : 'checking';

  const nameChanged = name.trim() !== (me?.name ?? '');
  const bioChanged = bio.trim() !== (me?.bio ?? '');
  const unameChanged = uname !== (me?.username ?? '');
  const nameError = name.trim().length < 2 ? 'name' : '';
  const dirty = nameChanged || bioChanged || unameChanged;
  const valid = !nameError && unameState !== 'invalid' && unameState !== 'taken' && unameState !== 'checking';
  return { name, setName, username, setUsername, bio, setBio, uname, unameState, nameChanged, bioChanged, unameChanged, nameError, dirty, valid };
}

/** Profile photo: pick (square crop on phones), upload (checked and virus-scanned by the server), then set. */
function usePhoto(reload: () => Promise<unknown>) {
  const [uploadsOn, setUploadsOn] = useState<boolean | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'uploading' | 'checking' | 'saving'>('idle');
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ enabled: boolean }>('/v1/uploads/status', { auth: false }).then((r) => setUploadsOn(r.enabled)).catch(() => setUploadsOn(false));
  }, []);

  async function pick(): Promise<boolean> {
    setError('');
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
    if (r.canceled || !r.assets[0]) return false;
    setPreview(r.assets[0].uri);
    try {
      setState('uploading');
      let up = await uploadImage(r.assets[0].uri);
      // The virus scan may take a moment. Ask again a few times.
      for (let i = 0; up.status === 'checking' && i < 8; i++) {
        setState('checking');
        await new Promise((res) => setTimeout(res, 1500));
        const s = await api<{ status: 'ready' | 'checking' | 'refused'; reason?: string }>(`/v1/uploads/${up.id}`);
        if (s.status === 'refused') throw new ApiError(422, 'file_refused', s.reason ?? 'This photo was refused.');
        up = { ...up, status: s.status === 'ready' ? 'ready' : 'checking' };
      }
      if (up.status !== 'ready') throw new ApiError(0, 'still_checking', 'Your photo is still being checked. Try again in a minute.');
      setState('saving');
      await api('/v1/me/photo', { method: 'PUT', body: { mediaId: up.id } });
      await reload();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setPreview(null);
      setState('idle');
    }
  }

  async function remove(): Promise<boolean> {
    setError('');
    setState('saving');
    try {
      await api('/v1/me/photo', { method: 'PUT', body: { mediaId: null } });
      await reload();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setState('idle');
    }
  }
  return { uploadsOn, preview, state, error, pick, remove, busy: state !== 'idle' };
}

/** Yes/no question that works on phones and on the web. */
function ask(title: string, message: string, yes: string, no: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => Alert.alert(title, message, [{ text: no, style: 'cancel', onPress: () => resolve(false) }, { text: yes, style: 'destructive', onPress: () => resolve(true) }], { cancelable: true, onDismiss: () => resolve(false) }));
}

export function EditProfileScreen() {
  const p = usePalette();
  const { t, lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { me, reload } = useAuth();
  const form = useProfileForm(me);
  const photo = usePhoto(reload);

  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ form?: string; username?: string }>({});
  const [toast, setToast] = useState('');
  const [saved, setSaved] = useState(false);
  const [showNameError, setShowNameError] = useState(false);
  const [churches, setChurches] = useState<MyChurches | null>(null);
  const [churchSheet, setChurchSheet] = useState<'primary' | 'memberships' | null>(null);
  const [contactSheet, setContactSheet] = useState<Channel | null>(null);
  const [opens, setOpens] = useState(0); // a new key per opening, so the sheet starts fresh
  const openContact = (ch: Channel) => {
    setOpens((n) => n + 1);
    setContactSheet(ch);
  };
  const [pending, setPendingState] = useState<{ sms: PendingChange | null; email: PendingChange | null }>({ sms: null, email: null });
  const now = useNow(!!(pending.sms || pending.email));

  const loadChurches = useCallback(() => api<MyChurches>('/v1/me/churches').then(setChurches).catch(() => setChurches({ following: [], memberships: [] })), []);
  useEffect(() => {
    void loadChurches();
  }, [loadChurches]);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2600);
  };
  useEffect(() => () => void (toastTimer.current && clearTimeout(toastTimer.current)), []);

  // Leaving with unsaved name, username or bio asks first.
  const [discarded, setDiscarded] = useState(false);
  usePreventRemove(form.dirty && !busy && !discarded, ({ data }) => {
    void ask(L('Discard changes?', 'Acha mabadiliko?'), L('Your changes to name, username or bio are not saved.', 'Mabadiliko ya jina au maelezo hayajahifadhiwa.'), L('Discard', 'Acha'), L('Keep editing', 'Endelea')).then((yes) => {
      if (!yes) return;
      setDiscarded(true);
      setTimeout(() => navigation.dispatch(data.action), 0);
    });
  });
  const back = () => (router.canGoBack() ? router.back() : router.replace('/profile' as never));

  async function save() {
    setShowNameError(true);
    if (!form.dirty || !form.valid || busy) return;
    setBusy(true);
    setErrors({});
    const next: { form?: string; username?: string } = {};
    // Name and bio, then the username. One failing does not throw away the other.
    if (form.nameChanged || form.bioChanged) {
      try {
        await api('/v1/me/profile', { method: 'PATCH', body: { ...(form.nameChanged ? { name: form.name.trim() } : {}), ...(form.bioChanged ? { bio: form.bio.trim() } : {}) } });
      } catch (err) {
        next.form = errorText(err);
      }
    }
    if (form.unameChanged) {
      try {
        await api('/v1/me/username', { method: 'PATCH', body: { username: form.uname } });
      } catch (err) {
        next.username = errorText(err);
      }
    }
    const fresh = await reload();
    if (fresh) {
      // Put saved values back into the form so it is no longer "changed".
      form.setName(fresh.name ?? '');
      form.setBio(fresh.bio ?? '');
      if (!next.username) form.setUsername(fresh.username ?? '');
    }
    setErrors(next);
    setBusy(false);
    if (!next.form && !next.username) {
      setSaved(true);
      setTimeout(() => setSaved(false), 1400);
      const waiting = [pending.sms && L('phone number', 'namba ya simu'), pending.email && L('email', 'barua pepe')].filter(Boolean).join(L(' and ', ' na '));
      // The Save pill already says "Saved". A note only when a new phone or email still waits for its code.
      if (waiting) showToast(L(`Profile saved. Your new ${waiting} is saved only after you enter the code.`, `Wasifu umehifadhiwa. ${waiting} mpya itahifadhiwa baada ya kuweka namba.`));
    }
  }

  async function changePhoto() {
    if (await photo.pick()) showToast(L('Photo updated', 'Picha imebadilishwa'));
  }
  async function removePhoto() {
    if (!(await ask(L('Remove photo?', 'Ondoa picha?'), L('Your initials will show instead.', 'Herufi za jina lako zitaonekana badala yake.'), L('Remove', 'Ondoa'), L('Cancel', 'Ghairi')))) return;
    if (await photo.remove()) showToast(L('Photo removed', 'Picha imeondolewa'));
  }

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [0, 24], [0, 1], 'clamp') }));

  if (!me) {
    return (
      <View style={{ flex: 1, backgroundColor: p.sky, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={p.teal} />
      </View>
    );
  }

  const displayName = me.name && !me.name.includes('@') ? me.name : me.username ?? '';
  const photoUri = photo.preview ?? (me.image ? mediaUrl(me.image) : null);
  const primary = churches?.memberships.find((m) => m.status === 'active' && m.is_primary);
  const memberCount = churches?.memberships.length ?? 0;
  const phoneCountry = countryByCode(me.phone_country);

  const unameBadge =
    form.unameState === 'available' ? <Badge tone="success" icon="check">{L('Available', 'Linapatikana')}</Badge>
    : form.unameState === 'taken' ? <Badge tone="danger" icon="alert">{L('Taken', 'Limechukuliwa')}</Badge>
    : form.unameState === 'checking' ? <Badge tone="neutral">{L('Checking…', 'Inakagua…')}</Badge>
    : null;
  const unameError = errors.username || (form.unameState === 'invalid' ? L('Use 3 to 30 letters, numbers, dots or underscores.', 'Tumia herufi, namba, nukta au mstari wa chini, 3 hadi 30.') : form.unameState === 'taken' ? L('Someone already uses this username.', 'Jina hili tayari linatumika.') : '');

  const contactField = (channel: Channel) => {
    const isPhone = channel === 'sms';
    const waiting = pending[channel];
    const status = contactStatus(waiting, isPhone ? !!me.phone_number_verified : !!me.email_verified, now, L);
    // The server only sends the phone masked (••• ••• 222), never the whole number.
    const value = isPhone ? me.phone_masked ?? null : me.email ?? null;
    const codeOpen = waiting && now < waiting.expiresAt && !waiting.failed;
    const action = codeOpen ? L('Enter code', 'Weka namba') : value ? L('Change', 'Badilisha') : L('Add', 'Ongeza');
    const label = isPhone ? L('Phone number', 'Namba ya simu') : L('Email address', 'Barua pepe');
    const start = isPhone ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 10, marginRight: 2, borderRightWidth: 1, borderRightColor: p.line, alignSelf: 'stretch' }}>
        <Text style={{ fontSize: 18 }}>{phoneCountry.flag}</Text>
        <Text style={{ fontSize: 16, color: p.text2, fontVariant: ['tabular-nums'] }}>{me.phone_dial ?? phoneCountry.dial}</Text>
      </View>
    ) : <Icon name="mail" size={20} color={p.text2} />;
    return (
      <ContactField label={label} value={value} start={start} action={action} onPress={() => openContact(channel)}
        placeholder={isPhone ? L('Add a phone number', 'Ongeza namba ya simu') : L('Add an email', 'Ongeza barua pepe')}
        status={value || waiting ? <Badge tone={status.tone} icon={status.icon}>{status.label}</Badge> : null}
        helper={waiting ? `${L('New', 'Mpya')}: ${waiting.display}. ${codeOpen ? L('Waiting for the code.', 'Inasubiri namba ya uthibitisho.') : L('Not saved. Try again.', 'Haijahifadhiwa. Jaribu tena.')}` : undefined}
        a11y={`${label}: ${value ?? 'none'}, ${status.label}. ${action}`} />
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.sky }}>
      {/* Waves stay behind the top of the screen; the list scrolls over them. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 300 + insets.top, overflow: 'hidden' }}>
        <TopWaves height={300 + insets.top} />
      </View>

      {/* Top bar: back, the Fukweni mark, Save. It gets a background and a hairline once the list scrolls under it. */}
      <View style={{ paddingTop: insets.top, zIndex: 2 }}>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: p.sky, borderBottomWidth: 1, borderBottomColor: p.line }, barStyle]} />
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 }}>
          <Pressable onPress={back} accessibilityRole="button" accessibilityLabel={t.back} hitSlop={8}
            style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: p.card, transform: [{ scale: pressed ? 0.94 : 1 }] })}>
            <Icon name="back" color={p.text} />
          </Pressable>
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, alignItems: 'center' }} accessible accessibilityLabel="Fukweni">
            <BrandMark size={34} />
          </View>
          <SaveButton label={L('Save', 'Hifadhi')} doneLabel={L('Saved', 'Imehifadhiwa')} enabled={form.dirty && (form.valid || !!form.nameError)} busy={busy} done={saved} onPress={save} />
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
          contentContainerStyle={{ width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32 + insets.bottom, gap: 16 }}>
          <View style={{ gap: 4 }}>
            <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, fontWeight: '800', color: p.text, letterSpacing: -0.6 }}>{L('Edit profile', 'Hariri wasifu')}</Text>
            <Text style={{ fontSize: 15, lineHeight: 21, color: p.text2 }}>{L('Update your information and profile details.', 'Badilisha taarifa na maelezo ya wasifu wako.')}</Text>
          </View>
          {/* Photo */}
          <View style={{ alignItems: 'center', gap: 14, paddingVertical: 4 }}>
            <Pressable onPress={changePhoto} disabled={!photo.uploadsOn || photo.busy} accessibilityRole="button" accessibilityLabel={L('Change profile photo', 'Badilisha picha ya wasifu')}
              style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }] })}>
              <View style={{ width: 120, height: 120, borderRadius: 60, padding: 3, borderWidth: 2.5, borderColor: p.teal, backgroundColor: p.card }}>
                {photoUri ? (
                  <Image source={{ uri: photoUri }} style={{ flex: 1, borderRadius: 60 }} contentFit="cover" transition={150} accessibilityIgnoresInvertColors />
                ) : (
                  <View style={{ flex: 1, borderRadius: 60, backgroundColor: p.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontSize: 36, fontWeight: '700', color: p.tealInk }}>{initialsOf(displayName, me.username)}</Text>
                  </View>
                )}
                {photo.busy ? (
                  <View style={{ position: 'absolute', left: 3, top: 3, right: 3, bottom: 3, borderRadius: 60, backgroundColor: 'rgba(4,20,26,0.5)', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                    <ActivityIndicator color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '600' }}>{photo.state === 'checking' ? L('Checking…', 'Inakaguliwa…') : photo.state === 'saving' ? L('Saving…', 'Inahifadhi…') : L('Uploading…', 'Inapakia…')}</Text>
                  </View>
                ) : null}
              </View>
              {photo.uploadsOn ? (
                <View style={{ position: 'absolute', right: 0, bottom: 4, width: 38, height: 38, borderRadius: 19, backgroundColor: p.teal, borderWidth: 3, borderColor: p.sky, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="camera" size={18} color={p.onTeal} />
                </View>
              ) : null}
            </Pressable>
            {photo.uploadsOn ? (
              <View style={{ flexDirection: 'row', gap: 12, alignSelf: 'stretch', maxWidth: 380, width: '100%', marginHorizontal: 'auto' }}>
                <SmallButton title={me.image ? L('Change photo', 'Badilisha picha') : L('Add photo', 'Weka picha')} icon="image" onPress={changePhoto} busy={photo.busy} />
                {me.image ? <SmallButton title={L('Remove', 'Ondoa')} icon="trash" tone="danger" onPress={removePhoto} disabled={photo.busy} /> : null}
              </View>
            ) : photo.uploadsOn === false ? (
              <Text style={{ fontSize: 13, color: p.text2, textAlign: 'center' }}>{L('Profile photos are not open yet.', 'Picha za wasifu bado hazijafunguliwa.')}</Text>
            ) : null}
            {photo.error ? <View style={{ alignSelf: 'stretch' }}><Note>{photo.error}</Note></View> : null}
          </View>

          {/* Personal */}
          <SectionHeader icon="user" title={L('Personal information', 'Taarifa binafsi')} />
          <Field label={t.fullName} required icon="user" value={form.name} onChangeText={(v) => { form.setName(v); setErrors((e) => ({ ...e, form: undefined })); }} onBlur={() => setShowNameError(true)}
            autoComplete="name" textContentType="name" autoCapitalize="words" maxLength={NAME_MAX} returnKeyType="next" placeholder={t.fullNamePh}
            error={showNameError && form.nameError ? L('Enter your full name (at least 2 letters).', 'Weka jina lako kamili (angalau herufi 2).') : undefined} />
          <Field label={L('Username', 'Jina la mtumiaji')} required icon="at" value={form.username} onChangeText={(v) => { form.setUsername(v.replace(/\s/g, '')); setErrors((e) => ({ ...e, username: undefined })); }}
            autoCapitalize="none" autoCorrect={false} autoComplete="username" maxLength={30} status={unameBadge} error={unameError || undefined} helper={t.usernameRules} />
          <Field label={t.bio} icon="info" value={form.bio} onChangeText={form.setBio} multiline max={BIO_MAX} placeholder={t.bioPh} helper={L('Shown on your public profile.', 'Inaonekana kwenye wasifu wako.')} />

          {/* Church */}
          <SectionHeader icon="church" title={L('Church information', 'Taarifa za kanisa')} />
          <NavCard icon="church" title={L('Primary church', 'Kanisa kuu')} sub={!churches ? L('Loading…', 'Inapakia…') : primary?.name ?? L('Not chosen yet', 'Bado halijachaguliwa')} onPress={() => setChurchSheet('primary')} />
          <NavCard icon="users" title={`${L('Other memberships', 'Makanisa mengine')}${churches ? ` (${Math.max(0, memberCount - (primary ? 1 : 0))})` : ''}`} sub={L('See and manage your churches', 'Ona na simamia makanisa yako')} onPress={() => setChurchSheet('memberships')} />

          {/* Contact */}
          <SectionHeader icon="call" title={L('Contact information', 'Mawasiliano')} />
          {contactField('sms')}
          {contactField('email')}
          {errors.form ? <Note>{errors.form}</Note> : null}
        </Animated.ScrollView>
      </KeyboardAvoidingView>

      {toast ? (
        <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOut.duration(160)} accessibilityLiveRegion="polite" accessibilityRole="alert"
          style={{ position: 'absolute', left: 16, right: 16, bottom: Math.max(insets.bottom, 12) + 8, maxWidth: 560, alignSelf: 'center', flexDirection: 'row', gap: 10, alignItems: 'center', padding: 14, borderRadius: 14, backgroundColor: p.successBg, borderWidth: 1, borderColor: p.success }}>
          <Icon name="check" size={20} color={p.success} />
          <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: p.success }}>{toast}</Text>
        </Animated.View>
      ) : null}

      <ChurchSheet mode={churchSheet ?? 'primary'} visible={!!churchSheet} onClose={() => setChurchSheet(null)} data={churches} onChanged={loadChurches} />
      {(['sms', 'email'] as const).map((ch) => (
        <ContactSheet key={`${ch}-${opens}`} channel={ch} visible={contactSheet === ch} onClose={() => setContactSheet(null)} pending={pending[ch]}
          setPending={(v) => setPendingState((s) => ({ ...s, [ch]: v }))} onChanged={reload} defaultCountry={me.phone_country} />
      ))}
    </View>
  );
}
