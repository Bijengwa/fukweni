import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { api } from '@/auth/api';
import { useT } from '@/auth/i18n';
import { Group } from '@/profile/parts';
import { initialsOf, useTokens } from '@/profile/tokens';
import { clock, dayOf, lasted, messageOf, readPlaceOnce, type People, type Person, type ScheduleItem, type Services } from './api';
import { Card, Pill } from './ui';

const COLORS = ['#5B5BD6', '#9D174D', '#155E75', '#8A4300', '#B45309', '#0F766E', '#BE185D', '#7E22CE'];
const FIRST = 5; // a big church has hundreds of names: show a few, the rest on request
const total = (s: { gps: number; usher: number }) => s.gps + s.usher;

/** The dashboard's "Service control", the people here now, and the last services as bars. */
export function ServiceControl({ churchId, schedule }: { churchId: string; schedule: ScheduleItem[] }) {
  const t = useTokens();
  const { lang } = useT();
  const [data, setData] = useState<Services | null>(null);
  const [people, setPeople] = useState<People | null>(null);
  const [busy, setBusy] = useState('');
  const [ending, setEnding] = useState(false);
  const [all, setAll] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [time, setTime] = useState(() => Date.now());
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const load = useCallback(async () => {
    try {
      const d = await api<Services>(`/v1/churches/${churchId}/services`);
      setData(d);
      setTime(Date.now());
      const shown = d.open ?? d.past[0]; // after a service ends, ushers can still confirm people for a day
      setPeople(shown ? await api<People>(`/v1/churches/${churchId}/services/${shown.id}/people`).catch(() => null) : null);
    } catch {
      /* no access, or offline: keep what is on screen */
    }
  }, [churchId]);
  useFocusEffect(
    useCallback(() => {
      void load();
      const id = setInterval(() => void load(), 30_000);
      return () => clearInterval(id);
    }, [load]),
  );
  // "Tap again to end" goes back by itself, so a later tap cannot end the service by mistake.
  useEffect(() => {
    if (!ending) return;
    const id = setTimeout(() => setEnding(false), 5000);
    return () => clearTimeout(id);
  }, [ending]);
  if (!data) return null;
  const { open, past } = data;
  const shown = open ?? past[0];

  async function act(key: string, fn: () => Promise<unknown>, done = '') {
    setBusy(key);
    setError('');
    setNote('');
    try {
      await fn();
      setNote(done);
      await load();
    } catch (err) {
      setError(messageOf(err, lang));
    } finally {
      setBusy('');
      setEnding(false);
    }
  }
  /** Today's service in the timetable that is closest to now. */
  function serviceName(): string {
    const d = new Date();
    const away = (s: ScheduleItem) => Math.abs(Number(s.start.slice(0, 2)) * 60 + Number(s.start.slice(3)) - d.getHours() * 60 - d.getMinutes());
    return schedule.filter((s) => s.weekday === d.getDay()).sort((a, b) => away(a) - away(b))[0]?.name ?? L('Main service', 'Ibada kuu');
  }
  const base = `/v1/churches/${churchId}`;
  const run = () => {
    if (!open) return void act('run', () => api(`${base}/services`, { body: { name: serviceName() } }));
    if (!ending) return setEnding(true);
    void act('run', () => api(`${base}/services/${open.id}/end`, { body: {} }));
  };
  const setPlace = () => act('place', async () => {
    const { lat, lng, accuracy } = await readPlaceOnce();
    await api(`${base}/place`, { method: 'PUT', body: { lat, lng, accuracy } });
  }, L('Church place saved.', 'Mahali pa kanisa pamehifadhiwa.'));

  const listed = people ? (all ? people.people : people.people.slice(0, FIRST)) : [];
  const bars = [...past].reverse();
  const top = Math.max(1, ...bars.map(total));
  const row = (p: Person, i: number, last: boolean, waiting: boolean) => (
    <View key={p.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: last ? 0 : 1, borderBottomColor: t.line }}>
      <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS[i % COLORS.length], alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>{initialsOf(p.name, p.username)}</Text>
      </View>
      <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: t.ink }}>{p.name && !p.name.includes('@') ? p.name : p.username ? `@${p.username}` : L('Member', 'Mshirika')}</Text>
      {waiting ? (
        <View><Pill label={L('Confirm', 'Thibitisha')} busy={busy === p.userId} onPress={() => void act(p.userId, () => api(`${base}/services/${shown!.id}/people/${p.userId}/confirm`, { body: {} }))} /></View>
      ) : (
        <Text style={{ fontSize: 12, color: t.muted }}>{p.method === 'gps' ? 'GPS' : L('Added by usher', 'Na mhudumu')} · {clock(p.at)}</Text>
      )}
    </View>
  );
  const line = open ? `${open.name} · ${lasted(open.startedAt, time, lang)} · ${total(open)} ${L('checked in', 'wameandikishwa')}`
    : past[0] ? `${L('Last', 'Iliyopita')}: ${past[0].name} · ${dayOf(past[0].startedAt, lang)}`
    : L('No service running now', 'Hakuna ibada inayoendelea');

  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, backgroundColor: t.night, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 }}>
          <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.66, color: '#9FE3F0' }}>{L('SERVICE CONTROL', 'USIMAMIZI WA IBADA')}</Text>
          <Text style={{ fontSize: 13, fontWeight: '600', color: '#FFFFFF' }}>{line}</Text>
        </View>
        {data.canRun ? <View><Pill kind="white" busy={busy === 'run'} label={!open ? L('Start service', 'Anza ibada') : ending ? L('Tap again to end', 'Gusa tena kumaliza') : L('End service', 'Maliza ibada')} onPress={run} /></View> : null}
      </View>
      {note ? <Text style={{ fontSize: 13, color: t.good }}>{note}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={{ fontSize: 13, color: t.danger }}>{error}</Text> : null}

      {data.canRun && !data.hasPlace ? (
        <Card>
          <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>{L('Set the church place', 'Weka mahali pa kanisa')}</Text>
          <Text style={{ fontSize: 12, lineHeight: 18, color: t.muted }}>
            {L('Members can check in with location after this. Stand at the church, then tap the button. Your phone reads its place once and we save it as the place of the church.', 'Baada ya hapa washirika wanaweza kujiandikisha kwa mahali. Simama kanisani, kisha gusa kitufe. Simu yako itasoma mahali mara moja, nasi tutapahifadhi kama mahali pa kanisa.')}
          </Text>
          <View style={{ flexDirection: 'row' }}><Pill label={L('I am at the church now', 'Niko kanisani sasa')} busy={busy === 'place'} onPress={() => void setPlace()} /></View>
        </Card>
      ) : null}

      {people?.waiting.length ? (
        <>
          <Heading>{L('Waiting for you to confirm', 'Wanasubiri uwathibitishe')}</Heading>
          <Group>{people.waiting.map((p, i) => row(p, i, i === people.waiting.length - 1, true))}</Group>
        </>
      ) : null}
      {bars.length > 1 ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>{L('Attendance', 'Mahudhurio')}</Text>
            <Text style={{ fontSize: 11, color: t.muted }}>{L(`last ${bars.length} services`, `ibada ${bars.length} zilizopita`)}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
            {bars.map((s, i) => (
              <View key={s.id} accessible accessibilityLabel={`${dayOf(s.startedAt, lang)}: ${total(s)}`} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                <Text style={{ fontSize: 10, color: t.muted }}>{total(s)}</Text>
                <View style={{ width: '100%', height: Math.max(2, (total(s) / top) * 62), borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: i === bars.length - 1 ? t.accent : t.accentLine }} />
                <Text numberOfLines={1} style={{ fontSize: 10, color: t.muted }}>{dayOf(s.startedAt, lang).split(' ').slice(1).join(' ')}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {people && shown ? (
        <>
          <Card>
            <View style={{ gap: 3 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>{dayOf(shown.startedAt, lang)} · {shown.name} · {people.total} {L('attended', 'wamehudhuria')}</Text>
              <Text style={{ fontSize: 12, color: t.muted }}>{shown.gps} {L('by location', 'kwa mahali')} · {shown.usher} {L('added by ushers', 'na wahudumu')}</Text>
            </View>
          </Card>
          {people.people.length ? (
            <Group>
              {listed.map((p, i) => row(p, i, i === listed.length - 1 && listed.length === people.people.length, false))}
              {listed.length < people.people.length ? (
                <Pressable onPress={() => setAll(true)} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: t.accent }}>{L(`Show all ${people.people.length}`, `Onyesha wote ${people.people.length}`)}</Text>
                </Pressable>
              ) : null}
            </Group>
          ) : null}
          {people.hidden ? <Text style={{ fontSize: 11, color: t.muted }}>{L(`${people.hidden} more came and keep their name private.`, `Wengine ${people.hidden} walikuja na hawaonyeshi majina yao.`)}</Text> : null}
        </>
      ) : null}
    </>
  );
}

function Heading({ children }: { children: string }) {
  const t = useTokens();
  return <Text accessibilityRole="header" style={{ fontSize: 12, fontWeight: '700', color: t.muted, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: 4, paddingTop: 6 }}>{children}</Text>;
}
