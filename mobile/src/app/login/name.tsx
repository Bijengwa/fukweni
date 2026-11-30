import { useState } from 'react';

import { Button, Choice, FormMessage, FormScreen, TextField } from '@/components/form';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { finishLogin } from '@/lib/login-flow';

/** Step 3 for new accounts: name and language. */
export default function NameScreen() {
  const { state, reload } = useAuth();
  const current = state.status === 'signed_in' ? state.user : null;
  const [name, setName] = useState(current?.name ?? '');
  const [language, setLanguage] = useState<'sw' | 'en'>(current?.language ?? 'sw');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await api.updateMe({ name: name.trim(), language });
      await reload();
      finishLogin();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormScreen title="Welcome!" subtitle="Tell us your name. Your church and other people will see it.">
      <TextField
        label="Full name"
        placeholder="First and last name"
        autoCapitalize="words"
        textContentType="name"
        autoComplete="name"
        autoFocus
        value={name}
        onChangeText={setName}
        maxLength={120}
      />
      <Choice
        label="Language"
        value={language}
        onChange={setLanguage}
        options={[
          { value: 'sw', label: 'Kiswahili' },
          { value: 'en', label: 'English' },
        ]}
      />
      <FormMessage text={error} />
      <Button title="Continue" onPress={save} disabled={name.trim().length < 2} loading={busy} />
      <FormMessage tone="info" text="You can join your church from the Churches tab." />
    </FormScreen>
  );
}
