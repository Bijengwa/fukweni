import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import { api, errorText } from './api';
import { useAuth } from './context';
import { COUNTRIES, toE164 } from './countries';
import { useT } from './i18n';
import { useFinishAuth } from './nav';
import { AuthShell, Note, PhoneBox, Primary, TextLink, Title } from './kit';

function Envelope() {
  return (
    <View style={{ alignItems: 'center', marginBottom: -8 }}>
      <Svg width={200} height={120} viewBox="0 0 200 120">
        <Ellipse cx={60} cy={100} rx={38} ry={22} fill="#7FCF8A" opacity={0.7} />
        <Rect x={62} y={30} width={92} height={64} rx={10} fill="#BFE8F0" />
        <Path d="M62 38l46 32 46-32" fill="none" stroke="#2AA7B5" strokeWidth={6} strokeLinejoin="round" />
        <Circle cx={150} cy={86} r={18} fill="#14909C" />
        <Path d="M142 86l6 6 11-12" fill="none" stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M162 22l6-8M172 34l9-3M150 16l1-9" stroke="#2AA7B5" strokeWidth={4} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** Teen (13 to 17): ask a parent or guardian to approve the account. */
export function Waiting() {
  const { t } = useT();
  const { refreshStage, signOut } = useAuth();
  const finish = useFinishAuth();
  const [sent, setSent] = useState(false);
  const [dial, setDial] = useState(COUNTRIES[0]!.dial);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    api<{ link: { status: string } | null }>('/v1/me/guardian').then((r) => setSent(r.link?.status === 'invited')).catch(() => undefined);
  }, []);

  async function send() {
    if (phone.replace(/\D/g, '').length < 7) {
      setError(t.phoneNeeded);
      return;
    }
    setBusy(true);
    setError('');
    setNote('');
    try {
      await api('/v1/me/guardian', { body: { phone: toE164(dial, phone) } });
      setNote(t.sent);
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    const me = await refreshStage();
    if (me?.account_stage === 'waiting_parent') setNote(t.notYet);
    else finish(me);
  }

  return (
    <AuthShell art={<Envelope />} onBack={() => finish(null)}>
      <Title sub={t.parentSub}>{t.parentTitle}</Title>
      <PhoneBox outside label={t.parentContact} dial={dial} onDial={setDial} value={phone} onChange={setPhone} />
      <Note>{error}</Note>
      <Note kind="success">{note || (sent ? t.sent : '')}</Note>
      <Primary title={sent ? t.sendAgain : t.sendApproval} onPress={send} busy={busy} />
      <Note kind="info">{t.parentInfo}</Note>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <TextLink title={t.approvedCheck} onPress={check} />
        <TextLink title={t.signOut} onPress={() => void signOut().then(() => finish(null))} />
      </View>
    </AuthShell>
  );
}
