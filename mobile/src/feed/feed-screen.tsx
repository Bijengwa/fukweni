import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { Icon, usePalette } from '@/auth/kit';
import { useUnread } from '@/notifications/use-unread';
import { useTheme } from '@/hooks/use-theme';
import { PostCard } from './post-card';
import type { Post } from './types';

const FILTERS: { key: Post['kind'] | 'all'; en: string; sw: string }[] = [
  { key: 'all', en: 'All', sw: 'Zote' },
  { key: 'sermon', en: 'Sermons', sw: 'Mahubiri' },
  { key: 'prayer_request', en: 'Prayer', sw: 'Maombi' },
  { key: 'testimony', en: 'Testimonies', sw: 'Ushuhuda' },
  { key: 'devotion', en: 'Devotions', sw: 'Tafakari' },
];

/** Mwanzo: the home feed. Open to everyone; posting needs an account. */
export function FeedScreen() {
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const unread = useUnread(!!me);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all');
  const [posts, setPosts] = useState<Post[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const load = useCallback(
    async (cursor?: string | null) => {
      setError('');
      try {
        const q = new URLSearchParams();
        if (cursor) q.set('cursor', cursor);
        if (filter !== 'all') q.set('kind', filter);
        const r = await api<{ posts: Post[]; next: string | null }>(`/v1/feed${q.toString() ? `?${q.toString()}` : ''}`, { auth: !!me });
        setPosts((old) => (cursor ? [...old, ...r.posts] : r.posts));
        setNext(r.next);
      } catch (err) {
        setError(errorText(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [filter, me],
  );
  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const change = (post: Post) => (n: Post | null) => setPosts((old) => (n ? old.map((x) => (x.id === post.id ? n : x)) : old.filter((x) => x.id !== post.id)));

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, minHeight: 50 }}>
          <Text accessibilityRole="header" style={{ flex: 1, fontSize: 22, fontWeight: '800', color: p.text, letterSpacing: -0.4 }}>Fukweni</Text>
          {me ? (
            <Pressable accessibilityRole="button" accessibilityLabel={unread ? L(`Notifications, ${unread} new`, `Arifa, mpya ${unread}`) : L('Notifications', 'Arifa')} onPress={() => router.push('/notifications' as never)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: 4 }}>
              <Icon name="bell" size={24} color={p.text} />
              {unread ? (
                <View style={{ position: 'absolute', top: 6, right: 4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: p.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                  <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{unread > 9 ? '9+' : unread}</Text>
                </View>
              ) : null}
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel={L('Create a post', 'Andika chapisho')} onPress={() => router.push((me ? '/compose' : '/sign-in') as never)} style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: p.teal, justifyContent: 'center' }}>
            <Text style={{ color: p.onTeal, fontWeight: '700' }}>+ {L('Post', 'Andika')}</Text>
          </Pressable>
        </View>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={FILTERS}
          keyExtractor={(f) => f.key}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8, gap: 6 }}
          renderItem={({ item }) => {
            const on = item.key === filter;
            return (
              <Pressable onPress={() => setFilter(item.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ minHeight: 34, paddingHorizontal: 13, borderRadius: 17, borderWidth: 1, borderColor: on ? p.teal : p.line, backgroundColor: on ? p.teal : p.card, justifyContent: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: on ? p.onTeal : p.text }}>{item[lang]}</Text>
              </Pressable>
            );
          }}
        />
      </SafeAreaView>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(x) => x.id}
          renderItem={({ item }) => <PostCard post={item} onChange={change(item)} />}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          contentContainerStyle={{ paddingTop: 8, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
          onEndReachedThreshold={0.6}
          onEndReached={() => next && void load(next)}
          ListEmptyComponent={
            <Text style={{ textAlign: 'center', color: p.text2, padding: 32, fontSize: 15 }}>
              {error || L('No posts here yet. Be the first to share something.', 'Hakuna machapisho bado. Kuwa wa kwanza kushiriki.')}
            </Text>
          }
        />
      )}
    </View>
  );
}
