import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { verseLabel } from '@/bible/books';
import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { Icon, usePalette } from '@/auth/kit';
import { timeAgo } from '@/feed/types';
import { useTheme } from '@/hooks/use-theme';

type Answer = { id: string; body: string; verses: string[]; helpful: boolean; leader: boolean; role: string | null; score: number; at: string; church: string | null; tradition: string | null; mine: boolean; myVote: number; author: { name: string; username: string | null } };
type Detail = { question: { id: string; title: string; body: string | null; verses: string[]; answered: boolean; at: string; mine: boolean; author: { name: string | null; username: string | null; anonymous: boolean } }; answers: Answer[] };

/** One question with its answers. Each answer says who gave it, so you can weigh it. */
export function QuestionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const theme = useTheme();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [d, setD] = useState<Detail | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const gate = () => router.push('/sign-in' as never);

  const load = useCallback(async () => {
    try {
      setD(await api<Detail>(`/v1/questions/${id}`, { auth: !!me }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [id, me]);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(fn: () => Promise<unknown>) {
    setError('');
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }
  const vote = (a: Answer, value: 1 | -1) => (me ? act(() => api(`/v1/answers/${a.id}/vote`, { method: 'PUT', body: { value: a.myVote === value ? 0 : value } })) : gate());
  async function send() {
    if (!me) return gate();
    if (text.trim().length < 5) return setError(L('Write a little more.', 'Andika zaidi kidogo.'));
    setBusy(true);
    await act(async () => {
      await api(`/v1/questions/${id}/answers`, { body: { body: text.trim() } });
      setText('');
    });
    setBusy(false);
  }

  const q = d?.question;
  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 6 }}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/qa'))} accessibilityRole="button" accessibilityLabel={L('Back', 'Rudi')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="back" color={p.text} />
          </Pressable>
          <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: '700', color: p.text }}>{L('Question', 'Swali')}</Text>
        </View>
      </SafeAreaView>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            {q ? (
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 22, fontWeight: '800', color: p.text }}>{q.title}</Text>
                {q.body ? <Text style={{ fontSize: 15, lineHeight: 22, color: p.text }}>{q.body}</Text> : null}
                {q.verses.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {q.verses.map((v) => (
                      <Pressable key={v} onPress={() => router.push({ pathname: '/reader', params: { ref: v } } as never)} style={{ minHeight: 30, paddingHorizontal: 10, borderRadius: 15, backgroundColor: p.tealSoft, justifyContent: 'center' }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: p.tealInk }}>{verseLabel(v, lang)}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                <Text style={{ fontSize: 12, color: p.text2 }}>{q.author.anonymous ? L('Anonymous', 'Asiyejulikana') : q.author.name} · {timeAgo(q.at, lang)}</Text>
              </View>
            ) : (
              <Text style={{ color: p.text2 }}>{error}</Text>
            )}
            {d?.answers.map((a) => (
              <View key={a.id} style={{ backgroundColor: p.card, borderRadius: 16, borderWidth: 1, borderColor: a.helpful ? p.success : p.line, padding: 12, gap: 6 }}>
                {a.helpful ? <Text style={{ fontSize: 12, fontWeight: '800', color: p.success }}>✓ {L('Marked helpful by the person who asked', 'Imewekwa kuwa ya msaada na aliyeuliza')}</Text> : null}
                <Text style={{ fontSize: 13, fontWeight: '800', color: p.text }}>
                  {a.author.name}{a.leader && a.role ? ` · ${a.role}` : ''}
                  <Text style={{ fontWeight: '400', color: p.text2 }}>{a.church ? ` · ${a.church}` : ''}{a.tradition ? ` · ${a.tradition}` : ''}</Text>
                </Text>
                <Text style={{ fontSize: 15, lineHeight: 22, color: p.text }}>{a.body}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {([1, -1] as const).map((v) => (
                    <Pressable key={v} onPress={() => vote(a, v)} accessibilityRole="button" accessibilityLabel={v === 1 ? L('Helpful', 'Inasaidia') : L('Not helpful', 'Haisaidii')} accessibilityState={{ selected: a.myVote === v }} style={{ minHeight: 40, minWidth: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: a.myVote === v ? p.tealSoft : 'transparent' }}>
                      <Text style={{ fontSize: 16, color: a.myVote === v ? p.tealInk : p.text2 }}>{v === 1 ? '▲' : '▼'}</Text>
                    </Pressable>
                  ))}
                  <Text style={{ fontWeight: '700', color: p.text2 }}>{a.score}</Text>
                  <View style={{ flex: 1 }} />
                  {q?.mine && !a.mine ? (
                    <Pressable onPress={() => act(() => api(`/v1/answers/${a.id}/helpful`, { method: 'PUT', body: { on: !a.helpful } }))} accessibilityRole="button" style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 8 }}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: p.success }}>{a.helpful ? L('Undo helpful', 'Ondoa') : `✓ ${L('Mark as helpful', 'Weka ya msaada')}`}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ))}
            {d && d.answers.length === 0 ? <Text style={{ color: p.text2 }}>{L('No answers yet. Be the first to answer.', 'Hakuna majibu bado. Kuwa wa kwanza kujibu.')}</Text> : null}
            {error && q ? <Text style={{ color: p.danger }}>{error}</Text> : null}
            <View style={{ gap: 8 }}>
              <TextInput accessibilityLabel={L('Your answer', 'Jibu lako')} multiline placeholder={me ? L('Write your answer…', 'Andika jibu lako…') : L('Sign in to answer', 'Ingia ili ujibu')} placeholderTextColor={p.text2} value={text} onChangeText={setText} maxLength={3000} editable={!!me} style={{ minHeight: 90, borderWidth: 1.5, borderColor: p.line, borderRadius: 14, padding: 12, fontSize: 15, color: p.text, backgroundColor: p.card, textAlignVertical: 'top' }} />
              <Pressable onPress={send} disabled={busy} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 24, backgroundColor: p.teal, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
                <Text style={{ color: p.onTeal, fontWeight: '800' }}>{me ? L('Post answer', 'Tuma jibu') : L('Sign in', 'Ingia')}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}
