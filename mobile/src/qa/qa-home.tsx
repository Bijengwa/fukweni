import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { usePalette } from '@/auth/kit';
import { useTheme } from '@/hooks/use-theme';
import { timeAgo } from '@/feed/types';

export type QItem = { id: string; title: string; body: string | null; verses: string[]; answered: boolean; answers: number; at: string; author: { name: string | null; username: string | null; anonymous: boolean }; top: { body: string; name: string; username: string | null; leader: boolean; role: string | null } | null };
type Topic = { code: string; en: string; sw: string };

/** Q/A: ask anyone, and see answers with who gave them. */
export function QaHome() {
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topic, setTopic] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<QItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  useEffect(() => {
    api<{ topics: Topic[] }>('/v1/topics', { auth: false }).then((r) => setTopics(r.topics)).catch(() => undefined);
  }, []);
  useEffect(() => {
    const id = setTimeout(() => setQuery(text.trim()), 350);
    return () => clearTimeout(id);
  }, [text]);

  const load = useCallback(
    async (cursor?: string | null) => {
      setError('');
      try {
        const q = new URLSearchParams();
        if (cursor) q.set('cursor', cursor);
        if (topic) q.set('topic', topic);
        if (query) q.set('q', query);
        const s = q.toString();
        const r = await api<{ questions: QItem[]; next: string | null }>(`/v1/questions${s ? `?${s}` : ''}`, { auth: false });
        setItems((old) => (cursor ? [...old, ...r.questions] : r.questions));
        setNext(r.next);
      } catch (err) {
        setError(errorText(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [topic, query],
  );
  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, minHeight: 50 }}>
          <Text accessibilityRole="header" style={{ flex: 1, fontSize: 22, fontWeight: '800', color: p.text }}>{L('Questions', 'Maswali')}</Text>
          <Pressable onPress={() => router.push((me ? '/ask' : '/sign-in') as never)} accessibilityRole="button" style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: p.teal, justifyContent: 'center' }}>
            <Text style={{ color: p.onTeal, fontWeight: '700' }}>+ {L('Ask', 'Uliza')}</Text>
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 12, paddingBottom: 6 }}>
          <TextInput accessibilityLabel={L('Search questions', 'Tafuta maswali')} placeholder={L('Search questions', 'Tafuta maswali')} placeholderTextColor={p.text2} value={text} onChangeText={setText} style={{ minHeight: 44, borderWidth: 1.5, borderColor: p.line, borderRadius: 14, paddingHorizontal: 14, fontSize: 15, color: p.text, backgroundColor: theme.background }} />
        </View>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={[{ code: '', en: 'All', sw: 'Yote' }, ...topics]}
          keyExtractor={(t) => t.code || 'all'}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8, gap: 6 }}
          renderItem={({ item }) => {
            const on = (topic ?? '') === item.code;
            return (
              <Pressable onPress={() => setTopic(item.code || null)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ minHeight: 34, paddingHorizontal: 13, borderRadius: 17, borderWidth: 1, borderColor: on ? p.teal : p.line, backgroundColor: on ? p.teal : p.card, justifyContent: 'center' }}>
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
          data={items}
          keyExtractor={(x) => x.id}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          contentContainerStyle={{ paddingTop: 8, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
          onEndReachedThreshold={0.6}
          onEndReached={() => next && void load(next)}
          ListEmptyComponent={<Text style={{ textAlign: 'center', color: p.text2, padding: 32, fontSize: 15 }}>{error || L('No questions here yet. Tap Ask to start one.', 'Hakuna maswali bado. Gusa Uliza kuanza.')}</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push({ pathname: '/question/[id]', params: { id: item.id } } as never)} accessibilityRole="button" style={{ backgroundColor: p.card, borderTopWidth: 1, borderBottomWidth: 1, borderColor: p.line, padding: 14, gap: 6 }}>
              <Text style={{ fontSize: 17, fontWeight: '700', color: p.text }}>{item.title}</Text>
              {item.body ? <Text numberOfLines={2} style={{ fontSize: 14, color: p.text2 }}>{item.body}</Text> : null}
              {item.top ? (
                <View style={{ backgroundColor: p.tealSoft, borderRadius: 12, padding: 10, gap: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: p.tealInk }}>{item.top.name}{item.top.leader && item.top.role ? ` · ${item.top.role}` : ''}</Text>
                  <Text numberOfLines={3} style={{ fontSize: 14, color: p.text }}>{item.top.body}</Text>
                </View>
              ) : (
                <Text style={{ fontSize: 13, fontWeight: '700', color: p.tealInk }}>{L('No answers yet · be the first to answer', 'Hakuna majibu bado · kuwa wa kwanza')}</Text>
              )}
              <Text style={{ fontSize: 12, color: p.text2 }}>
                {item.answered ? `✓ ${L('Answered', 'Imejibiwa')} · ` : ''}{item.answers} {L('answers', 'majibu')} · {item.author.anonymous ? L('Anonymous', 'Asiyejulikana') : item.author.name} · {timeAgo(item.at, lang)}
              </Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
