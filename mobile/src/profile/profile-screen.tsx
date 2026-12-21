import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Image } from 'expo-image';

import { api, mediaUrl } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { useBibleData } from '@/bible/store';
import { timeAgo } from '@/feed/types';
import { Banner, Chevron, GearIcon, Group, ICON, PIcon, RoundIcon, Row } from './parts';
import { initialsOf, SERIF, useTokens } from './tokens';

type MyPost = { id: string; kind: string; title: string | null; body: string; at: string; amens: number; comments: number };
type Mine = { following: { id: string; name: string }[]; memberships: { id: string; name: string; status: 'pending' | 'active' }[] };

const KIND = {
  en: { text: 'Post', testimony: 'Testimony', prayer_request: 'Prayer request', devotion: 'Devotion', sermon: 'Sermon', announcement: 'Notice', event: 'Event' } as Record<string, string>,
  sw: { text: 'Posti', testimony: 'Ushuhuda', prayer_request: 'Ombi la maombi', devotion: 'Tafakari', sermon: 'Mahubiri', announcement: 'Tangazo', event: 'Tukio' } as Record<string, string>,
};

/** Days in a row (up to today or yesterday) that a Bible chapter was marked as read. */
function streakOf(read: Record<string, string>): number {
  const days = new Set(Object.values(read));
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const d = new Date();
  if (!days.has(day(d))) d.setUTCDate(d.getUTCDate() - 1);
  let n = 0;
  while (days.has(day(d))) {
    n += 1;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return n;
}

/** Signed out: the prototype's "Sign in to see your profile" screen. */
export function GuestProfile() {
  const t = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const perks = [
    [ICON.chat, L('Post, comment and ask questions', 'Weka posti, toa maoni na uliza maswali')],
    [ICON.pin, L('Follow and check in at your church', 'Fuata kanisa lako na jiandikishe ibadani')],
    [ICON.book, L('Save verses and keep your streak', 'Hifadhi aya na endeleza siku zako za kusoma')],
  ] as const;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 110 }}>
        <Banner>
          <View style={{ position: 'absolute', right: 10, top: insets.top + 6 }}>
            <RoundIcon label={L('Settings', 'Mipangilio')} onPress={() => router.push('/settings' as never)}>
              <GearIcon />
            </RoundIcon>
          </View>
        </Banner>
        <View style={{ alignItems: 'center', paddingHorizontal: 24, paddingBottom: 20 }}>
          <View style={{ width: 88, height: 88, marginTop: -44 }}>
            <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: t.soft, borderWidth: 4, borderColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
              <PIcon d={ICON.user} size={38} />
            </View>
            <View style={{ position: 'absolute', right: 0, bottom: 2, width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: t.bg, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
              <PIcon d={ICON.lock} size={13} color={t.onAccent} />
            </View>
          </View>
          <Text accessibilityRole="header" style={{ marginTop: 14, fontFamily: SERIF, fontSize: 26, fontWeight: '600', lineHeight: 31, color: t.ink, textAlign: 'center' }}>{L('Sign in to see your profile', 'Ingia ili kuona wasifu wako')}</Text>
          <Text style={{ marginTop: 8, fontSize: 14, lineHeight: 21, color: t.muted, textAlign: 'center' }}>
            {L('Your posts, your church and your reading streak are kept here. The rest of Fukweni stays open to you.', 'Posti zako, kanisa lako na siku zako za kusoma zinahifadhiwa hapa. Sehemu nyingine za Fukweni zinabaki wazi kwako.')}
          </Text>
          <View style={{ width: '100%', gap: 10, marginTop: 20 }}>
            <Pressable onPress={() => router.push('/sign-in' as never)} accessibilityRole="button" style={{ height: 52, borderRadius: 26, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', shadowColor: '#0E7490', shadowOpacity: 0.22, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 3 }}>
              <Text style={{ color: t.onAccent, fontSize: 16, fontWeight: '700' }}>{L('Sign in', 'Ingia')}</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/sign-up' as never)} accessibilityRole="button" style={{ height: 52, borderRadius: 26, backgroundColor: t.surface, borderWidth: 1.5, borderColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: t.accent, fontSize: 16, fontWeight: '700' }}>{L('Create an account', 'Fungua akaunti')}</Text>
            </Pressable>
          </View>
          <View style={{ width: '100%', marginTop: 20, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 4 }}>
            {perks.map(([d, label], i) => (
              <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, borderBottomWidth: i === perks.length - 1 ? 0 : 1, borderBottomColor: t.line }}>
                <View style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: t.soft, alignItems: 'center', justifyContent: 'center' }}>
                  <PIcon d={d} />
                </View>
                <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: t.ink }}>{label}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

/** Signed in: banner, avatar, name, phone reminder, bio, three numbers, my churches, my posts. */
export function MyProfile() {
  const t = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { lang } = useT();
  const { me } = useAuth();
  const { data: bible } = useBibleData();
  const [posts, setPosts] = useState<MyPost[] | null>(null);
  const [mine, setMine] = useState<Mine | null>(null);
  const [tab, setTab] = useState<'posts' | 'prayer'>('posts');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  useFocusEffect(
    useCallback(() => {
      if (me?.username) {
        api<{ posts: MyPost[] }>(`/v1/people/${me.username}/posts`).then((r) => setPosts(r.posts)).catch(() => setPosts([]));
      } else setPosts([]);
      api<Mine>('/v1/me/churches').then(setMine).catch(() => undefined);
    }, [me?.username]),
  );

  const streak = useMemo(() => streakOf(bible.read), [bible.read]);
  const shown = (posts ?? []).filter((p) => (tab === 'prayer' ? p.kind === 'prayer_request' : true));
  const churches = mine ? [...mine.memberships.map((m) => ({ ...m, role: m.status === 'pending' ? L('Request sent', 'Ombi limetumwa') : L('My church', 'Kanisa langu') })), ...mine.following.filter((f) => !mine.memberships.some((m) => m.id === f.id)).map((f) => ({ id: f.id, name: f.name, role: L('Following', 'Unafuata') }))] : [];
  const needPhone = !!me && !me.phone_number_verified && !!me.phone_number;
  const name = me?.name && !me.name.includes('@') ? me.name : me?.username ?? '';

  const stat = (value: string, label: string, color?: string) => (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={{ fontSize: 16, fontWeight: '700', color: color ?? t.ink }}>{value}</Text>
      <Text style={{ fontSize: 11, color: t.muted }}>{label}</Text>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 110 }}>
        <Banner>
          <View style={{ position: 'absolute', right: 10, top: insets.top + 6, flexDirection: 'row', gap: 8 }}>
            <RoundIcon label={L('Settings', 'Mipangilio')} onPress={() => router.push('/settings' as never)}>
              <GearIcon />
            </RoundIcon>
          </View>
        </Banner>
        <View style={{ paddingHorizontal: 14, paddingBottom: 12, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -44 }}>
            <View>
              <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: '#8A4300', borderWidth: 4, borderColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
                {me?.image ? (
                  <Image source={{ uri: mediaUrl(me.image) }} style={{ width: 80, height: 80, borderRadius: 40 }} contentFit="cover" accessibilityLabel={L('Profile photo', 'Picha ya wasifu')} />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontSize: 28, fontWeight: '700' }}>{initialsOf(name, me?.username)}</Text>
                )}
              </View>
              <Pressable onPress={() => router.push('/edit-profile' as never)} accessibilityRole="button" accessibilityLabel={L('Change profile photo', 'Badilisha picha')} style={{ position: 'absolute', right: 2, bottom: 4, width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: t.bg, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
                <PIcon d="M4 8h3l2-3h6l2 3h3v11H4z" size={13} color={t.onAccent} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', gap: 6, paddingBottom: 6 }}>
              <Pressable onPress={() => router.push('/edit-profile' as never)} accessibilityRole="button" style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, justifyContent: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: t.ink }}>{L('Edit profile', 'Hariri wasifu')}</Text>
              </Pressable>
              <Pressable onPress={() => router.push('/compose' as never)} accessibilityRole="button" accessibilityLabel={L('New post', 'Posti mpya')} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={t.onAccent} strokeWidth={2.4} strokeLinecap="round">
                  <Path d="M12 5v14M5 12h14" />
                </Svg>
              </Pressable>
            </View>
          </View>

          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: t.ink }}>{name || me?.email}</Text>
            <Text style={{ fontSize: 13, color: t.muted }}>
              {me?.username ? `@${me.username}` : ''}
              {mine?.memberships.find((m) => m.status === 'active') ? ` · ${L('Member', 'Mshirika')}, ${mine.memberships.find((m) => m.status === 'active')!.name}` : ''}
            </Text>
          </View>

          {needPhone ? (
            <View style={{ backgroundColor: t.warnBg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 6 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.warn }}>{L('Verify your phone', 'Thibitisha simu yako')}</Text>
              <Text style={{ fontSize: 12.5, lineHeight: 18, color: t.warn }}>
                {me?.phone_check_due ? L('Please confirm your phone number with a code. It keeps your account safe.', 'Tafadhali thibitisha namba yako ya simu kwa msimbo. Inalinda akaunti yako.') : L('Confirm your phone number with a code. It takes a minute.', 'Thibitisha namba yako ya simu kwa msimbo. Inachukua dakika moja.')}
              </Text>
              <View style={{ flexDirection: 'row' }}>
                <Pressable onPress={() => router.push('/verify-phone' as never)} accessibilityRole="button" style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: t.accent, justifyContent: 'center' }}>
                  <Text style={{ color: t.onAccent, fontSize: 13, fontWeight: '700' }}>{L('Verify now', 'Thibitisha sasa')}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {me?.bio ? <Text style={{ fontSize: 14, lineHeight: 21, color: t.ink }}>{me.bio}</Text> : null}

          <View style={{ flexDirection: 'row', backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 12, paddingVertical: 8 }}>
            {stat(String(posts?.length ?? 0), L('Posts', 'Posti'))}
            {stat(String(mine ? mine.following.length + mine.memberships.filter((m) => !mine.following.some((f) => f.id === m.id)).length : 0), L('Following', 'Unafuata'))}
            {stat(`${streak} ${L(streak === 1 ? 'day' : 'days', 'siku')}`, L('Reading streak', 'Siku za kusoma'), t.warn)}
          </View>

          <Group>
            {churches.length === 0 ? (
              <Row icon={<PIcon d={ICON.pin} />} title={L('Find your church', 'Tafuta kanisa lako')} sub={L('Follow it or ask to join', 'Lifuate au omba kujiunga')} onPress={() => router.navigate('/churches' as never)} last />
            ) : (
              churches.map((c, i) => (
                <Row
                  key={c.id}
                  icon={<Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>{initialsOf(c.name.replace(/^Sample:\s*/, ''))}</Text>}
                  tint="#1FA7C4"
                  title={c.name}
                  sub={c.role}
                  onPress={() => router.push({ pathname: '/church/[id]', params: { id: c.id } } as never)}
                  last={i === churches.length - 1}
                />
              ))
            )}
          </Group>

          <View style={{ flexDirection: 'row', gap: 4, borderBottomWidth: 1, borderBottomColor: t.line }}>
            {([['posts', L('Posts', 'Posti')], ['prayer', L('Prayer requests', 'Maombi')]] as const).map(([k, label]) => (
              <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: tab === k ? t.accent : 'transparent' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: tab === k ? t.accent : t.muted }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Group>
            {shown.length === 0 ? (
              <Text style={{ padding: 12, fontSize: 13, color: t.muted }}>{tab === 'prayer' ? L('No prayer requests yet. Tap + and choose Prayer request.', 'Hakuna maombi bado. Gusa + kisha chagua Ombi la maombi.') : L('No posts yet. Tap + to share something.', 'Hakuna posti bado. Gusa + kushiriki kitu.')}</Text>
            ) : (
              shown.map((p, i) => (
                <Pressable key={p.id} onPress={() => router.push({ pathname: '/post/[id]', params: { id: p.id } } as never)} accessibilityRole="button" style={{ paddingHorizontal: 12, paddingVertical: 10, gap: 3, borderBottomWidth: i === shown.length - 1 ? 0 : 1, borderBottomColor: t.line }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: t.accent }}>{KIND[lang][p.kind] ?? p.kind} · {timeAgo(p.at, lang)}</Text>
                  <Text numberOfLines={4} style={{ fontSize: 14, lineHeight: 20, color: t.ink }}>{p.title ? `${p.title}\n` : ''}{p.body}</Text>
                  <Text style={{ fontSize: 12, color: t.muted }}>{p.amens} Amen · {p.comments} {L('comments', 'maoni')}</Text>
                </Pressable>
              ))
            )}
          </Group>
        </View>
      </ScrollView>
    </View>
  );
}
