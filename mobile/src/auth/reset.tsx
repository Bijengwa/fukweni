import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';

import { api, ApiError, errorText } from './api';
import { useT } from './i18n';
import { useBack } from './flow';
import { AuthShell, CodeInput, FloatPassword, Note, Primary, Title, usePalette } from './kit';

export type ResetRequest = { requestId: string; sentTo: string; expiresIn: number; resendAfter: number };

// The reset request and the token it earns live in memory only. They are never saved to the phone.
let request: ResetRequest | null = null;
let resetToken: string | null = null;
let resetEmail = '';
export function saveResetRequest(r: ResetRequest, email = '') {
  request = r;
  resetToken = null;
  if (email) resetEmail = email;
}

/** Step 2 of forgot password: the 6-digit code from the email. */
export function ResetCodeScreen() {
  const { t } = useT();
  const p = usePalette();
  const router = useRouter();
  const back = useBack('/sign-in');
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(request?.resendAfter ?? 60);
  const [left, setLeft] = useState(request?.expiresIn ?? 600);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  async function resend() {
    setError('');
    try {
      const r = await api<ResetRequest>('/v1/auth/password/forgot', { body: { email: resetEmail }, auth: false });
      saveResetRequest(r);
      setWait(r.resendAfter);
      setLeft(r.expiresIn);
      setCode('');
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function submit(value = code) {
    if (!request) return back();
    if (value.length !== 6) {
      setError(t.codeNeeded);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await api<{ resetToken: string }>('/v1/auth/password/reset-code', { body: { requestId: request.requestId, code: value }, auth: false });
      resetToken = r.resetToken;
      router.replace('/reset-new');
    } catch (err) {
      setError(errorText(err));
      setCode('');
      setBusy(false);
    }
  }

  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <AuthShell onBack={back} compact>
      <Title>{t.rcCodeTitle}</Title>
      <CodeInput value={code} onChange={setCode} onDone={(d) => void submit(d)} error={!!error} />
      <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, fontWeight: '700', color: left > 0 ? p.tealInk : p.danger }}>{left > 0 ? `${mm}:${ss}` : t.rcExpired}</Text>
      <Text style={{ fontSize: 14, lineHeight: 20, color: p.text }}>
        {t.rcSent} <Text style={{ fontWeight: '700', color: p.tealInk }}>{request?.sentTo ?? ''}</Text>. {t.rcInbox}
      </Text>
      <Pressable onPress={resend} disabled={wait > 0} accessibilityRole="link" hitSlop={8} style={{ minHeight: 36, justifyContent: 'center' }}>
        <Text style={{ fontSize: 14, fontWeight: '700', color: wait > 0 ? p.text2 : p.tealInk, textDecorationLine: 'underline' }}>{wait > 0 ? `${t.rcNoCode} (${wait}s)` : t.rcNoCode}</Text>
      </Pressable>
      <Note>{error}</Note>
      <Primary title={t.rcVerify} onPress={() => submit()} busy={busy} disabled={code.length !== 6} />
    </AuthShell>
  );
}

/** Step 3 of forgot password: choose the new password. */
export function ResetNewScreen() {
  const { t } = useT();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!resetToken) return router.replace('/forgot');
    if (password.length < 8) {
      setError(t.ruleLen);
      return;
    }
    if (confirm !== password) {
      setError(t.passwordsDiffer);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/v1/auth/password/reset', { body: { token: resetToken, password }, auth: false });
      resetToken = null;
      request = null;
      router.replace('/sign-in');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'reset_invalid') resetToken = null;
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <AuthShell onBack={() => router.replace('/sign-in')} compact>
      <Title sub={t.rcNewSub}>{t.resetTitle}</Title>
      <FloatPassword label={t.newPassword} autoComplete="new-password" textContentType="newPassword" value={password} onChangeText={setPassword} />
      <FloatPassword label={t.confirmPassword} autoComplete="new-password" textContentType="newPassword" value={confirm} onChangeText={setConfirm} onSubmitEditing={submit} />
      <Note>{error}</Note>
      <Primary title={t.savePassword} onPress={submit} busy={busy} disabled={!password || !confirm} />
    </AuthShell>
  );
}
