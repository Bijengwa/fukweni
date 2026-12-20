import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/context';
import { setLang, useT } from '@/auth/i18n';
import { Icon } from '@/auth/kit';
import { PRIVACY_URL, TERMS_URL } from '@/auth/policy';
import { Group, ICON, PIcon, Row } from './parts';
import { useTokens } from './tokens';

/** A page with the prototype's sticky top bar: back arrow and title. */
export function Page({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  const t = useTokens();
  const router = useRouter();
  const { lang } = useT();
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: t.bg, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingLeft: 4, paddingRight: 12, gap: 2 }}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile' as never))} accessibilityRole="button" accessibilityLabel={lang === 'sw' ? 'Rudi' : 'Back'} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="back" color={t.ink} />
          </Pressable>
          <Text accessibilityRole="header" style={{ flex: 1, fontSize: 16, fontWeight: '700', color: t.ink }}>{title}</Text>
          {right}
        </View>
      </SafeAreaView>
      <ScrollView contentContainerStyle={{ padding: 12, gap: 8, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

export function GroupTitle({ children }: { children: string }) {
  const t = useTokens();
  return <Text style={{ fontSize: 12, fontWeight: '700', color: t.muted, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: 4, paddingTop: 6, paddingBottom: 2 }}>{children}</Text>;
}

const Value = ({ children }: { children: string }) => {
  const t = useTokens();
  return <Text style={{ fontSize: 13, color: t.muted }}>{children} ›</Text>;
};

export function SettingsScreen() {
  const t = useTokens();
  const router = useRouter();
  const { me, signOut } = useAuth();
  const { lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const signedIn = !!me && me.account_stage === 'active';
  return (
    <Page title={L('Settings', 'Mipangilio')}>
      <GroupTitle>{L('Appearance', 'Mwonekano')}</GroupTitle>
      <Group>
        <Row icon={<PIcon d={ICON.moon} />} title={L('Dark mode', 'Hali ya giza')} sub={L('Follows your phone setting', 'Inafuata mpangilio wa simu yako')} right={<Value>{L('Auto', 'Otomatiki')}</Value>} />
        <Row icon={<PIcon d={ICON.globe} />} title={L('Language', 'Lugha')} sub="Lugha ya programu" onPress={() => setLang(lang === 'sw' ? 'en' : 'sw')} right={<Value>{lang === 'sw' ? 'Kiswahili' : 'English'}</Value>} />
        <Row icon={<PIcon d={ICON.book} />} title={L('Bible version', 'Toleo la Biblia')} sub={L('Default for reading', 'Kwa kusoma')} right={<Value>KJV</Value>} last />
      </Group>

      {signedIn ? (
        <>
          <GroupTitle>{L('Account', 'Akaunti')}</GroupTitle>
          <Group>
            <Row icon={<PIcon d={ICON.user} />} title={L('Edit profile', 'Hariri wasifu')} sub={me?.username ? `@${me.username}` : undefined} onPress={() => router.push('/edit-profile' as never)} />
            {me?.phone_number && !me.phone_number_verified ? (
              <Row icon={<PIcon d={ICON.phone} />} title={L('Verify your phone', 'Thibitisha simu yako')} sub={me.phone_number} onPress={() => router.push('/verify-phone' as never)} />
            ) : null}
            <Row icon={<PIcon d={ICON.shield} />} title={L('Account and security', 'Akaunti na usalama')} sub={L('Privacy choices, signed-in devices, delete account', 'Faragha, vifaa vilivyoingia, futa akaunti')} onPress={() => router.push('/account' as never)} last />
          </Group>
        </>
      ) : (
        <>
          <GroupTitle>{L('Account', 'Akaunti')}</GroupTitle>
          <Group>
            <Row icon={<PIcon d={ICON.user} />} title={L('Sign in', 'Ingia')} sub={L('Or create an account', 'Au fungua akaunti')} onPress={() => router.push('/sign-in' as never)} last />
          </Group>
        </>
      )}

      <GroupTitle>{L('About', 'Kuhusu')}</GroupTitle>
      <Group>
        <Row icon={<PIcon d={ICON.help} />} title={L('Terms and Conditions', 'Masharti na Vigezo')} onPress={() => void Linking.openURL(TERMS_URL)} />
        <Row icon={<PIcon d={ICON.lock} />} title={L('Privacy Policy', 'Sera ya Faragha')} onPress={() => void Linking.openURL(PRIVACY_URL)} last />
      </Group>

      {me ? (
        <Pressable onPress={async () => { await signOut(); router.dismissAll?.(); router.replace('/profile' as never); }} accessibilityRole="button" style={{ height: 44, marginTop: 8, borderRadius: 12, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: t.danger, fontSize: 14, fontWeight: '700' }}>{L('Log out', 'Toka')}</Text>
        </Pressable>
      ) : null}
    </Page>
  );
}
