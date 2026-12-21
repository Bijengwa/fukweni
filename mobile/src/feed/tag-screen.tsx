import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { Icon, usePalette } from '@/auth/kit';
import { useTheme } from '@/hooks/use-theme';
import { PostCard } from './post-card';
import type { Post } from './types';

/** Every public post with one #tag, newest first. */
export function TagScreen() {
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const tag = String(useLocalSearchParams<{ tag: string }>().tag ?? '').replace(/^#/, '').toLowerCase();
  const [posts, setPosts] = useState<Post[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const url = (cursor?: string | null) => {
    const q = new URLSearchParams({ tag });
    if (cursor) q.set('cursor', cursor);
    return `/v1/feed?${q.toString()}`;
  };

  useEffect(() => {
    let live = true;
    api<{ posts: Post[]; next: string | null }>(url(), { auth: !!me })
      .then((r) => { if (live) { setPosts(r.posts); setNext(r.next); } })
      .catch((err) => live && setError(errorText(err)))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tag, me]);

  function more() {
    if (!next) return;
    api<{ posts: Post[]; next: string | null }>(url(next), { auth: !!me })
      .then((r) => { setPosts((old) => [...old, ...r.posts]); setNext(r.next); })
      .catch((err) => setError(errorText(err)));
  }

  const change = (post: Post) => (n: Post | null) => setPosts((old) => (n ? old.map((x) => (x.id === post.id ? n : x)) : old.filter((x) => x.id !== post.id)));

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, minHeight: 52 }}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={L('Back', 'Rudi')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="back" color={p.text} />
          </Pressable>
          <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, fontSize: 20, fontWeight: '800', color: p.text, letterSpacing: -0.3 }}>#{tag}</Text>
        </View>
      </SafeAreaView>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(x) => x.id}
          renderItem={({ item }) => <PostCard post={item} onChange={change(item)} />}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          contentContainerStyle={{ paddingTop: 8, paddingBottom: 60 }}
          onEndReachedThreshold={0.6}
          onEndReached={more}
          ListEmptyComponent={<Text style={{ textAlign: 'center', color: p.text2, padding: 32, fontSize: 15 }}>{error || L('No posts with this tag yet.', 'Hakuna machapisho yenye tagi hii bado.')}</Text>}
        />
      )}
    </View>
  );
}
