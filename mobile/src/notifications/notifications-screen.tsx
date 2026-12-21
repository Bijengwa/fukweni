import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { api, errorText } from '@/auth/api';
import { useT } from '@/auth/i18n';
import { Page } from '@/profile/settings';
import { useTokens } from '@/profile/tokens';

type Item = { id: string; kind: 'comment' | 'answer' | 'join_approved' | 'join_declined' | 'mention'; targetType: 'post' | 'question' | 'unit'; targetId: string; name: string | null; actor: { username: string; name: string | null } | null; read: boolean; at: string };

function ago(iso: string, lang: 'en' | 'sw') {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return lang === 'sw' ? 'sasa hivi' : 'just now';
  if (m < 60) return lang === 'sw' ? `dak ${m}` : `${m} min`;
  if (m < 1440) return lang === 'sw' ? `saa ${Math.round(m / 60)}` : `${Math.round(m / 60)} h`;
  return lang === 'sw' ? `siku ${Math.round(m / 1440)}` : `${Math.round(m / 1440)} d`;
}

/** Your notifications: comments on your posts, answers to your questions, and church decisions. */
export function NotificationsScreen() {
  const t = useTokens();
  const { lang } = useT();
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const load = useCallback(async () => {
    try {
      const r = await api<{ items: Item[] }>('/v1/me/notifications');
      setItems(r.items);
      if (r.items.some((i) => !i.read)) void api('/v1/me/notifications/read', { method: 'POST', body: {} }).catch(() => undefined);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const who = (i: Item) => (i.actor ? `@${i.actor.username}` : L('Someone', 'Mtu'));
  const text = (i: Item) => {
    switch (i.kind) {
      case 'comment': return L(`${who(i)} commented on your post.`, `${who(i)} ametoa maoni kwenye chapisho lako.`);
      case 'answer': return L(`${who(i)} answered your question.`, `${who(i)} amejibu swali lako.`);
      case 'mention': return L(`${who(i)} mentioned you in a post.`, `${who(i)} amekutaja kwenye chapisho.`);
      case 'join_approved': return L(`${i.name ?? 'The church'} accepted your request to join.`, `${i.name ?? 'Kanisa'} limekubali ombi lako la kujiunga.`);
      default: return L(`${i.name ?? 'The church'} did not accept your request to join.`, `${i.name ?? 'Kanisa'} halikukubali ombi lako la kujiunga.`);
    }
  };
  const open = (i: Item) => router.push((i.targetType === 'post' ? `/post/${i.targetId}` : i.targetType === 'question' ? `/question/${i.targetId}` : `/church/${i.targetId}`) as never);

  return (
    <Page title={L('Notifications', 'Arifa')}>
      {items === null && !error ? <ActivityIndicator style={{ marginTop: 30 }} /> : null}
      {error ? <Text style={{ color: t.danger, padding: 12 }}>{error}</Text> : null}
      {items && items.length === 0 ? <Text style={{ color: t.muted, textAlign: 'center', padding: 32 }}>{L('Nothing new yet.', 'Hakuna kipya bado.')}</Text> : null}
      {items?.map((i) => (
        <Pressable key={i.id} onPress={() => open(i)} accessibilityRole="button" style={{ minHeight: 64, backgroundColor: t.surface, borderRadius: 14, borderWidth: 1, borderColor: i.read ? t.line : t.accent, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {!i.read ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.accent }} /> : null}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>{text(i)}</Text>
            <Text style={{ color: t.muted, fontSize: 12 }}>{ago(i.at, lang)}</Text>
          </View>
        </Pressable>
      ))}
    </Page>
  );
}
