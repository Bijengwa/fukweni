import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';

import { api, errorText, uploadImage } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { AuthShell, Box, Note, Primary, Title, usePalette } from '@/auth/kit';

const KINDS = [
  { key: 'text', en: 'Post', sw: 'Chapisho' },
  { key: 'prayer_request', en: 'Prayer request', sw: 'Ombi la maombi' },
  { key: 'testimony', en: 'Testimony', sw: 'Ushuhuda' },
  { key: 'devotion', en: 'Devotion', sw: 'Tafakari' },
] as const;

type Photo = { key: string; uri: string; state: 'sending' | 'ready' | 'checking' | 'failed'; id?: string; error?: string };
const MAX_PHOTOS = 4;

/** Write a post. For people aged 18 and over; younger users can read, say Amen and comment. */
export function ComposeScreen() {
  const p = usePalette();
  const { lang } = useT();
  const router = useRouter();
  const { me, loading } = useAuth();
  const [kind, setKind] = useState<(typeof KINDS)[number]['key']>('text');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photosOn, setPhotosOn] = useState(false);
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  useEffect(() => {
    if (!loading && !me) router.replace('/sign-in' as never);
  }, [loading, me, router]);

  // The photo button shows only when the server has uploads turned on.
  useEffect(() => {
    api<{ enabled: boolean }>('/v1/uploads/status', { auth: false }).then((r) => setPhotosOn(r.enabled)).catch(() => undefined);
  }, []);

  async function addPhotos() {
    setError('');
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) return;
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room, quality: 0.8 });
    if (r.canceled) return;
    for (const a of r.assets.slice(0, room)) {
      const key = `${Date.now()}-${Math.random()}`;
      setPhotos((old) => [...old, { key, uri: a.uri, state: 'sending' }]);
      const set = (patch: Partial<Photo>) => setPhotos((old) => old.map((x) => (x.key === key ? { ...x, ...patch } : x)));
      uploadImage(a.uri)
        .then((u) => set({ id: u.id, state: u.status === 'ready' ? 'ready' : 'checking' }))
        .catch((e) => set({ state: 'failed', error: errorText(e) }));
    }
  }
  const removePhoto = (ph: Photo) => {
    setPhotos((old) => old.filter((x) => x.key !== ph.key));
    if (ph.id) void api(`/v1/media/${ph.id}`, { method: 'DELETE' }).catch(() => undefined);
  };

  async function submit() {
    const ready = photos.filter((x) => x.state === 'ready' && x.id);
    if (photos.some((x) => x.state === 'sending')) return setError(L('Wait until the photos finish sending.', 'Subiri picha zimalize kutumwa.'));
    if (photos.some((x) => x.state === 'checking')) return setError(L('A photo is still being checked for safety. Try again in a minute.', 'Picha bado inakaguliwa kwa usalama. Jaribu tena baada ya dakika moja.'));
    if (photos.some((x) => x.state === 'failed')) return setError(L('Remove the photo that did not send, then post.', 'Ondoa picha iliyoshindwa kutumwa, kisha chapisha.'));
    if (body.trim().length < 2 && ready.length === 0) return setError(L('Write a few words or add a photo.', 'Andika maneno machache au weka picha.'));
    setBusy(true);
    setError('');
    try {
      await api('/v1/posts', { body: { kind, title: title.trim() || undefined, body: body.trim(), mediaIds: ready.map((x) => x.id) } });
      router.back();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  if (!me) return null;
  return (
    <AuthShell onBack={() => router.back()}>
      <Title>{L('New post', 'Chapisho jipya')}</Title>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {KINDS.map((k) => {
          const on = k.key === kind;
          return (
            <Pressable key={k.key} onPress={() => setKind(k.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: on ? p.teal : p.line, backgroundColor: on ? p.teal : p.card, justifyContent: 'center' }}>
              <Text style={{ fontWeight: '700', color: on ? p.onTeal : p.text }}>{k[lang]}</Text>
            </Pressable>
          );
        })}
      </View>
      <Box outside label={L('Title (optional)', 'Kichwa (si lazima)')} icon="info" maxLength={120} value={title} onChangeText={setTitle} />
      <Box outside label={L('What do you want to share?', 'Unataka kushiriki nini?')} icon="user" multiline maxLength={2000} value={body} onChangeText={setBody} style={{ minHeight: 120, textAlignVertical: 'top' }} />
      {photosOn ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {photos.map((ph) => (
              <View key={ph.key} style={{ width: 96, height: 96, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: ph.state === 'failed' ? p.danger : p.line, backgroundColor: p.card }}>
                <Image source={{ uri: ph.uri }} style={{ width: 96, height: 96, opacity: ph.state === 'ready' ? 1 : 0.5 }} />
                {ph.state === 'sending' ? <ActivityIndicator style={{ position: 'absolute', top: 38, left: 38 }} /> : null}
                {ph.state === 'checking' ? <Text style={{ position: 'absolute', bottom: 4, left: 4, right: 4, fontSize: 11, fontWeight: '700', color: p.text, textAlign: 'center' }}>{L('Checking…', 'Inakaguliwa…')}</Text> : null}
                <Pressable onPress={() => removePhoto(ph)} accessibilityRole="button" accessibilityLabel={L('Remove photo', 'Ondoa picha')} style={{ position: 'absolute', top: 2, right: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontWeight: '800' }}>×</Text>
                </Pressable>
              </View>
            ))}
          </View>
          {photos.some((x) => x.state === 'failed') ? <Note>{photos.find((x) => x.state === 'failed')?.error ?? ''}</Note> : null}
          {photos.length < MAX_PHOTOS ? (
            <Pressable onPress={() => void addPhotos()} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.teal, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: p.tealInk, fontWeight: '700' }}>+ {L('Add photo', 'Weka picha')} ({photos.length}/{MAX_PHOTOS})</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <Note>{error}</Note>
      <Primary title={L('Post', 'Chapisha')} onPress={submit} busy={busy} />
    </AuthShell>
  );
}
