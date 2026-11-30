import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform } from 'react-native';

import { Button, FormMessage, FormScreen, TextField } from '@/components/form';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { finishLogin } from '@/lib/login-flow';

function confirm(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(`${title}\n\n${message}`) ?? false);
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Yes, it is new', style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

/**
 * Step 2b, only when the number was not used for a long time.
 * Phone companies give old numbers to new people, so we check it is the same person.
 */
export default function IdentityScreen() {
  const { token, hasName } = useLocalSearchParams<{ token: string; hasName?: string }>();
  const { signIn } = useAuth();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState(false);

  async function done(res: Awaited<ReturnType<typeof api.confirmIdentity>>) {
    await signIn(res);
    if (res.isNewUser || !res.user.name) router.replace('/login/name');
    else finishLogin();
  }

  async function checkName() {
    setError(null);
    setBusy(true);
    try {
      await done(await api.confirmIdentity(token, { name }));
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === 'too_many_attempts' || e.code === 'challenge_expired') setEnded(true);
        const left = typeof e.data.attemptsLeft === 'number' && e.data.attemptsLeft > 0 ? ` ${e.data.attemptsLeft} tries left.` : '';
        setError(e.message + left);
      } else setError('Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function newOwner() {
    const ok = await confirm(
      'Is this number new to you?',
      'The old account on this number will be closed and you will start a new account. Church roles from the old account will not move to you.',
    );
    if (!ok) return;
    setBusy(true);
    try {
      await done(await api.confirmIdentity(token, { newOwner: true }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
      if (e instanceof ApiError && e.code === 'challenge_expired') setEnded(true);
    } finally {
      setBusy(false);
    }
  }

  if (ended) {
    return (
      <FormScreen title="Please start again" subtitle={error ?? 'This step has ended.'}>
        <Button title="Start again" onPress={() => router.replace('/login')} />
      </FormScreen>
    );
  }

  return (
    <FormScreen
      title="Is this you?"
      subtitle="This number has not been used on Fukweni for a long time. To keep accounts safe, type the full name on the account.">
      {hasName !== '0' ? (
        <>
          <TextField
            label="Full name on the account"
            placeholder="First and last name"
            autoCapitalize="words"
            textContentType="name"
            autoComplete="name"
            value={name}
            onChangeText={setName}
            onSubmitEditing={checkName}
            error={error}
          />
          <Button title="Continue" onPress={checkName} disabled={name.trim().length < 2} loading={busy} />
        </>
      ) : (
        <FormMessage tone="info" text="The old account has no name, so it cannot be checked. If this number is yours, contact Fukweni support." />
      )}
      <Button title="This number is new to me" variant="secondary" onPress={newOwner} disabled={busy} />
    </FormScreen>
  );
}
