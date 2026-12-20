import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { Icon, usePalette } from '@/auth/kit';
import { useTheme } from '@/hooks/use-theme';
import { PostCard } from '@/feed/post-card';
import type { Post } from '@/feed/types';

type Person = { username: string; name: string; bio: string | null; joined: string; posts: number; mine: boolean };

/** Someone's public page: their bio and their public posts. Under-18 accounts never have one. */
export function PersonPage({ username: fixed, header = true }: { username?: string; header?: boolean }) {
  const params = useLocalSearchParams<{ username: string }>();
  const username = fixed ?? params.username;
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [person, setPerson] = useState<Person | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const load = useCallback(
    async (cursor?: string | null) => {
      try {
        if (!cursor) {
          const a = await api<{ person: Person }>(`/v1/people/${username}`, { auth: !!me });
          setPerson(a.person);
        }
        const b = await api<{ posts: Post[]; next: string | null }>(`/v1/people/${username}/posts${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { auth: !!me });
        setPosts((old) => (cursor ? [...old, ...b.posts] : b.posts));
        setNext(b.next);
      } catch (err) {
        setError(errorText(err));
      } finally {
        setLoading(false);
      }
    },
    [username, me],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const body = loading ? (
    <ActivityIndicator style={{ marginTop: 40 }} />
  ) : !person ? (
    <Text style={{ textAlign: 'center', color: p.text2, padding: 32, fontSize: 15 }}>{error}</Text>
  ) : (
    <FlatList
      data={posts}
      keyExtractor={(x) => x.id}
      scrollEnabled={header}
      ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
      contentContainerStyle={{ paddingBottom: 80 }}
      onEndReachedThreshold={0.6}
      onEndReached={() => next && void load(next)}
      ListHeaderComponent={
        <View style={{ padding: 14, gap: 4 }}>
          <Text style={{ fontSize: 22, fontWeight: '800', color: p.text }}>{person.name}</Text>
          <Text style={{ fontSize: 14, color: p.text2 }}>@{person.username} · {person.posts} {L('posts', 'posti')}</Text>
          {person.bio ? <Text style={{ fontSize: 15, lineHeight: 22, color: p.text, marginTop: 6 }}>{person.bio}</Text> : null}
          <Text style={{ fontSize: 16, fontWeight: '800', color: p.text, marginTop: 12 }}>{person.mine ? L('My posts', 'Posti zangu') : L('Posts', 'Posti')}</Text>
        </View>
      }
      ListEmptyComponent={<Text style={{ color: p.text2, paddingHorizontal: 14, fontSize: 14 }}>{L('No public posts yet.', 'Hakuna posti za wazi bado.')}</Text>}
      renderItem={({ item }) => <PostCard post={item} onChange={(n) => setPosts((old) => (n ? old.map((o) => (o.id === n.id ? n : o)) : old.filter((o) => o.id !== item.id)))} />}
    />
  );
  if (!header) return body;
  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 4 }}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel={L('Back', 'Rudi')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="back" color={p.text} />
          </Pressable>
          <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, fontSize: 18, fontWeight: '800', color: p.text }}>@{username}</Text>
        </View>
      </SafeAreaView>
      {body}
    </View>
  );
}
