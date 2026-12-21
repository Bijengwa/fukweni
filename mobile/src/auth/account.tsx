import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Notice, Panel, SwitchRow } from '@/components/ui';
import { ThemedText } from '@/components/themed-text';
import { api, errorText } from './api';
import { useAuth } from './context';
import { CONSENTS, ageFrom } from './policy';

type Session = { id: string; client: string; user_agent: string | null; last_used_at: string; current: boolean };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const deviceName = (s: Session) => (s.client === 'mobile' ? 'Fukweni app' : s.user_agent?.includes('Chrome') ? 'Chrome browser' : 'Web browser');

function StepUp({ reason, onDone, onCancel }: { reason: string; onDone: () => void; onCancel: () => void }) {
  const [requestId, setRequestId] = useState<string | null>(null);
  const [channel, setChannel] = useState<'sms' | 'email'>('sms');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send() {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ requestId: string; channel?: 'sms' | 'email' }>('/v1/auth/step-up/request', { body: {} });
      setRequestId(r.requestId);
      setChannel(r.channel ?? 'sms');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    setBusy(true);
    setError('');
    try {
      await api('/v1/auth/step-up/verify', { body: { requestId, code } });
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <ThemedText type="smallBold">Confirm it is you</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">{reason}</ThemedText>
      <Notice>{error}</Notice>
      {!requestId ? (
        <Button title="Send me a code" onPress={send} busy={busy} />
      ) : (
        <>
          <Field label={channel === 'email' ? 'Code from email' : 'Code from SMS'} keyboardType="number-pad" textContentType="oneTimeCode" maxLength={6} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ''))} />
          <Button title="Confirm" onPress={verify} busy={busy} disabled={code.length !== 6} />
        </>
      )}
      <Button variant="secondary" title="Cancel" onPress={onCancel} />
    </View>
  );
}

export function Account() {
  const { me, signOut } = useAuth();
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const [policyVersion, setPolicyVersion] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<'no' | 'confirm' | 'stepup'>('no');
  const isTeen = me?.birth_date ? ageFrom(me.birth_date) < 18 : true;

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([api<{ sessions: Session[] }>('/v1/auth/sessions'), api<{ policyVersion: string; consents: Record<string, boolean> }>('/v1/me/consents')]);
      setSessions(s.sessions);
      setConsents(c.consents);
      setPolicyVersion(c.policyVersion);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function toggle(key: string, value: boolean) {
    setError('');
    try {
      const r = await api<{ consents: Record<string, boolean> }>('/v1/me/consents', { body: { policyVersion, consents: { [key]: value } } });
      setConsents(r.consents);
    } catch (err) {
      setError(errorText(err));
    }
  }
  async function endSession(id: string) {
    try {
      await api(`/v1/auth/sessions/${id}`, { method: 'DELETE' });
      setSessions((s) => s?.filter((x) => x.id !== id) ?? null);
    } catch (err) {
      setError(errorText(err));
    }
  }
  async function deleteAccount() {
    try {
      await api('/v1/me/delete', { body: {} });
      await signOut();
    } catch (err) {
      setError(errorText(err));
      setDeleting('no');
    }
  }

  return (
    <View style={{ gap: 16 }}>
      <Panel>
        <ThemedText type="subtitle">{me?.name || `@${me?.username ?? ''}`}</ThemedText>
        {me?.username ? <ThemedText type="smallBold" themeColor="textSecondary">@{me.username}</ThemedText> : null}
        {me?.bio ? <ThemedText type="small">{me.bio}</ThemedText> : null}
        <ThemedText type="small" themeColor="textSecondary">{me?.email}{me?.email_verified ? ' · verified' : ''}</ThemedText>
        <Button title="Edit profile" variant="secondary" onPress={() => router.push('/edit-profile' as never)} />
        <Button variant="secondary" title="Sign out" onPress={() => signOut()} />
      </Panel>
      {me?.phone_check_due ? (
        <Panel>
          <ThemedText type="subtitle">Verify your phone</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">It keeps your account safe and lets you sign in with your number ({me.phone_number}).</ThemedText>
          <Button title="Verify now" onPress={() => router.push('/verify-phone' as never)} />
        </Panel>
      ) : null}
      <Notice>{error}</Notice>
      <Panel>
        <ThemedText type="subtitle">Privacy choices</ThemedText>
        {isTeen ? <ThemedText type="small" themeColor="textSecondary">Your parent or guardian manages these settings.</ThemedText> : null}
        <View>
          {CONSENTS.filter((c) => !c.required).map((c) => (
            <SwitchRow key={c.key} label={c.label} description={c.description} value={Boolean(consents[c.key])} disabled={isTeen} onChange={(v) => toggle(c.key, v)} />
          ))}
        </View>
      </Panel>
      <Panel>
        <ThemedText type="subtitle">Signed-in devices</ThemedText>
        {sessions?.map((s) => (
          <View key={s.id} style={{ gap: 8 }}>
            <ThemedText type="smallBold">{deviceName(s)}{s.current ? ' · this device' : ''}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">Last used {when(s.last_used_at)}</ThemedText>
            {!s.current ? <Button variant="secondary" title="Sign out this device" onPress={() => endSession(s.id)} /> : null}
          </View>
        ))}
        <Button variant="ghost" title="Sign out everywhere" onPress={() => signOut(true)} />
      </Panel>
      <Panel>
        <ThemedText type="subtitle">Delete account</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">Your account is closed now and deleted for good after 30 days. Sign in before then if you change your mind.</ThemedText>
        {deleting === 'no' ? <Button variant="danger" title="Delete my account" onPress={() => setDeleting('confirm')} /> : null}
        {deleting === 'confirm' ? (
          <>
            <Button variant="danger" title="Yes, delete it" onPress={() => setDeleting('stepup')} />
            <Button variant="secondary" title="Keep my account" onPress={() => setDeleting('no')} />
          </>
        ) : null}
        {deleting === 'stepup' ? <StepUp reason="Deleting your account needs a new code, sent to your verified phone or email." onDone={deleteAccount} onCancel={() => setDeleting('no')} /> : null}
      </Panel>
    </View>
  );
}
