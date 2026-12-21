import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { api, ApiError, errorText } from '@/auth/api';
import { checkLocal, countryByCode, type Country } from '@/auth/countries';
import { useT } from '@/auth/i18n';
import { CodeInput, Note, Primary, TextLink, usePalette } from '@/auth/kit';
import { Badge, Field, PhoneField, Sheet, SheetHeader, type Tone } from './edit-fields';

// Changing the phone or email. The backend does the real work and the real checks:
// 1. a fresh code to a contact that is already verified ("confirm it is you"), then
// 2. a code to the NEW contact. Only after step 2 does the account change.
// Until then the old verified contact stays. Nothing here marks anything verified by itself.

export type Channel = 'sms' | 'email';
type Payload = { channel: 'sms'; phone: string } | { channel: 'email'; email: string };
type Sent = { requestId: string; sentTo: string; expiresIn: number; resendAfter: number };

/** A change that waits for its code. Lives on the screen, so closing the sheet does not lose it. */
export type PendingChange = { payload: Payload; display: string; requestId: string; expiresAt: number; resendAt: number; failed?: boolean };

export type ContactStatus = { tone: Tone; icon: 'check' | 'clock' | 'alert' | 'info'; label: string };

/** The badge for a contact row: Verified, Not verified, Pending, Expired or Failed. */
export function contactStatus(pending: PendingChange | null | undefined, verified: boolean, now: number, L: (en: string, sw: string) => string): ContactStatus {
  if (pending?.failed) return { tone: 'danger', icon: 'alert', label: L('Failed', 'Imeshindwa') };
  if (pending && now >= pending.expiresAt) return { tone: 'danger', icon: 'clock', label: L('Expired', 'Imeisha muda') };
  if (pending) return { tone: 'warn', icon: 'clock', label: L('Pending', 'Inasubiri') };
  if (verified) return { tone: 'success', icon: 'check', label: L('Verified', 'Imethibitishwa') };
  return { tone: 'neutral', icon: 'info', label: L('Not verified', 'Haijathibitishwa') };
}

/** Ticks once a second while something is counting down. */
export function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Step = 'enter' | 'identity' | 'code' | 'done';

