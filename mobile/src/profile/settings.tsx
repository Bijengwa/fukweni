import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Linking, Pressable, useColorScheme as usePhoneScheme, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/context';
import { LANGUAGES, setLangChoice, useLangChoice, useT, type LangChoice } from '@/auth/i18n';
import { VERSION_NAME } from '@/bible/credit';
import { effectiveVersion, useBibleData } from '@/bible/store';
import { usePrefs } from '@/prefs/store';
import { ChoiceSheet, Toggle, ValueText, useSheet } from './controls';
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

export function SettingsScreen() {
  const t = useTokens();
  const router = useRouter();
  const { me, signOut } = useAuth();
  const { lang } = useT();
  const langChoice = useLangChoice();
  const { prefs, set } = usePrefs();
  const scheme = usePhoneScheme();
  const { data, setVersion } = useBibleData();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const signedIn = !!me && me.account_stage === 'active';
  const langSheet = useSheet();
  const bibleSheet = useSheet();
  const dark = prefs.theme === 'system' ? scheme === 'dark' : prefs.theme === 'dark';
  const shownVersion = effectiveVersion(data);
  const chosenVersion = data?.version ?? 'auto';
  const auto = L('Automatic (by your region)', 'Otomatiki (kulingana na eneo lako)');
  const langLabel = langChoice === 'auto' ? `${auto.split(' (')[0]} · ${LANGUAGES.find((l) => l.code === lang)?.name ?? ''}` : LANGUAGES.find((l) => l.code === langChoice)?.name ?? '';
  const bibleLabel = (chosenVersion === 'auto' ? `${L('Automatic', 'Otomatiki')} · ` : '') + VERSION_NAME[shownVersion].short;
  return (
    <Page title={L('Settings', 'Mipangilio')}>
      <GroupTitle>{L('Appearance', 'Mwonekano')}</GroupTitle>
      <Group>
        <Row
          icon={<PIcon d={ICON.moon} />}
          title={L('Dark mode', 'Hali ya giza')}
          sub={prefs.theme === 'system' ? L('Follows your phone setting', 'Inafuata mpangilio wa simu yako') : L('Calm ocean colours for the night', 'Rangi tulivu za bahari kwa usiku')}
          right={<Toggle on={dark} onChange={(v) => void set({ theme: v ? 'dark' : 'light' })} label={L('Dark mode', 'Hali ya giza')} />}
          footer={prefs.theme !== 'system' ? (
            <Pressable onPress={() => void set({ theme: 'system' })} accessibilityRole="button" hitSlop={6}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: t.accent, paddingTop: 2 }}>{L("Use my phone's setting", 'Tumia mpangilio wa simu yangu')}</Text>
            </Pressable>
          ) : undefined}
        />
        <Row icon={<PIcon d={ICON.globe} />} title={L('Language', 'Lugha')} sub={L('App language', 'Lugha ya programu')} onPress={langSheet.show} right={<ValueText>{langLabel}</ValueText>} />
        <Row icon={<PIcon d={ICON.book} />} title={L('Bible version', 'Toleo la Biblia')} sub={L('Default for reading', 'Kwa kusoma')} onPress={bibleSheet.show} right={<ValueText>{bibleLabel}</ValueText>} last />
      </Group>

      <GroupTitle>{L('Notifications', 'Arifa')}</GroupTitle>
      <Group>
        <Row icon={<PIcon d={ICON.bell} />} title={L('From my church', 'Kutoka kanisani kwangu')} sub={L('Announcements, events, plans', 'Matangazo, matukio, mipango')} right={<Toggle on={prefs.notifChurch} onChange={(v) => void set({ notifChurch: v })} label={L('From my church', 'Kutoka kanisani kwangu')} />} />
        <Row icon={<PIcon d={ICON.book} />} title={L('New sermons and series', 'Mahubiri na mfululizo mpya')} sub={L('When a series you follow gets a new part', 'Mfululizo unaofuata ukipata sehemu mpya')} right={<Toggle on={prefs.notifSermons} onChange={(v) => void set({ notifSermons: v })} label={L('New sermons and series', 'Mahubiri na mfululizo mpya')} />} />
        <Row icon={<PIcon d={ICON.user} />} title={L('Prayer and answers', 'Maombi na majibu')} sub={L('When someone prays or answers', 'Mtu akiomba au akijibu')} right={<Toggle on={prefs.notifPrayer} onChange={(v) => void set({ notifPrayer: v })} label={L('Prayer and answers', 'Maombi na majibu')} />} last />
      </Group>

      <GroupTitle>{L('Privacy & attendance', 'Faragha na mahudhurio')}</GroupTitle>
      <Group>
        <Row icon={<PIcon d={ICON.pin2} />} title={L('Automatic attendance', 'Mahudhurio ya otomatiki')} sub={L('Uses GPS only during service times. Off until you turn it on.', 'Hutumia GPS wakati wa ibada tu. Imezimwa hadi uiwashe.')} right={<Toggle on={prefs.autoAttendance} onChange={(v) => void set({ autoAttendance: v })} label={L('Automatic attendance', 'Mahudhurio ya otomatiki')} />} />
        <Row icon={<PIcon d={ICON.shield} />} title={L('Show my attendance to leaders', 'Onyesha mahudhurio yangu kwa viongozi')} sub={L('Pastors and ushers of my church', 'Wachungaji na wakaribishaji wa kanisa langu')} right={<Toggle on={prefs.showAttendance} onChange={(v) => void set({ showAttendance: v })} label={L('Show my attendance to leaders', 'Onyesha mahudhurio yangu kwa viongozi')} />} last />
      </Group>

      <ChoiceSheet
        visible={langSheet.open}
        title={L('Language', 'Lugha')}
        value={langChoice}
        options={[{ value: 'auto', label: auto }, ...LANGUAGES.map((l) => ({ value: l.code as LangChoice, label: l.name }))]}
        onPick={(v) => setLangChoice(v)}
        onClose={langSheet.hide}
      />
      <ChoiceSheet
        visible={bibleSheet.open}
        title={L('Bible version', 'Toleo la Biblia')}
        value={chosenVersion}
        options={[
          { value: 'auto', label: auto },
          { value: 'kjv', label: VERSION_NAME.kjv.en },
          { value: 'onmm', label: VERSION_NAME.onmm.en },
        ]}
        onPick={(v) => void setVersion(v)}
        onClose={bibleSheet.hide}
      />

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
