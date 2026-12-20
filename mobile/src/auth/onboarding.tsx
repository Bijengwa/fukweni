import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Notice, Panel, SwitchRow } from '@/components/ui';
import { ThemedText } from '@/components/themed-text';
import { api, errorText } from './api';
import { useAuth } from './context';
import { CONSENTS, ageFrom } from './policy';

/** First-time setup: name and date of birth, then each consent on its own switch. */
export function Onboarding() {
  const { me, reload } = useAuth();
  const [name, setName] = useState(me?.name ?? '');
  const [birth, setBirth] = useState(me?.birth_date ?? '');
  const [step, setStep] = useState<'profile' | 'consents'>(me?.name && me?.birth_date ? 'consents' : 'profile');
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [policyVersion, setPolicyVersion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ policyVersion: string; consents: Record<string, boolean> }>('/v1/me/consents')
      .then((r) => {
        setPolicyVersion(r.policyVersion);
        setChoices(r.consents);
      })
      .catch(() => undefined);
  }, []);

  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(birth) && !Number.isNaN(Date.parse(birth));
  const dobSource = me?.birth_date ?? (validDate ? birth : null);
  const age = dobSource ? ageFrom(dobSource) : null;
  const isTeen = age !== null && age < 18;

  async function saveProfile() {
    setBusy(true);
    setError('');
    try {
      const body: Record<string, string> = { name: name.trim() };
      if (!me?.birth_date) body.birthDate = birth;
      await api('/v1/me/profile', { method: 'PATCH', body });
      await reload();
      setStep('consents');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveConsents() {
    setBusy(true);
    setError('');
    try {
      const allowed = CONSENTS.filter((c) => !isTeen || c.teen);
      const consents = Object.fromEntries(allowed.map((c) => [c.key, Boolean(choices[c.key])]));
      await api('/v1/me/consents', { body: { policyVersion, consents } });
      await reload();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  if (step === 'profile') {
    return (
      <Panel>
        <ThemedText type="small" themeColor="textSecondary">Step 1 of 2</ThemedText>
        <ThemedText type="subtitle">About you</ThemedText>
        <Field label="Your name" autoComplete="name" textContentType="name" maxLength={80} value={name} onChangeText={setName} />
        {me?.birth_date ? null : (
          <Field label="Date of birth" placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" maxLength={10} value={birth} onChangeText={setBirth} hint="You must be 13 or older. Under 18 needs a parent or guardian to approve. You cannot change this later." />
        )}
        {age !== null && age < 13 ? <Notice kind="warning">Sorry, Fukweni is for people aged 13 and older.</Notice> : null}
        <Notice>{error}</Notice>
        <Button title="Continue" onPress={saveProfile} busy={busy} disabled={name.trim().length < 2 || (!me?.birth_date && !validDate) || (age !== null && age < 13)} />
      </Panel>
    );
  }
  return (
    <Panel>
      <ThemedText type="small" themeColor="textSecondary">Step 2 of 2</ThemedText>
      <ThemedText type="subtitle">Your choices</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">Each switch is a separate choice. You can change them later.</ThemedText>
      {isTeen ? <Notice kind="info">Because you are under 18, your parent or guardian will choose the other settings when they approve your account.</Notice> : null}
      <View>
        {CONSENTS.filter((c) => !isTeen || c.teen).map((c) => (
          <SwitchRow key={c.key} label={c.label + (c.required ? ' (required)' : '')} description={c.description} value={Boolean(choices[c.key])} onChange={(v) => setChoices((x) => ({ ...x, [c.key]: v }))} />
        ))}
      </View>
      <Notice>{error}</Notice>
      <Button title="Finish" onPress={saveConsents} busy={busy} disabled={!choices.terms || !choices.privacy || !policyVersion} />
    </Panel>
  );
}
