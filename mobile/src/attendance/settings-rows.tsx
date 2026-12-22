import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text } from 'react-native';

import { useAuth } from '@/auth/context';
import { useT } from '@/auth/i18n';
import { usePrefs } from '@/prefs/store';
import { Toggle } from '@/profile/controls';
import { Group, ICON, PIcon, Row } from '@/profile/parts';
import { useTokens } from '@/profile/tokens';
import { getNow, messageOf, saveConsents } from './api';

/** Settings, "Privacy & attendance". Turning something off also takes back the yes on our server, at once. */
export function AttendanceSettings() {
  const t = useTokens();
  const router = useRouter();
  const { me } = useAuth();
  const { lang } = useT();
  const { prefs, set } = usePrefs();
  const [share, setShare] = useState(false);
  const [error, setError] = useState('');
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const signedIn = me?.account_stage === 'active';

  useFocusEffect(
    useCallback(() => {
      if (signedIn) getNow().then((n) => setShare(n.consents.share)).catch(() => undefined);
    }, [signedIn]),
  );

  async function gps(on: boolean) {
    setError('');
    await set({ gpsCheckIn: on });
    if (on || !signedIn) return; // turning it on is not a yes: the notice asks at the next check-in
    try {
      await saveConsents({ gps_attendance: false });
    } catch (err) {
      await set({ gpsCheckIn: true }); // the server still has the old yes, so do not show it as off
      setError(messageOf(err, lang));
    }
  }
  async function leaders(on: boolean) {
    if (!signedIn) return router.push('/sign-in' as never);
    setError('');
    setShare(on);
    try {
      await saveConsents({ share_attendance_with_leaders: on });
    } catch (err) {
      setShare(!on);
      setError(messageOf(err, lang));
    }
  }

  const a = L('Check in with location', 'Jiandikishe kwa mahali ulipo');
  const b = L('Show my attendance to leaders', 'Onyesha mahudhurio yangu kwa viongozi');
  return (
    <>
      <Group>
        <Row icon={<PIcon d={ICON.pin2} />} title={a} sub={L('Read once when you tap Check in. We ask you before the first time.', 'Panasomwa mara moja unapogusa Jiandikishe. Tunakuuliza kabla ya mara ya kwanza.')} right={<Toggle on={prefs.gpsCheckIn} onChange={(v) => void gps(v)} label={a} />} />
        <Row icon={<PIcon d={ICON.shield} />} title={b} sub={L('Pastors and ushers of my church see my name. If off, they see a number.', 'Wachungaji na wahudumu wa kanisa langu wanaona jina langu. Ikiwa imezimwa, wanaona idadi tu.')} right={<Toggle on={share} onChange={(v) => void leaders(v)} label={b} />} last={!signedIn} />
        {signedIn ? <Row icon={<PIcon d={ICON.book} />} title={L('My attendance', 'Mahudhurio yangu')} sub={L('See or delete your records', 'Ona au futa rekodi zako')} onPress={() => router.push('/attendance' as never)} last /> : null}
      </Group>
      {error ? <Text accessibilityRole="alert" style={{ fontSize: 13, color: t.danger, paddingHorizontal: 4 }}>{error}</Text> : null}
    </>
  );
}
