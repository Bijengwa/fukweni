import { useRouter } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';

import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { Icon, Primary, usePalette } from '@/auth/kit';
import { routeForStage } from '@/auth/nav';
import { Onboarding } from '@/auth/onboarding';
import { Screen } from '@/components/screen';
import { GuestProfile, MyProfile } from '@/profile/profile-screen';

/**
 * Browsing is open to everyone. Signed out, this tab only says that you need to sign in; the sign-in and
 * sign-up screens open on their own, full screen, without the tab bar.
 */
export default function ProfileScreen() {
  const { me, loading } = useAuth();
  const { t } = useT();
  const router = useRouter();
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }
  if (!me) return <GuestProfile />;
  if (me.account_stage === 'needs_verification' || me.account_stage === 'waiting_parent') {
    return (
      <Screen title="Profile">
        <Prompt icon={me.account_stage === 'waiting_parent' ? 'users' : 'lock'} title={t.setupTitle} body={me.account_stage === 'waiting_parent' ? t.setupParent : t.setupVerify}>
          <Primary title={t.setupGo} arrow onPress={() => router.push(routeForStage(me))} />
        </Prompt>
      </Screen>
    );
  }
  if (me.account_stage === 'needs_profile') {
    return (
      <Screen title="Profile" subtitle="You, your churches and your settings.">
        <Onboarding />
      </Screen>
    );
  }
  return <MyProfile />;
}

function Prompt({ icon, title, body, children }: { icon: 'user' | 'users' | 'lock'; title: string; body: string; children: React.ReactNode }) {
  const p = usePalette();
  return (
    <View style={{ backgroundColor: p.card, borderColor: p.line, borderWidth: 1, borderRadius: 20, padding: 20, gap: 14 }}>
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: p.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={28} color={p.tealInk} />
      </View>
      <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '700', color: p.text }}>{title}</Text>
      <Text style={{ fontSize: 16, lineHeight: 23, color: p.text2 }}>{body}</Text>
      <View style={{ gap: 12, marginTop: 4 }}>{children}</View>
    </View>
  );
}
