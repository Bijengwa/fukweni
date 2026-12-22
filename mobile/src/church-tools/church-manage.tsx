import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import type { ScheduleItem } from '@/attendance/api';
import { ServiceControl } from '@/attendance/service-control';
import { api, errorText } from '@/auth/api';
import { useT } from '@/auth/i18n';
import { Group } from '@/profile/parts';
import { GroupTitle, Page } from '@/profile/settings';
import { useTokens } from '@/profile/tokens';

type Overview = { members: number; pending: number; followers: number; posts: number; sermons: number };
type Member = { userId: string; name: string | null; username: string | null; since: string };
type Mode = null | 'announcement' | 'event' | 'celebration' | 'condolence' | 'sermon';

/** The church dashboard from the prototype: numbers, post as the church, and people waiting to join. */
export function ChurchManage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTokens();
  const { lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const [perms, setPerms] = useState<string[] | null>(null);
  const [name, setName] = useState('');
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [over, setOver] = useState<Overview | null>(null);
  const [pending, setPending] = useState<Member[]>([]);
  const [mode, setMode] = useState<Mode>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const a = await api<{ permissions: string[] }>(`/v1/churches/${id}/my-access`);
      setPerms(a.permissions);
      const c = await api<{ church: { name: string; schedule: ScheduleItem[] } }>(`/v1/churches/${id}`, { auth: false });
      setName(c.church.name);
      setSchedule(c.church.schedule);
      if (a.permissions.includes('reports.view')) setOver(await api<Overview>(`/v1/churches/${id}/overview`));
      if (a.permissions.includes('members.view')) setPending((await api<{ members: Member[] }>(`/v1/churches/${id}/members?status=pending`)).members);
    } catch (err) {
      setError(errorText(err));
      setPerms([]);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function decide(m: Member, action: 'approve' | 'reject') {
    setError('');
    try {
      await api(`/v1/churches/${id}/members/${m.userId}/${action}`, { method: 'POST', body: {} });
      setNote(action === 'approve' ? L('Member added.', 'Mshirika ameongezwa.') : L('Request declined.', 'Ombi limekataliwa.'));
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const can = (k: string) => !!perms?.includes(k);
  const actions: [Mode, string, string, string][] = [
    ['sermon', L('Sermon', 'Mahubiri'), 'sermons.publish', ''],
    ['event', L('Event', 'Tukio'), 'events.manage', ''],
    ['announcement', L('Notice', 'Tangazo'), 'post.as_unit', ''],
    ['celebration', L('Celebration', 'Shangwe'), 'post.as_unit', ''],
    ['condolence', L('Msiba', 'Msiba'), 'post.as_unit', ''],
  ];

  if (perms === null) return <Page title={L('Church dashboard', 'Dashibodi ya kanisa')}><ActivityIndicator style={{ marginTop: 30 }} /></Page>;
  if (perms.length === 0) {
    return <Page title={L('Church dashboard', 'Dashibodi ya kanisa')}><Text style={{ color: t.muted, fontSize: 14 }}>{error || L('You do not have an office at this church.', 'Huna cheo katika kanisa hili.')}</Text></Page>;
  }

  const stat = (v: number | undefined, label: string) => (
    <View style={{ flex: 1, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 }}>
      <Text style={{ fontSize: 18, fontWeight: '700', color: t.ink }}>{v ?? '-'}</Text>
      <Text style={{ fontSize: 11, color: t.muted }}>{label}</Text>
    </View>
  );

  return (
    <Page title={name || L('Church dashboard', 'Dashibodi ya kanisa')}>
      {over ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {stat(over.members, L('Members', 'Washirika'))}
          {stat(over.followers, L('Followers', 'Wafuasi'))}
          {stat(over.pending, L('Waiting', 'Wanasubiri'))}
        </View>
      ) : null}
      {note ? <Text style={{ color: t.good, fontSize: 13 }}>{note}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={{ color: t.danger, fontSize: 13 }}>{error}</Text> : null}

      {can('services.run') || can('attendance.record') || can('reports.view') ? <ServiceControl churchId={id!} schedule={schedule} /> : null}

      {actions.some((a) => can(a[2])) ? (
        <>
          <GroupTitle>{L('Post as the church', 'Weka posti kama kanisa')}</GroupTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {actions.filter((a) => can(a[2])).map(([k, label]) => (
              <Pressable key={k!} onPress={() => { setMode(k); setNote(''); }} accessibilityRole="button" style={{ width: '31.5%', borderWidth: 1, borderColor: mode === k ? t.accent : t.line, backgroundColor: t.surface, borderRadius: 12, paddingVertical: 10, alignItems: 'center', gap: 4 }}>
                <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: t.soft, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: t.accent, fontSize: 16 }}>+</Text></View>
                <Text style={{ fontSize: 12, fontWeight: '700', color: t.ink }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {mode ? <PostForm key={mode} id={id!} mode={mode} onDone={() => { setMode(null); setNote(L('Posted. It shows on the church page and in the feed.', 'Imewekwa. Inaonekana kwenye ukurasa wa kanisa na kwenye mwanzo.')); void load(); }} onCancel={() => setMode(null)} /> : null}
        </>
      ) : null}

      {can('members.manage') ? (
        <>
          <GroupTitle>{L('People waiting to join', 'Wanaosubiri kujiunga')}</GroupTitle>
          <Group>
            {pending.length === 0 ? <Text style={{ padding: 12, fontSize: 13, color: t.muted }}>{L('No requests right now.', 'Hakuna maombi kwa sasa.')}</Text> : null}
            {pending.map((m, i) => (
              <View key={m.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderBottomWidth: i === pending.length - 1 ? 0 : 1, borderBottomColor: t.line }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: t.ink }}>{m.name && !m.name.includes('@') ? m.name : m.username}</Text>
                  {m.username ? <Text style={{ fontSize: 12, color: t.muted }}>@{m.username}</Text> : null}
                </View>
                <Pressable onPress={() => decide(m, 'reject')} accessibilityRole="button" style={{ height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: t.line, justifyContent: 'center' }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: t.muted }}>{L('Decline', 'Kataa')}</Text>
                </Pressable>
                <Pressable onPress={() => decide(m, 'approve')} accessibilityRole="button" style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: t.accent, justifyContent: 'center' }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: t.onAccent }}>{L('Approve', 'Kubali')}</Text>
                </Pressable>
              </View>
            ))}
          </Group>
        </>
      ) : null}
    </Page>
  );
}

