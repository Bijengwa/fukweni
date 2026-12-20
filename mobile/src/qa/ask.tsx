import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { AuthShell, Box, Check, Note, Primary, Title, usePalette } from '@/auth/kit';

type Topic = { code: string; en: string; sw: string };

/** Ask a question everyone can answer. You can ask without your name showing. */
export function AskScreen() {
  const p = usePalette();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topic, setTopic] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [anon, setAnon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  useEffect(() => {
    api<{ topics: Topic[] }>('/v1/topics', { auth: false }).then((r) => setTopics(r.topics)).catch(() => undefined);
  }, []);

  async function submit() {
    if (title.trim().length < 8) return setError(L('Write your question in a full sentence.', 'Andika swali lako kwa sentensi kamili.'));
    setBusy(true);
    setError('');
    try {
      const r = await api<{ id: string }>('/v1/questions', { body: { title: title.trim(), body: body.trim() || undefined, anonymous: anon, topics: topic ? [topic] : [] } });
      router.replace({ pathname: '/question/[id]', params: { id: r.id } } as never);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  if (!me) {
    router.replace('/sign-in' as never);
    return null;
  }
  return (
    <AuthShell onBack={() => router.back()}>
      <Title>{L('Ask a question', 'Uliza swali')}</Title>
      <Box outside label={L('Your question', 'Swali lako')} icon="info" maxLength={160} value={title} onChangeText={setTitle} />
      <Box outside label={L('More detail (optional)', 'Maelezo zaidi (si lazima)')} icon="user" multiline maxLength={2000} value={body} onChangeText={setBody} style={{ minHeight: 90, textAlignVertical: 'top' }} />
      <Text style={{ fontSize: 15, fontWeight: '600', color: p.text }}>{L('Topic', 'Mada')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {topics.map((t) => {
          const on = topic === t.code;
          return (
            <Pressable key={t.code} onPress={() => setTopic(on ? null : t.code)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ minHeight: 38, paddingHorizontal: 13, borderRadius: 19, borderWidth: 1, borderColor: on ? p.teal : p.line, backgroundColor: on ? p.teal : p.card, justifyContent: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: on ? p.onTeal : p.text }}>{t[lang]}</Text>
            </Pressable>
          );
        })}
      </View>
      <Check checked={anon} onChange={setAnon}>
        <Text style={{ color: p.text, fontSize: 14 }}>{L('Ask without showing my name. Fukweni moderators can still see who asked.', 'Uliza bila jina langu kuonekana. Wasimamizi wa Fukweni bado wanaona aliyeuliza.')}</Text>
      </Check>
      <Note>{error}</Note>
      <Primary title={L('Post question', 'Tuma swali')} onPress={submit} busy={busy} />
    </AuthShell>
  );
}
