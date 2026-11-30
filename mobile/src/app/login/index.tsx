import { router } from 'expo-router';
import { useState } from 'react';

import { Button, FormMessage, FormScreen, TextField } from '@/components/form';
import { api, ApiError } from '@/lib/api';
import { toFullPhone } from '@/lib/login-flow';

/** Step 1: phone number. */
export default function PhoneScreen() {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const digits = phone.replace(/\D/g, '');
  const ready = digits.length >= 9;

  async function next() {
    setError(null);
    setBusy(true);
    try {
      const out = await api.requestCode(toFullPhone(phone));
      router.push({ pathname: '/login/code', params: { phone: out.phone, cooldown: String(out.cooldownSeconds) } });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'too_many_requests') {
        // A code was sent recently: let them type it.
        const wait = Number(e.data.retryAfterSeconds ?? 60);
        router.push({ pathname: '/login/code', params: { phone: toFullPhone(phone), cooldown: String(wait), note: e.message } });
      } else {
        setError(e instanceof ApiError ? (e.code === 'invalid_input' ? 'Enter a valid phone number, for example 0712 345 678.' : e.message) : 'Something went wrong.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormScreen title="Karibu Fukweni" subtitle="Enter your phone number. We will send you a code by SMS.">
      <TextField
        label="Phone number"
        prefix="+255"
        placeholder="712 345 678"
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        autoFocus
        value={phone}
        onChangeText={setPhone}
        onSubmitEditing={() => ready && next()}
        returnKeyType="next"
        maxLength={16}
      />
      <FormMessage text={error} />
      <Button title="Send code" onPress={next} disabled={!ready} loading={busy} />
      <Button title="Not now" variant="secondary" onPress={() => router.back()} />
      <FormMessage
        tone="info"
        text="You can read the Bible and find churches without an account. You need one to post, ask, join a church or give."
      />
    </FormScreen>
  );
}
