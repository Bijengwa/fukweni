import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { api, errorText } from './api';
import { useAuth } from './context';
import { useT } from './i18n';
import { AuthShell, Box, Note, Primary, Title, usePalette } from './kit';

/** Edit profile: name, bio and username. The username was made from the email; it can be changed once a day. */
export function EditProfileScreen() {
  const { t } = useT();
  const p = usePalette();
  const router = useRouter();
  const { me, reload } = useAuth();
  const [name, setName] = useState(me?.name ?? '');
  const [bio, setBio] = useState(me?.bio ?? '');
  const [username, setUsername] = useState(me?.username ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setBusy(true);
    setError('');
    try {
      if (name.trim().length < 2) throw new Error(t.fullNamePh);
      await api('/v1/me/profile', { method: 'PATCH', body: { name: name.trim(), bio: bio.trim() } });
      if (username.trim().toLowerCase() !== (me?.username ?? '')) {
        await api('/v1/me/username', { method: 'PATCH', body: { username: username.trim() } });
      }
      await reload();
      router.back();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <AuthShell onBack={() => router.back()}>
      <Title>{t.editProfile}</Title>
      <Box outside label={t.fullName} icon="user" placeholder={t.fullNamePh} autoComplete="name" textContentType="name" value={name} onChangeText={setName} />
      <Box outside label={t.yourUsername} icon="user" autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} />
      <Text style={{ fontSize: 13, color: p.text2, marginTop: -6 }}>{t.usernameRules}</Text>
      <Box outside label={t.bio} icon="info" placeholder={t.bioPh} multiline maxLength={300} value={bio} onChangeText={setBio} />
      <Note>{error}</Note>
      <Primary title={t.save} onPress={save} busy={busy} />
    </AuthShell>
  );
}