function PostForm({ id, mode, onDone, onCancel }: { id: string; mode: Exclude<Mode, null>; onDone: () => void; onCancel: () => void }) {
  const t = useTokens();
  const { lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const sermon = mode === 'sermon';
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [preacher, setPreacher] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [verse, setVerse] = useState('');
  const [points, setPoints] = useState('');
  const [video, setVideo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const input = (label: string, value: string, set: (v: string) => void, opts: { multi?: boolean; ph?: string } = {}) => (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: t.muted }}>{label}</Text>
      <TextInput value={value} onChangeText={set} placeholder={opts.ph} placeholderTextColor={t.muted} multiline={opts.multi} accessibilityLabel={label} style={{ minHeight: opts.multi ? 88 : 44, borderRadius: 10, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, color: t.ink, paddingHorizontal: 12, paddingVertical: opts.multi ? 10 : 0, fontSize: 15, textAlignVertical: opts.multi ? 'top' : 'center' }} />
    </View>
  );

  async function submit() {
    setBusy(true);
    setError('');
    try {
      if (sermon) {
        await api(`/v1/churches/${id}/sermons`, {
          body: {
            title, preacher, preachedOn: date, summary: body || undefined, scripture: verse.trim() || undefined,
            keyPoints: points.split('\n').map((x) => x.trim()).filter(Boolean), videoUrl: video.trim() || undefined,
          },
        });
      } else {
        await api(`/v1/churches/${id}/posts`, { body: { kind: mode, title: title || undefined, body } });
      }
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 12, padding: 12, gap: 10 }}>
      {input(sermon ? L('Sermon title', 'Kichwa cha mahubiri') : L('Title (optional)', 'Kichwa (si lazima)'), title, setTitle)}
      {sermon ? input(L('Preacher', 'Mhubiri'), preacher, setPreacher) : null}
      {sermon ? input(L('Date preached (YYYY-MM-DD)', 'Tarehe (YYYY-MM-DD)'), date, setDate) : null}
      {sermon ? input(L('Main verse, for example JHN.3.1-JHN.3.8', 'Aya kuu, mfano JHN.3.1-JHN.3.8'), verse, setVerse) : null}
      {input(sermon ? L('Summary', 'Muhtasari') : L('Message', 'Ujumbe'), body, setBody, { multi: true })}
      {sermon ? input(L('Key points (one per line)', 'Mambo makuu (moja kwa mstari)'), points, setPoints, { multi: true }) : null}
      {sermon ? input(L('YouTube link (optional)', 'Kiungo cha YouTube (si lazima)'), video, setVideo, { ph: 'https://youtu.be/...' }) : null}
      {error ? <Text accessibilityRole="alert" style={{ color: t.danger, fontSize: 13 }}>{error}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable onPress={onCancel} accessibilityRole="button" style={{ flex: 1, height: 44, borderRadius: 22, borderWidth: 1, borderColor: t.line, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontWeight: '700', color: t.muted }}>{L('Cancel', 'Ghairi')}</Text>
        </Pressable>
        <Pressable onPress={submit} disabled={busy || (sermon ? title.length < 3 || preacher.length < 2 : body.trim().length < 2)} accessibilityRole="button" style={{ flex: 1, height: 44, borderRadius: 22, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
          {busy ? <ActivityIndicator color={t.onAccent} /> : <Text style={{ fontWeight: '700', color: t.onAccent }}>{L('Publish', 'Chapisha')}</Text>}
        </Pressable>
      </View>
    </View>
  );
}
