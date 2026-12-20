import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { api, ApiError, errorText } from './api';
import { useAuth } from './context';
import { useT } from './i18n';
import { useFinishAuth } from './nav';
import { AuthShell, CodeInput, Note, Primary, TextLink, Title, usePalette } from './kit';

export type PendingVerify = { requestId: string; channel: 'sms' | 'email'; sentTo: string; resendAfter: number };

// The code request from sign-up, kept in memory until the code is checked.
let pending: PendingVerify | null = null;
export function clearPendingVerify() {
  pending = null;
}
export function savePendingVerify(v: PendingVerify) {
  pending = v;
}

/** Confirms the phone or email given at sign-up with a 6-digit code. */
export function Verify({ channel }: { channel?: 'sms' } = {}) {
  const { t } = useT();
  const p = usePalette();
  const { refreshStage, signOut } = useAuth();
  const finish = useFinishAuth();
  const router = useRouter();
  const [current, setCurrent] = useState<PendingVerify | null>(channel ? null : pending);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(channel ? 0 : pending?.resendAfter ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  function got(r: PendingVerify) {
    pending = r;
    setCurrent(r);
    setWait(r.resendAfter);
    setCode('');
  }
  function failed(err: unknown) {
    if (err instanceof ApiError && err.retryAfter) setWait(err.retryAfter);
    setError(errorText(err));
  }

  // Opened the app later with no code on screen: send one.
  useEffect(() => {
    if (pending && !channel) return;
    api<PendingVerify>('/v1/auth/verify-contact/request', { body: channel ? { channel } : {} }).then(got).catch(failed);
  }, []);

  async function resend() {
    setError('');
    try {
      got(await api<PendingVerify>('/v1/auth/verify-contact/request', { body: channel ? { channel } : {} }));
    } catch (err) {
      failed(err);
    }
  }

  async function submit(value = code) {
    if (!current) return;
    if (value.length !== 6) {
      setError(t.codeNeeded);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/v1/auth/verify-contact/confirm', { body: { requestId: current.requestId, code: value } });
      pending = null;
      const me = await refreshStage();
      if (channel) {
        router.back();
        return;
      }
      // Email is the only check at sign-up. Go straight into the app; the phone is checked later from Profile.
      finish(me);
    } catch (err) {
      setError(errorText(err));
      setCode('');
      setBusy(false);
    }
  }

  return (
    <AuthShell onBack={() => (channel ? router.back() : finish(null))}>
      <Title>{current?.channel === 'email' || (!current && !channel) ? t.verifyTitleEmail : t.verifyTitle}</Title>
      <Text style={{ fontSize: 16, color: p.text2, marginTop: -8 }}>
        {channel === 'sms' || current?.channel === 'sms' ? t.verifySub : t.codeSentTo} <Text style={{ fontWeight: '700', color: p.text }}>{current?.sentTo ?? '…'}</Text>. {t.worksTen}
      </Text>
      <CodeInput value={code} onChange={setCode} onDone={(d) => void submit(d)} error={!!error} />
      <Note>{error}</Note>
      <Primary title={t.verify} onPress={() => submit()} busy={busy} disabled={!current || code.length !== 6} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <TextLink title={wait > 0 ? `${t.resendIn} ${wait}s` : t.resend} onPress={resend} disabled={wait > 0} />
        <TextLink title={t.signOut} onPress={() => void signOut().then(() => finish(null))} />
      </View>
    </AuthShell>
  );
}
