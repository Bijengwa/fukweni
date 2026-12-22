import { useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { Easing, SlideInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/auth/i18n';
import { PRIVACY_URL } from '@/auth/policy';
import { Toggle } from '@/profile/controls';
import { ICON, PIcon } from '@/profile/parts';
import { SERIF, useTokens } from '@/profile/tokens';
import { Pill } from './ui';

const SHEET = Easing.bezier(0.32, 0.72, 0, 1);

/**
 * Shown before the phone's own location question and before anything is saved.
 * Church attendance shows a person's faith, so the law wants a clear yes given after reading this.
 */
export function AttendanceNotice({ how, church, busy, error, onAgree, onWithout, onClose }: { how: 'gps' | 'self'; church: string; busy: boolean; error: string; onAgree: (share: boolean) => void; onWithout: () => void; onClose: () => void }) {
  const t = useTokens();
  const { lang } = useT();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const [share, setShare] = useState(false);
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const gps = how === 'gps';
  const points: [string, string, string][] = [
    gps
      ? [ICON.pin2, L('Your location is read once', 'Mahali ulipo panasomwa mara moja'), L('Only when you tap Check in. We compare it with the church, then forget it. Never in the background.', 'Unapogusa Jiandikishe tu. Tunalinganisha na mahali pa kanisa, kisha tunasahau. Kamwe si programu ikiwa imefungwa.')]
      : [ICON.user, L('An usher confirms you', 'Mhudumu anakuthibitisha'), L('We do not read your location. The ushers see your name so they can say yes.', 'Hatusomi mahali ulipo. Wahudumu wanaona jina lako ili wakuthibitishe.')],
    [ICON.book, L('We save that you came', 'Tunahifadhi kwamba ulikuja'), L('Which service, the time, and how you checked in. This shows your faith, so we ask you first.', 'Ibada gani, muda, na jinsi ulivyojiandikisha. Hii huonyesha imani yako, kwa hiyo tunakuuliza kwanza.')],
    [ICON.lock, L('You are in control', 'Uamuzi ni wako'), L('Turn it off or delete your records at any time in Settings.', 'Zima au futa rekodi zako wakati wowote kwenye Mipangilio.')],
  ];
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={L('Close', 'Funga')} style={{ flexGrow: 1, minHeight: 60 }} />
        <Animated.View entering={still ? undefined : SlideInDown.duration(300).easing(SHEET)} accessibilityViewIsModal style={{ flexShrink: 1, backgroundColor: t.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
          <View style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: t.line, marginTop: 8 }} />
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: Math.max(insets.bottom, 12) + 8, gap: 16 }}>
            <View style={{ gap: 4 }}>
              <Text accessibilityRole="header" style={{ fontFamily: SERIF, fontSize: 24, lineHeight: 29, fontWeight: '600', letterSpacing: -0.2, color: t.ink }}>{L('Before you check in', 'Kabla hujajiandikisha')}</Text>
              <Text style={{ fontSize: 14, color: t.muted }}>{church}</Text>
            </View>
            {points.map(([d, title, text]) => (
              <View key={title} style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: t.soft, alignItems: 'center', justifyContent: 'center' }}><PIcon d={d} /></View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>{title}</Text>
                  <Text style={{ fontSize: 13, lineHeight: 19, color: t.muted }}>{text}</Text>
                </View>
              </View>
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: t.line, borderRadius: 12, padding: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: t.ink }}>{L('Show my name to leaders', 'Onyesha jina langu kwa viongozi')}</Text>
                <Text style={{ fontSize: 12, color: t.muted }}>{L('Your choice. If off, they only see a number.', 'Hiari yako. Ikiwa imezimwa, wanaona idadi tu.')}</Text>
              </View>
              <Toggle on={share} onChange={setShare} label={L('Show my name to leaders', 'Onyesha jina langu kwa viongozi')} />
            </View>
            {error ? <Text accessibilityRole="alert" style={{ fontSize: 13, color: t.danger }}>{error}</Text> : null}
            <View style={{ gap: 4 }}>
              <Pill big label={L('Agree and continue', 'Nakubali, endelea')} busy={busy} onPress={() => onAgree(share)} />
              {gps ? <Quiet label={L('Check in without location', 'Jiandikishe bila mahali')} onPress={onWithout} /> : null}
              <Quiet label={L('Not now', 'Si sasa')} onPress={onClose} />
              <Text accessibilityRole="link" onPress={() => void Linking.openURL(PRIVACY_URL)} style={{ fontSize: 12, color: t.muted, textAlign: 'center', textDecorationLine: 'underline', paddingVertical: 8 }}>{L('Read the Privacy Policy', 'Soma Sera ya Faragha')}</Text>
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

function Quiet({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTokens();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ fontSize: 14, fontWeight: '700', color: t.accent }}>{label}</Text>
    </Pressable>
  );
}
