import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { useT } from '@/auth/i18n';
import { usePrefs } from '@/prefs/store';
import { useTokens } from '@/profile/tokens';
import { checkIn, clock, codeOf, getNow, lasted, messageOf, nextService, saveConsents, type Now } from './api';
import { AttendanceNotice } from './notice';
import { Card, MiniMap, Pill, Tag } from './ui';

type How = 'gps' | 'self';

/** "Service attendance" from the design: is a service running, am I checked in, and the button to check in. */
export function AttendanceCard() {
  const t = useTokens();
  const router = useRouter();
  const { lang } = useT();
  const { prefs } = usePrefs();
  const [now, setNow] = useState<Now | null>(null);
  const [notice, setNotice] = useState<How | null>(null);
  const [busy, setBusy] = useState<How | null>(null);
  const [error, setError] = useState('');
  const [time, setTime] = useState(() => Date.now());
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);

  const load = useCallback(async () => {
    try {
      setNow(await getNow());
      setTime(Date.now());
    } catch {
      /* offline: keep what is on screen */
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
      const id = setInterval(() => void load(), 60_000);
      return () => clearInterval(id);
    }, [load]),
  );

  const church = now?.churches.find((c) => c.service) ?? now?.churches[0];
  if (!now || !church) return null;
  const { service, mine } = church;

  async function go(how: How) {
    if (!service) return;
    setBusy(how);
    setError('');
    try {
      await checkIn(service.id, how);
      setNotice(null);
      await load();
    } catch (err) {
      if (codeOf(err) === 'consent_required') setNotice(how);
      else {
        setNotice(null);
        setError(messageOf(err, lang));
      }
    } finally {
      setBusy(null);
    }
  }
  function tap(how: How) {
    setError('');
    if (how === 'gps' ? now!.consents.gps : now!.consents.record) void go(how);
    else setNotice(how);
  }
  async function agree(how: How, share: boolean) {
    setBusy(how);
    setError('');
    try {
      // Only what was on the sheet: GPS is saved as a yes only when the sheet was about GPS.
      await saveConsents({ religious_data: true, ...(how === 'gps' ? { gps_attendance: true } : {}), ...(share ? { share_attendance_with_leaders: true } : {}) });
    } catch (err) {
      setError(messageOf(err, lang));
      setBusy(null);
      return;
    }
    await go(how);
  }

  const next = nextService(church.schedule, lang);
  const useGps = prefs.gpsCheckIn && church.hasPlace;
  const tag = !service ? <Tag tone="soft" label={L('NO SERVICE NOW', 'HAKUNA IBADA SASA')} />
    : !mine ? <Tag tone="soft" label={L('SERVICE NOW', 'IBADA INAENDELEA')} />
    : mine.counted ? <Tag tone="good" label={L('ATTENDED ✓', 'UMEHUDHURIA ✓')} />
    : <Tag tone="warn" label={L('WAITING', 'INASUBIRI')} />;
  const running = service ? lasted(service.startedAt, time, lang) : '';
  const line1 = service ? `${service.name} · ${L(`${running} so far`, running)}` : next ? `${L('Next', 'Ijayo')}: ${next}` : church.name;
  const line2 = !service ? L('You can check in here when a service starts.', 'Unaweza kujiandikisha hapa ibada ikianza.')
    : mine?.counted ? `${L('Checked in at', 'Umeandikishwa saa')} ${clock(mine.at)} · ${mine.method === 'gps' ? L('by location', 'kwa mahali') : L('by an usher', 'na mhudumu')}`
    : mine ? L('Tell an usher you are here. They will confirm you.', 'Mwambie mhudumu kuwa umefika. Atakuthibitisha.')
    : now.needsParent ? L('Your parent or guardian must say yes first, in their own Fukweni account.', 'Mzazi au mlezi wako lazima akubali kwanza, kwenye akaunti yake ya Fukweni.')
    : L('Tap when you are at church.', 'Gusa ukiwa kanisani.');

  return (
    <Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <Text accessibilityRole="header" style={{ fontSize: 14, fontWeight: '700', color: t.ink }}>{L('Service attendance', 'Mahudhurio ya ibada')}</Text>
        {tag}
      </View>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <MiniMap inside={!!mine?.counted} />
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: t.ink }}>{line1}</Text>
          <Text style={{ fontSize: 11, lineHeight: 16, color: t.muted }}>{line2}</Text>
        </View>
      </View>
      {error && !notice ? <Text accessibilityRole="alert" style={{ fontSize: 12, lineHeight: 17, color: t.danger }}>{error}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {service && !mine && !now.needsParent ? (
          <>
            {useGps ? <Pill label={L('Check in', 'Jiandikishe')} busy={busy === 'gps'} disabled={busy === 'self'} onPress={() => tap('gps')} /> : null}
            <Pill kind={useGps ? 'line' : 'fill'} label={L('Without location', 'Bila mahali')} busy={busy === 'self'} disabled={busy === 'gps'} onPress={() => tap('self')} />
          </>
        ) : (
          <Pill kind="line" label={L('My attendance', 'Mahudhurio yangu')} onPress={() => router.push('/attendance' as never)} />
        )}
      </View>
      <Text style={{ fontSize: 11, lineHeight: 16, color: t.muted }}>
        {L('Your location is read once, when you tap Check in, and is not saved. We keep only that you came, the service, the time and how you checked in.', 'Mahali ulipo panasomwa mara moja, unapogusa Jiandikishe, na hapahifadhiwi. Tunahifadhi tu kwamba ulikuja, ibada, muda na jinsi ulivyojiandikisha.')}
      </Text>
      {notice ? (
        <AttendanceNotice
          key={notice}
          how={notice}
          church={church.name}
          busy={busy !== null}
          error={error}
          onAgree={(share) => void agree(notice, share)}
          onWithout={() => tap('self')}
          onClose={() => { setNotice(null); setError(''); }}
        />
      ) : null}
    </Card>
  );
}
