import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { Icon, usePalette } from '@/auth/kit';
import { useTheme } from '@/hooks/use-theme';
import { timeAgo } from '@/feed/types';

type Church = {
  id: string; name: string; handle: string | null; bio: string | null; verified: boolean; tradition: { en: string; sw: string } | null;
  address: string | null; region: string | null; district: string | null; ward: string | null; languages: string[]; founded: number | null;
  phone: string | null; email: string | null; website: string | null; followers: number; members: number; following: boolean; membership: 'active' | 'pending' | null;
  schedule: { id: string; weekday: number; name: string; start: string; end: string | null; language: string | null }[];
  posts: { id: string; kind: string; title: string | null; body: string; at: string; amens: number; comments: number }[];
};
const DAYS = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  sw: ['Jumapili', 'Jumatatu', 'Jumanne', 'Jumatano', 'Alhamisi', 'Ijumaa', 'Jumamosi'],
};

/** One church: who they are, when they meet, how to reach them, follow and ask to join. */
export function ChurchPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [church, setChurch] = useState<Church | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const load = useCallback(async () => {
    try {
      const r = await api<{ church: Church }>(`/v1/churches/${id}`, { auth: !!me });
      setChurch(r.church);
      if (me) api<{ permissions: string[] }>(`/v1/churches/${id}/my-access`).then((a) => setCanManage(a.permissions.length > 0)).catch(() => setCanManage(false));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [id, me]);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(path: string, method: string) {
    if (!me) return router.push('/sign-in' as never);
    setBusy(true);
    setError('');
    try {
      await api(path, { method });
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const Btn = ({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) => (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" style={{ flex: 1, minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? p.teal : p.card, borderWidth: 1.5, borderColor: p.teal, opacity: busy ? 0.6 : 1 }}>
      <Text style={{ fontWeight: '800', color: primary ? p.onTeal : p.tealInk }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 4 }}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/churches' as never))} accessibilityRole="button" accessibilityLabel={L('Back', 'Rudi')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="back" color={p.text} />
          </Pressable>
          <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, fontSize: 18, fontWeight: '800', color: p.text }}>{church?.name ?? L('Church', 'Kanisa')}</Text>
        </View>
      </SafeAreaView>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : !church ? (
        <Text style={{ textAlign: 'center', color: p.text2, padding: 32, fontSize: 15 }}>{error}</Text>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 80 }}>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 24, fontWeight: '800', color: p.text }}>{church.name}</Text>
            <Text style={{ fontSize: 13, color: p.text2 }}>
              {[church.tradition?.[lang], church.ward, church.region].filter(Boolean).join(' · ')}
              {church.verified ? `  ✓ ${L('Verified', 'Imethibitishwa')}` : `  · ${L('Not verified yet', 'Bado haijathibitishwa')}`}
            </Text>
            <Text style={{ fontSize: 13, color: p.text2 }}>{church.followers} {L('followers', 'wafuasi')} · {church.members} {L('members', 'washirika')}</Text>
            {church.bio ? <Text style={{ fontSize: 15, lineHeight: 22, color: p.text, marginTop: 4 }}>{church.bio}</Text> : null}
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn primary={!church.following} label={church.following ? L('Following ✓', 'Unafuata ✓') : L('Follow', 'Fuata')} onPress={() => act(`/v1/churches/${church.id}/follow`, church.following ? 'DELETE' : 'PUT')} />
            <Btn
              primary={!church.membership}
              label={church.membership === 'active' ? L('Member ✓', 'Mshirika ✓') : church.membership === 'pending' ? L('Request sent · cancel', 'Ombi limetumwa · futa') : L('Ask to join', 'Omba kujiunga')}
              onPress={() => act(`/v1/churches/${church.id}/join`, church.membership ? 'DELETE' : 'POST')}
            />
          </View>
          {church.membership === 'pending' ? <Text style={{ fontSize: 13, color: p.text2 }}>{L('The church leaders will answer your request.', 'Viongozi wa kanisa watajibu ombi lako.')}</Text> : null}
          {error ? <Text accessibilityRole="alert" style={{ color: p.danger, fontSize: 14 }}>{error}</Text> : null}

          {canManage ? (
            <Pressable onPress={() => router.push({ pathname: '/church/manage/[id]', params: { id: church.id } } as never)} accessibilityRole="button" style={{ backgroundColor: p.card, borderWidth: 1, borderColor: p.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: p.text }}>{L('Manage this church', 'Simamia kanisa hili')}</Text>
                <Text style={{ fontSize: 12, color: p.text2 }}>{L('Post as the church, publish sermons, approve members', 'Weka posti, chapisha mahubiri, kubali washirika')}</Text>
              </View>
              <Text style={{ color: p.text2 }}>›</Text>
            </Pressable>
          ) : null}

          {church.schedule.length ? (
            <View style={{ backgroundColor: p.card, borderRadius: 16, borderWidth: 1, borderColor: p.line, padding: 14, gap: 8 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: p.text }}>{L('Service times', 'Ratiba ya ibada')}</Text>
              {church.schedule.map((s) => (
                <View key={s.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={{ flex: 1, fontSize: 14, color: p.text }}>{DAYS[lang][s.weekday]} · {s.name}</Text>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: p.tealInk }}>{s.start}{s.end ? `–${s.end}` : ''}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={{ backgroundColor: p.card, borderRadius: 16, borderWidth: 1, borderColor: p.line, padding: 14, gap: 8 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: p.text }}>{L('Find and contact', 'Mahali na mawasiliano')}</Text>
            {church.address ? <Text style={{ fontSize: 14, color: p.text }}>{[church.address, church.district, church.region].filter(Boolean).join(', ')}</Text> : null}
            {church.languages.length ? <Text style={{ fontSize: 13, color: p.text2 }}>{L('Languages', 'Lugha')}: {church.languages.join(', ')}</Text> : null}
            {church.founded ? <Text style={{ fontSize: 13, color: p.text2 }}>{L('Started in', 'Ilianza mwaka')} {church.founded}</Text> : null}
            {church.phone ? <Text onPress={() => Linking.openURL(`tel:${church.phone}`)} style={{ fontSize: 14, fontWeight: '700', color: p.tealInk }}>{church.phone}</Text> : null}
            {church.website && /^https:\/\//i.test(church.website) ? <Text onPress={() => Linking.openURL(church.website!)} style={{ fontSize: 14, fontWeight: '700', color: p.tealInk }}>{church.website}</Text> : null}
            {!church.address && !church.phone && !church.website ? <Text style={{ fontSize: 14, color: p.text2 }}>{L('This church has not added contacts yet.', 'Kanisa hili bado halijaweka mawasiliano.')}</Text> : null}
          </View>

          <Text style={{ fontSize: 16, fontWeight: '800', color: p.text }}>{L('From this church', 'Kutoka kanisani')}</Text>
          {church.posts.length === 0 ? <Text style={{ fontSize: 14, color: p.text2 }}>{L('No posts from this church yet.', 'Hakuna posti kutoka kanisa hili bado.')}</Text> : null}
          {church.posts.map((x) => (
            <Pressable key={x.id} onPress={() => router.push({ pathname: '/post/[id]', params: { id: x.id } } as never)} accessibilityRole="button" style={{ backgroundColor: p.card, borderRadius: 16, borderWidth: 1, borderColor: p.line, padding: 14, gap: 4 }}>
              {x.title ? <Text style={{ fontSize: 16, fontWeight: '700', color: p.text }}>{x.title}</Text> : null}
              <Text numberOfLines={4} style={{ fontSize: 14, color: p.text }}>{x.body}</Text>
              <Text style={{ fontSize: 12, color: p.text2 }}>{timeAgo(x.at, lang)} · {x.amens} Amen · {x.comments} {L('comments', 'maoni')}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
