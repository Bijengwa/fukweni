import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { api } from '@/auth/api';
import { useT } from '@/auth/i18n';
import { Group } from '@/profile/parts';
import { Page } from '@/profile/settings';
import { useTokens } from '@/profile/tokens';
import { clock, dayOf, messageOf, type Mine } from './api';
import { Pill } from './ui';

type Item = Mine & { service: string; church: string };

/** Everything we hold about my attendance, with a delete button for each record and for all of them. */
export function AttendanceHistory() {
  const t = useTokens();
  const { lang } = useT();
  const [items, setItems] = useState<Item[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [asking, setAsking] = useState<string | null>(null); // a record id, or "all"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const load = useCallback(async (offset = 0) => {
    try {
      const r = await api<{ items: Item[]; next: number | null }>(`/v1/attendance/mine?offset=${offset}`);
      setItems((old) => (offset ? [...(old ?? []), ...r.items] : r.items));
      setNext(r.next);
      setError('');
    } catch (err) {
      setItems((old) => old ?? []);
      setError(messageOf(err, lang));
    }
  }, [lang]);
  useEffect(() => {
    void load();
  }, [load]);

  async function remove(which: string) {
    setBusy(true);
    try {
      await api(`/v1/attendance/mine${which === 'all' ? '' : `/${which}`}`, { method: 'DELETE' });
      setAsking(null);
      await load();
    } catch (err) {
      setError(messageOf(err, lang));
    } finally {
      setBusy(false);
    }
  }

  const how = (i: Item) => (!i.counted ? L('Not confirmed', 'Haijathibitishwa') : i.method === 'gps' ? L('By location', 'Kwa mahali') : L('By an usher', 'Na mhudumu'));
  const danger = (which: string, label: string) => (
    <Pressable onPress={() => (asking === which ? void remove(which) : setAsking(which))} disabled={busy} accessibilityRole="button" accessibilityLabel={asking === which ? L('Tap again to delete', 'Gusa tena kufuta') : label} hitSlop={6} style={{ minHeight: 34, justifyContent: 'center', paddingLeft: 8 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: t.danger }}>{asking === which ? L('Tap again to delete', 'Gusa tena kufuta') : label}</Text>
    </Pressable>
  );
  return (
    <Page title={L('My attendance', 'Mahudhurio yangu')}>
      <Text style={{ fontSize: 12, lineHeight: 18, color: t.muted, paddingHorizontal: 4 }}>
        {L('This is everything we keep. There is no location here, because we do not save it. Records are deleted after 24 months.', 'Haya ndiyo yote tunayohifadhi. Hakuna mahali ulipokuwa, kwa sababu hatupahifadhi. Rekodi hufutwa baada ya miezi 24.')}
      </Text>
      {error ? <Text accessibilityRole="alert" style={{ fontSize: 13, color: t.danger, paddingHorizontal: 4 }}>{error}</Text> : null}
      {!items ? <ActivityIndicator style={{ marginTop: 24 }} /> : (
        <Group>
          {items.length === 0 ? <Text style={{ padding: 12, fontSize: 13, color: t.muted }}>{L('No records yet.', 'Hakuna rekodi bado.')}</Text> : null}
          {items.map((i, n) => (
            <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: n === items.length - 1 ? 0 : 1, borderBottomColor: t.line }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: t.ink }}>{i.service}</Text>
                <Text style={{ fontSize: 12, color: t.muted }}>{i.church}</Text>
                <Text style={{ fontSize: 12, color: t.muted }}>{dayOf(i.at, lang)}, {clock(i.at)} · {how(i)}</Text>
              </View>
              {danger(i.id, L('Delete', 'Futa'))}
            </View>
          ))}
        </Group>
      )}
      {next !== null ? <View style={{ flexDirection: 'row' }}><Pill kind="line" label={L('Show more', 'Onyesha zaidi')} onPress={() => void load(next)} /></View> : null}
      {items && items.length > 1 ? <View style={{ alignItems: 'center' }}>{danger('all', L('Delete all my attendance', 'Futa mahudhurio yangu yote'))}</View> : null}
    </Page>
  );
}
