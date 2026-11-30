import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, FormMessage } from '@/components/form';
import { Card, Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError, type DeviceSession, type Invite, type ProfileUnit } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const ROLE_LABELS: Record<string, string> = {
  org_admin: 'Organization admin',
  supervisor: 'Supervisor',
  church_admin: 'Church admin',
  editor: 'Editor',
  usher: 'Usher',
  leader: 'Leader',
};

const roleText = (roles: string[]) => roles.map((r) => ROLE_LABELS[r] ?? r).join(', ');

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="subtitle">{title}</ThemedText>
      {children}
    </View>
  );
}

/** One row in the profile switcher. */
function ProfileRow({ title, sub, active, onPress }: { title: string; sub: string; active: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      onPress={onPress}
      style={[styles.row, { backgroundColor: active ? theme.backgroundSelected : theme.backgroundElement, borderColor: active ? theme.accent : theme.line }]}>
      <View style={styles.rowText}>
        <ThemedText type="smallBold">{title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {sub}
        </ThemedText>
      </View>
      {active ? <ThemedText style={{ color: theme.accent, fontWeight: 700 }}>✓</ThemedText> : null}
    </Pressable>
  );
}

function GuestProfile() {
  return (
    <Screen title="Profile" subtitle="Log in to join your church, post, ask questions and save your reading.">
      <Button title="Log in with phone number" onPress={() => router.push('/login')} />
      <Card title="Appearance" body="Light or dark mode follows your phone settings." />
    </Screen>
  );
}

export default function ProfileScreen() {
  const { state, actingAs, setActingAs, reload, signOut } = useAuth();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const signedIn = state.status === 'signed_in';

  const loadExtras = useCallback(async () => {
    if (!signedIn) return;
    try {
      const [inv, ses] = await Promise.all([api.invites(), api.sessions()]);
      setInvites(inv.invites);
      setSessions(ses.sessions);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load.');
    }
  }, [signedIn]);

  useFocusEffect(
    useCallback(() => {
      loadExtras();
    }, [loadExtras]),
  );

  if (state.status === 'loading') return <Screen title="Profile" />;
  if (state.status === 'guest') return <GuestProfile />;

  const { user, profiles } = state;

  async function accept(inv: Invite) {
    setBusyId(inv.id);
    try {
      await api.acceptInvite(inv.id);
      await Promise.all([reload(), loadExtras()]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not accept.');
    } finally {
      setBusyId(null);
    }
  }

  async function endSession(s: DeviceSession) {
    setBusyId(s.id);
    try {
      await api.endSession(s.id);
      await loadExtras();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not log out that device.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Screen title={user.name ?? 'Profile'} subtitle={user.phone ?? undefined}>
      <FormMessage text={error} />

      <Section title="Acting as">
        <ThemedText type="small" themeColor="textSecondary">
          Posts and actions are done as the profile you choose here.
        </ThemedText>
        <ProfileRow title={user.name ?? 'Me'} sub="Personal" active={actingAs === null} onPress={() => setActingAs(null)} />
        {profiles.map((p: ProfileUnit) => (
          <ProfileRow
            key={p.id}
            title={p.name}
            sub={`${roleText(p.roles)}${p.status === 'pending' ? ' · waiting for verification' : ''}`}
            active={actingAs === p.id}
            onPress={() => setActingAs(p.id)}
          />
        ))}
      </Section>

      {invites.length > 0 ? (
        <Section title="Invitations">
          {invites.map((inv) => (
            <View key={inv.id} style={styles.inviteCard}>
              <Card
                title={`${ROLE_LABELS[inv.role] ?? inv.role} at ${inv.unit.name}`}
                body={`From ${inv.invitedBy ?? 'a leader'} · open until ${new Date(inv.expiresAt).toLocaleDateString()}`}
              />
              <Button title="Accept" onPress={() => accept(inv)} loading={busyId === inv.id} />
            </View>
          ))}
        </Section>
      ) : null}

      <Section title="Account">
        <Button title="Edit name and language" variant="secondary" onPress={() => router.push('/login/name')} />
      </Section>

      <Section title="Devices">
        {sessions.map((s) => (
          <View key={s.id} style={styles.deviceRow}>
            <View style={styles.rowText}>
              <ThemedText type="smallBold">
                {s.deviceName ?? 'Phone'}
                {s.current ? ' (this phone)' : ''}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Last used {new Date(s.lastSeenAt).toLocaleDateString()}
              </ThemedText>
            </View>
            {!s.current ? (
              <View style={styles.deviceButton}>
                <Button title="Log out" variant="secondary" onPress={() => endSession(s)} loading={busyId === s.id} />
              </View>
            ) : null}
          </View>
        ))}
      </Section>

      <Button title="Log out" variant="danger" onPress={signOut} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two, marginTop: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: 16, padding: Spacing.three, gap: Spacing.two },
  rowText: { flex: 1, gap: 2 },
  inviteCard: { gap: Spacing.two },
  deviceRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one },
  deviceButton: { minWidth: 110 },
});
