import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';

import { useAuth } from './context';
import { useT } from './i18n';
import { AuthShell, Icon, Note, Primary, Title, usePalette } from './kit';
import { routeForStage } from './nav';

// Set by the code screen right after the email is verified.
let info: { username: string; teen: boolean } | null = null;
export function saveWelcome(v: { username: string; teen: boolean }) {
  info = v;
}

/** Shown once, after the email code is right: the username we made, and what comes next. */
export function WelcomeScreen() {
  const { t } = useT();
  const p = usePalette();
  const router = useRouter();
  const { me } = useAuth();

  function go() {
    const to = routeForStage(me);
    if (to === '/') {
      if (router.canDismiss()) router.dismissAll();
      router.navigate('/');
    } else {
      router.replace(to);
    }
  }

  return (
    <AuthShell>
      <View style={{ alignItems: 'center', gap: 10 }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: p.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={32} color={p.tealInk} />
        </View>
        <Title sub={t.welcomeSub}>{t.welcomeTitle}</Title>
      </View>
      <View style={{ borderRadius: 16, borderWidth: 1, borderColor: p.line, padding: 16, gap: 4, backgroundColor: p.sea1 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: p.text2 }}>{t.yourUsername}</Text>
        <Text selectable style={{ fontSize: 22, fontWeight: '800', color: p.text }}>@{info?.username ?? ''}</Text>
        <Text style={{ fontSize: 14, color: p.text2 }}>{t.usernameNote}</Text>
      </View>
      {info?.teen ? <Note kind="info">{t.teenNote}</Note> : null}
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
        <Icon name="phone" size={22} color={p.tealInk} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: p.text }}>{t.phoneSoonTitle}</Text>
          <Text style={{ fontSize: 14, color: p.text2 }}>{t.phoneSoonSub}</Text>
        </View>
      </View>
      <Primary title={t.letsGo} arrow onPress={go} />
    </AuthShell>
  );
}
