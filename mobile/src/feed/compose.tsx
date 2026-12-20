import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { api, errorText } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { AuthShell, Box, Note, Primary, Title, usePalette } from '@/auth/kit';

const KINDS = [
  { key: 'text', en: 'Post', sw: 'Chapisho' },
  { key: 'prayer_request', en: 'Prayer request', sw: 'Ombi la maombi' },
  { key: 'testimony', en: 'Testimony', sw: 'Ushuhuda' },
  { key: 'devotion', en: 'Devotion', sw: 'Tafakari' },
] as const;

/** Write a post. For people aged 18 and over; younger users can read, say Amen and comment. */
export function ComposeScreen() {
  const p = usePalette();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [kind, setKind] = useState<(typeof KINDS)[number]['key']>('text');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  async function submit() {
    if (body.trim().length < 2) return setError(L('Write a few words first.', 'Andika maneno machache kwanza.'));
    setBusy(true);
    setError('');
    try {
      await api('/v1/posts', { body: { kind, title: title.trim() || undefined, body: body.trim() } });
      router.back();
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
      <Note>{error}</Note>
      <Primary title={L('Post', 'Chapisha')} onPress={submit} busy={busy} />
    </AuthShell>
  );
}
