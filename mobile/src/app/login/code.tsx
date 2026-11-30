import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { Button, FormMessage, FormScreen, TextField } from '@/components/form';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { finishLogin } from '@/lib/login-flow';

function useCountdown(start: number) {
  const [left, setLeft] = useState(start);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft] as const;
}

/** Step 2: the SMS code. */
export default function CodeScreen() {
  const params = useLocalSearchParams<{ phone: string; cooldown?: string; note?: string }>();
  const phone = params.phone ?? '';
  const { signIn } = useAuth();

  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(params.note ?? null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useCountdown(Number(params.cooldown ?? 60));

  async function verify(value = code) {
    if (value.length !== 6 || busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await api.verifyCode(phone, value);
      if (res.status === 'verify_identity') {
        router.replace({ pathname: '/login/identity', params: { token: res.challengeToken, hasName: res.hasName ? '1' : '0' } });
        return;
      }
      await signIn(res);
      if (res.isNewUser || !res.user.name) router.replace('/login/name');
      else finishLogin();
    } catch (e) {
      setCode('');
      if (e instanceof ApiError) {
        const left = typeof e.data.attemptsLeft === 'number' ? ` ${e.data.attemptsLeft} tries left.` : '';
        setError(e.message + left);
      } else setError('Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      const out = await api.requestCode(phone);
      setResendIn(out.cooldownSeconds);
      setNote('We sent a new code. Only the newest code works.');
    } catch (e) {
      if (e instanceof ApiError && typeof e.data.retryAfterSeconds === 'number') setResendIn(e.data.retryAfterSeconds);
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
    }
  }

  return (
    <FormScreen title="Enter the code" subtitle={`We sent a 6-digit code to ${phone}.`}>
      <TextField
        label="Code"
        placeholder="••••••"
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        autoFocus
        maxLength={6}
        value={code}
        onChangeText={(t) => {
          const v = t.replace(/\D/g, '');
          setCode(v);
          if (v.length === 6) verify(v);
        }}
        style={{ letterSpacing: 8, fontSize: 24 }}
        error={error}
      />
      <FormMessage tone="info" text={note} />
      <Button title="Continue" onPress={() => verify()} disabled={code.length !== 6} loading={busy} />
      <Button
        title={resendIn > 0 ? `Send a new code in ${resendIn}s` : 'Send a new code'}
        variant="secondary"
        onPress={resend}
        disabled={resendIn > 0}
      />
      <Button title="Change number" variant="secondary" onPress={() => router.back()} />
    </FormScreen>
  );
}
