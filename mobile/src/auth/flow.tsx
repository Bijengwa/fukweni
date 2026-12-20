import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { api, ApiError, errorText } from './api';
import { useAuth } from './context';
import { COUNTRIES, toE164 } from './countries';
import { useT } from './i18n';
import { AuthShell, Box, Check, DateBox, Note, PasswordBox, FloatBox, FloatDate, FloatPassword, FloatPhone, PhoneBox, Primary, TextLink, Title, usePalette } from './kit';
import { PRIVACY_URL, TERMS_URL, ageFrom } from './policy';
import { useFinishAuth } from './nav';
import { savePendingVerify, type PendingVerify } from './verify';
import { saveResetRequest, type ResetRequest } from './reset';

type Tokens = { accessToken: string; accessTokenExpiresIn: number; sessionToken: string };

/** Signed-out screens. Each is its own route, opened from the Profile tab, full screen, without the tab bar. */
export function useBack(fallback: '/profile' | '/sign-in') {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(fallback));
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignInScreen() {
  const { t } = useT();
  const p = usePalette();
  const router = useRouter();
  const back = useBack('/profile');
  const finish = useFinishAuth();
  const { completeSignIn } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (identifier.trim().length < 3 || !password) {
      setError(t.fillBoth);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await api<Tokens>('/v1/auth/password/sign-in', { body: { identifier: identifier.trim(), password, remember }, auth: false });
      finish(await completeSignIn(r, remember));
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'confirmation_required' ? 'This account needs a check first. Contact support at fukweni.com/help.' : errorText(err));
      setBusy(false);
    }
  }

  return (
    <AuthShell onBack={back}>
      <Title sub={t.signInSub2}>{t.welcomeBack}</Title>
      <Box outside label={t.emailOrPhone} icon="mail" placeholder={t.emailOrPhonePh} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" value={identifier} onChangeText={setIdentifier} />
      <PasswordBox outside label={t.password} placeholder={t.passwordPh} autoComplete="current-password" textContentType="password" value={password} onChangeText={setPassword} onSubmitEditing={submit} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Check checked={remember} onChange={setRemember}>
          <Text style={{ color: p.text, fontSize: 14 }}>{t.remember}</Text>
        </Check>
        <TextLink title={t.forgot} onPress={() => router.push('/forgot')} />
      </View>
      <Note>{error}</Note>
      <Primary title={t.signIn} onPress={submit} busy={busy} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
        <Text style={{ color: p.text2 }}>{t.noAccount}</Text>
        <TextLink title={t.createOne} onPress={() => router.replace('/sign-up')} />
      </View>
    </AuthShell>
  );
}

type Errors = Partial<Record<'email' | 'phone' | 'password' | 'confirm' | 'birthDate' | 'terms', string>>;

