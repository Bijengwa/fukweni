import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { api } from '@/auth/api';
import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { usePalette } from '@/auth/kit';

type Mine = { following: { id: string; name: string }[]; memberships: { id: string; name: string; status: 'pending' | 'active' }[] };

/** On my Profile: my public page, and the churches I belong to or follow. */
export function MyChurches() {
  const p = usePalette();
  const { lang } = useT();
  const router = useRouter();
  const { me } = useAuth();
  const [mine, setMine] = useState<Mine | null>(null);
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  useEffect(() => {
    api<Mine>('/v1/me/churches').then(setMine).catch(() => undefined);
  }, []);
  const row = (key: string, id: string, label: string, hint?: string) => (
    <Pressable key={key} onPress={() => router.push({ pathname: '/church/[id]', params: { id } } as never)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ fontSize: 15, fontWeight: '700', color: p.tealInk }}>{label}{hint ? <Text style={{ fontWeight: '400', color: p.text2 }}>  {hint}</Text> : null}</Text>
    </Pressable>
  );
  return (
    <View style={{ backgroundColor: p.card, borderColor: p.line, borderWidth: 1, borderRadius: 20, padding: 16, gap: 4 }}>
      {me?.username ? (
        <Pressable onPress={() => router.push({ pathname: '/people/[username]', params: { username: me.username! } } as never)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: p.tealInk }}>{L('See my public page and posts', 'Ona ukurasa wangu na posti zangu')}</Text>
        </Pressable>
      ) : null}
      <Text style={{ fontSize: 16, fontWeight: '800', color: p.text, marginTop: 8 }}>{L('My churches', 'Makanisa yangu')}</Text>
      {mine && mine.memberships.length === 0 && mine.following.length === 0 ? (
        <Text style={{ fontSize: 14, color: p.text2 }}>{L('You have not joined or followed a church yet. Open the Churches tab to find one.', 'Bado hujajiunga wala kufuata kanisa. Fungua kichupo cha Makanisa kutafuta.')}</Text>
      ) : null}
      {mine?.memberships.map((m) => row(`m${m.id}`, m.id, m.name, m.status === 'pending' ? L('request sent', 'ombi limetumwa') : L('member', 'mshirika')))}
      {mine?.following.filter((f) => !mine.memberships.some((m) => m.id === f.id)).map((f) => row(`f${f.id}`, f.id, f.name, L('following', 'unafuata')))}
    </View>
  );
}