export function ContactSheet({ channel, visible, onClose, pending, setPending, onChanged, defaultCountry }: {
  channel: Channel;
  visible: boolean;
  onClose: () => void;
  pending: PendingChange | null;
  setPending: (p: PendingChange | null) => void;
  /** Called after the backend saved the new contact. Reload the profile here. */
  onChanged: () => Promise<unknown>;
  defaultCountry?: string | null;
}) {
  const p = usePalette();
  const { lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const isPhone = channel === 'sms';

  // The parent gives this sheet a new key each time it opens, so it always starts from here:
  // continue a change that waits for its code, or start clean.
  const [step, setStep] = useState<Step>(() => (pending && !pending.failed && Date.now() < pending.expiresAt ? 'code' : 'enter'));
  const [country, setCountry] = useState<Country>(() => countryByCode(defaultCountry));
  const [local, setLocal] = useState('');
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // "Confirm it is you" (step-up) state.
  const [stepUp, setStepUp] = useState<{ requestId: string; sentTo: string; resendAt: number } | null>(null);
  const [waiting, setWaiting] = useState<Payload | null>(null);
  const now = useNow(visible);

  const phone = checkLocal(country, local);
  const phoneError = !touched || phone.ok ? '' :
    phone.reason === 'empty' ? L('Enter your phone number.', 'Weka namba yako ya simu.') :
    phone.reason === 'short' ? L(`This number is too short. Example: ${country.example}`, `Namba hii ni fupi. Mfano: ${country.example}`) :
    phone.reason === 'country' ? L('Fukweni cannot send codes to this country yet.', 'Fukweni bado haiwezi kutuma namba kwa nchi hii.') :
    L(`This is not a valid ${country.name} mobile number.`, `Hii si namba sahihi ya simu ya ${country.name}.`);
  const cleanEmail = email.trim().toLowerCase();
  const emailError = !touched || EMAIL.test(cleanEmail) ? '' : L('Enter a valid email address, like name@example.com.', 'Weka barua pepe sahihi, kama jina@mfano.com.');
  const valid = isPhone ? phone.ok : EMAIL.test(cleanEmail);

  async function request(payload: Payload) {
    setBusy(true);
    setError('');
    try {
      const r = await api<Sent>('/v1/me/contact/request', { body: payload });
      const display = payload.channel === 'email' ? payload.email : phone.ok && phone.e164 === payload.phone ? phone.pretty : pending?.payload.channel === 'sms' && pending.payload.phone === payload.phone ? pending.display : payload.phone;
      setPending({ payload, display, requestId: r.requestId, expiresAt: Date.now() + r.expiresIn * 1000, resendAt: Date.now() + r.resendAfter * 1000 });
      setCode('');
      setStep('code');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'step_up_required') {
        setWaiting(payload);
        setStep('identity');
      } else if (err instanceof ApiError && err.status === 429 && err.retryAfter && pending) {
        setPending({ ...pending, resendAt: Date.now() + err.retryAfter * 1000 });
        setError(errorText(err));
      } else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function submitEnter() {
    setTouched(true);
    if (!valid || busy) return;
    void request(isPhone && phone.ok ? { channel: 'sms', phone: phone.e164 } : { channel: 'email', email: cleanEmail });
  }

  async function sendStepUp() {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ requestId: string; sentTo?: string; channel?: string; resendAfter?: number }>('/v1/auth/step-up/request', { body: {} });
      setStepUp({ requestId: r.requestId, sentTo: r.sentTo ?? (r.channel === 'email' ? L('your email', 'barua pepe yako') : L('your phone', 'simu yako')), resendAt: Date.now() + (r.resendAfter ?? 60) * 1000 });
      setCode('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirmStepUp(value = code) {
    if (!stepUp || value.length !== 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/v1/auth/step-up/verify', { body: { requestId: stepUp.requestId, code: value } });
      setStepUp(null);
      setCode('');
      setBusy(false);
      if (waiting) await request(waiting);
    } catch (err) {
      setError(errorText(err));
      setCode('');
      setBusy(false);
    }
  }

  async function confirm(value = code) {
    if (!pending || value.length !== 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('/v1/me/contact/confirm', { body: { requestId: pending.requestId, code: value } });
      setPending(null);
      await onChanged();
      setStep('done');
    } catch (err) {
      setCode('');
      if (err instanceof ApiError && err.code === 'code_locked') setPending({ ...pending, failed: true });
      if (err instanceof ApiError && err.code === 'code_expired') setPending({ ...pending, expiresAt: Date.now() });
      if (err instanceof ApiError && err.code === 'contact_in_use') {
        setPending(null);
        setStep('enter');
      }
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancelChange() {
    if (pending) await api('/v1/me/contact/cancel', { body: { requestId: pending.requestId } }).catch(() => undefined);
    setPending(null);
    onClose();
  }

  const title = isPhone ? L('Change phone number', 'Badilisha namba ya simu') : L('Change email address', 'Badilisha barua pepe');
  const devHint = __DEV__ ? <Note kind="info">{L('Development: codes are not really sent. Find the code in the API window or backend/dev-codes.log.', 'Majaribio: namba haitumwi kweli. Iangalie kwenye dirisha la API au backend/dev-codes.log.')}</Note> : null;

  let body: React.ReactNode = null;
  if (step === 'enter') {
    body = (
      <View style={{ gap: 16 }}>
        <SheetHeader icon={isPhone ? 'call' : 'mail'} title={title} onClose={onClose}
          sub={isPhone ? L('Enter your new number. We will send it a 6-digit code to make sure it is yours.', 'Weka namba mpya. Tutaitumia namba ya tarakimu 6 kuhakikisha ni yako.') : L('Enter your new email. We will send it a 6-digit code to make sure it is yours.', 'Weka barua pepe mpya. Tutaitumia namba ya tarakimu 6 kuhakikisha ni yako.')} />
        {isPhone ? (
          <PhoneField label={L('New phone number', 'Namba mpya ya simu')} country={country} onCountry={(c) => { setCountry(c); setLocal(''); setTouched(false); }} value={local} onChange={(v) => { setLocal(v); setError(''); }} error={phoneError} autoFocus />
        ) : (
          <Field label={L('New email address', 'Barua pepe mpya')} required icon="mail" value={email} onChangeText={(v) => { setEmail(v); setError(''); }} onBlur={() => email && setTouched(true)}
            keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" placeholder="name@example.com" error={emailError} returnKeyType="send" onSubmitEditing={submitEnter} autoFocus />
        )}
        <Note>{error}</Note>
        <Primary title={L('Send code', 'Tuma namba')} onPress={submitEnter} busy={busy} disabled={touched && !valid} />
      </View>
    );
  } else if (step === 'identity') {
    body = (
      <View style={{ gap: 16 }}>
        <SheetHeader icon="shield" title={L('Confirm it is you', 'Thibitisha ni wewe')} onBack={() => setStep('enter')} onClose={onClose}
          sub={stepUp ? <>{L('Enter the code we sent to', 'Weka namba tuliyotuma kwa')} <Text style={{ fontWeight: '700', color: p.text }}>{stepUp.sentTo}</Text>.</> : L('For your safety, changing a contact needs a code sent to your current verified phone or email.', 'Kwa usalama wako, kubadilisha mawasiliano kunahitaji namba itakayotumwa kwa simu au barua pepe yako iliyothibitishwa.')} />
        {stepUp ? (
          <>
            <CodeInput value={code} onChange={(v) => { setCode(v); setError(''); }} onDone={(d) => void confirmStepUp(d)} error={!!error} />
            <Note>{error}</Note>
            <Primary title={L('Confirm', 'Thibitisha')} onPress={() => void confirmStepUp()} busy={busy} disabled={code.length !== 6} />
            <View style={{ alignItems: 'center' }}>
              <TextLink title={now < stepUp.resendAt ? `${L('Resend code in', 'Tuma tena baada ya')} ${mmss(stepUp.resendAt - now)}` : L('Resend code', 'Tuma namba tena')} onPress={() => void sendStepUp()} disabled={now < stepUp.resendAt || busy} />
            </View>
          </>
        ) : (
          <>
            <Note>{error}</Note>
            <Primary title={L('Send me a code', 'Nitumie namba')} onPress={() => void sendStepUp()} busy={busy} />
          </>
        )}
        {devHint}
      </View>
    );
  } else if (step === 'code' && pending) {
    const expired = now >= pending.expiresAt;
    const canResend = now >= pending.resendAt && !busy;
    body = (
      <View style={{ gap: 16 }}>
        <SheetHeader icon={isPhone ? 'call' : 'mail'} title={isPhone ? L('Verify phone number', 'Thibitisha namba ya simu') : L('Verify email address', 'Thibitisha barua pepe')} onBack={() => setStep('enter')} onClose={onClose}
          sub={<>{L('Enter the 6-digit code sent to', 'Weka namba ya tarakimu 6 iliyotumwa kwa')} <Text style={{ fontWeight: '700', color: p.text }}>{pending.display}</Text>.</>} />
        {pending.failed ? (
          <Note>{L('Too many wrong codes. Ask for a new code to try again. Your current contact has not changed.', 'Umekosea mara nyingi. Omba namba mpya ujaribu tena. Mawasiliano yako ya sasa hayajabadilika.')}</Note>
        ) : expired ? (
          <Note>{L('This code has expired. Ask for a new one. Your current contact has not changed.', 'Namba hii imeisha muda. Omba mpya. Mawasiliano yako ya sasa hayajabadilika.')}</Note>
        ) : (
          <>
            <CodeInput value={code} onChange={(v) => { setCode(v); setError(''); }} onDone={(d) => void confirm(d)} error={!!error} />
            <View style={{ alignItems: 'center' }}>
              <Badge tone="neutral" icon="clock">{`${L('Code expires in', 'Inaisha baada ya')} ${mmss(pending.expiresAt - now)}`}</Badge>
            </View>
            <Note>{error}</Note>
          </>
        )}
        {pending.failed || expired ? (
          <Primary title={L('Send a new code', 'Tuma namba mpya')} onPress={() => void request(pending.payload)} busy={busy} disabled={!canResend} />
        ) : (
          <Primary title={L('Verify', 'Thibitisha')} onPress={() => void confirm()} busy={busy} disabled={code.length !== 6} />
        )}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <TextLink title={now < pending.resendAt ? `${L('Resend code in', 'Tuma tena baada ya')} ${mmss(pending.resendAt - now)}` : L('Resend code', 'Tuma namba tena')} onPress={() => void request(pending.payload)} disabled={!canResend} />
          <TextLink title={L('Cancel change', 'Ghairi')} onPress={() => void cancelChange()} />
        </View>
        {devHint}
      </View>
    );
  } else if (step === 'done') {
    body = (
      <View style={{ gap: 16 }}>
        <SheetHeader icon="check" title={isPhone ? L('Phone number updated', 'Namba ya simu imebadilishwa') : L('Email updated', 'Barua pepe imebadilishwa')} onClose={onClose}
          sub={L('It is verified and saved to your account. If your old one was verified, we told it about the change.', 'Imethibitishwa na kuhifadhiwa. Kama ya zamani ilikuwa imethibitishwa, tumeijulisha kuhusu mabadiliko haya.')} />
        <Primary title={L('Done', 'Sawa')} onPress={onClose} />
      </View>
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} label={L('Close', 'Funga')}>
      {body}
    </Sheet>
  );
}