export function SignUpScreen() {
  const { t } = useT();
  const p = usePalette();
  const router = useRouter();
  const back = useBack('/profile');
  const finish = useFinishAuth();
  const { completeSignIn } = useAuth();
  const [email, setEmail] = useState('');
  const [dial, setDial] = useState(COUNTRIES[0]!.dial);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [dob, setDob] = useState({ d: '', m: '', y: '' });
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [policyVersion, setPolicyVersion] = useState('');

  useEffect(() => {
    api<{ policyVersion: string }>('/v1/auth/policy', { auth: false }).then((r) => setPolicyVersion(r.policyVersion)).catch(() => undefined);
  }, []);

  const birthDate = dob.y.length === 4 && dob.m && dob.d ? `${dob.y}-${dob.m.padStart(2, '0')}-${dob.d.padStart(2, '0')}` : '';
  const validDate = !!birthDate && !Number.isNaN(Date.parse(birthDate + 'T00:00:00Z')) && new Date(birthDate + 'T00:00:00Z').getUTCDate() === Number(dob.d) && Date.parse(birthDate) < Date.now();
  const age = validDate ? ageFrom(birthDate) : null;

  async function submit() {
    const e: Errors = {};
    if (!EMAIL_RE.test(email.trim())) e.email = t.email;
    if (!toE164(dial, phone)) e.phone = t.phone;
    if (password.length < 8) e.password = t.ruleLen;
    else if (confirm !== password) e.confirm = t.passwordsDiffer;
    if (!validDate || (age !== null && age > 120)) e.birthDate = t.dob;
    else if (age !== null && age < 13) e.birthDate = t.childStop;
    if (!terms) e.terms = `${t.agree1} ${t.terms} ${t.and} ${t.privacy}`;
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setError('');
    try {
      // If the Terms version did not load when the screen opened, get it now (a network error shows below).
      const pv = policyVersion || (await api<{ policyVersion: string }>('/v1/auth/policy', { auth: false })).policyVersion;
      const r = await api<Tokens & { verify: PendingVerify | null }>('/v1/auth/signup', {
        auth: false,
        body: { email: email.trim().toLowerCase(), phone: toE164(dial, phone), password, birthDate, acceptTerms: true, policyVersion: pv },
      });
      if (r.verify) savePendingVerify(r.verify);
      finish(await completeSignIn(r));
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && ['contact_taken', 'weak_password', 'invalid_phone', 'too_young'].includes(err.code)) {
        const field = err.code === 'weak_password' ? 'password' : err.code === 'too_young' ? 'birthDate' : err.fields?.includes('email') ? 'email' : 'phone';
        setErrors({ [field]: err.message });
        return;
      }
      setError(errorText(err));
    }
  }

  return (
    <AuthShell onBack={back} compact>
      <Title>{t.createTitle}</Title>
      <FloatBox label={t.email} icon="mail" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" value={email} onChangeText={setEmail} error={errors.email} />
      <FloatPhone label={t.phone} dial={dial} onDial={setDial} value={phone} onChange={setPhone} error={errors.phone} />
      <FloatPassword label={t.password} autoComplete="new-password" textContentType="newPassword" value={password} onChangeText={setPassword} error={errors.password} />
      <FloatPassword label={t.confirmPassword} autoComplete="new-password" textContentType="newPassword" value={confirm} onChangeText={setConfirm} error={errors.confirm} />
      <FloatDate label={t.dob} value={dob} onChange={setDob} error={errors.birthDate} />
      <Check checked={terms} onChange={setTerms}>
        <Text style={{ color: p.text, fontSize: 13, lineHeight: 18 }}>
          {t.agree1}{' '}
          <Text style={{ color: p.tealInk, fontWeight: '700', textDecorationLine: 'underline' }} onPress={() => Linking.openURL(TERMS_URL)}>{t.terms}</Text> {t.and}{' '}
          <Text style={{ color: p.tealInk, fontWeight: '700', textDecorationLine: 'underline' }} onPress={() => Linking.openURL(PRIVACY_URL)}>{t.privacy}</Text>
        </Text>
      </Check>
      {errors.terms ? <Text style={{ color: p.danger, fontSize: 13 }}>{errors.terms}</Text> : null}
      <Note>{error}</Note>
      <Primary title={t.createAccount} onPress={submit} busy={busy} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
        <Text style={{ color: p.text2 }}>{t.haveAccount}</Text>
        <TextLink title={t.signIn} onPress={() => router.replace('/sign-in')} />
      </View>
    </AuthShell>
  );
}

export function ForgotScreen() {
  const { t } = useT();
  const router = useRouter();
  const back = useBack('/sign-in');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!EMAIL_RE.test(email.trim())) {
      setError(t.email);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await api<ResetRequest>('/v1/auth/password/forgot', { body: { email: email.trim().toLowerCase() }, auth: false });
      saveResetRequest(r, email.trim().toLowerCase());
      router.push('/reset-code');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell onBack={back} compact>
      <Title sub={t.rcForgotSub}>{t.forgotTitle}</Title>
      <FloatBox label={t.email} icon="mail" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" value={email} onChangeText={setEmail} onSubmitEditing={submit} />
      <Note>{error}</Note>
      <Primary title={t.sendCode} onPress={submit} busy={busy} />
      <View style={{ alignItems: 'center' }}>
        <TextLink title={t.backToSignIn} onPress={back} />
      </View>
    </AuthShell>
  );
}
