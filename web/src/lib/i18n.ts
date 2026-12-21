import { useEffect, useState } from 'react'

export type Lang = 'en' | 'sw'
const KEY = 'fukweni.lang'
const EVENT = 'fukweni:lang'

const en = {
  tagline: 'Grow in Faith Together',
  intro: 'A Christian community to read the Bible, ask questions, join churches and walk together in Christ.',
  verse: '“Be strong and courageous. Do not be afraid; for the Lord your God will be with you wherever you go.”',
  verseRef: 'Joshua 1:9',
  signIn: 'Sign in',
  createAccount: 'Create an account',
  back: 'Back',
  signInSub: 'Welcome back. Continue your journey in faith.',
  identifier: 'Email, username or phone number',
  identifierPh: 'you@example.com or +255...',
  password: 'Password',
  passwordPh: 'Enter your password',
  show: 'Show password',
  hide: 'Hide password',
  remember: 'Remember me',
  forgot: 'Forgot password?',
  noAccount: 'Don’t have an account?',
  createOne: 'Create one',
  createTitle: 'Create your account',
  createSub: 'Join Fukweni and be part of a global Christian community.',
  fullName: 'Full name',
  fullNamePh: 'e.g. Neema Joseph',
  username: 'Username',
  usernamePh: 'Choose a unique username',
  usernameFree: 'is free',
  usernameTaken: 'This username is taken',
  usernameRule: 'Use 3 to 30 small letters, numbers, dots or underscores',
  email: 'Email address',
  phone: 'Phone number',
  optional: '(optional)',
  contactRule: 'Add an email or a phone number. We send a code once to check it.',
  newPasswordPh: 'Create a strong password',
  passwordRule: 'At least 10 characters. A short sentence is easy to remember.',
  confirm: 'Confirm password',
  confirmPh: 'Enter password again',
  mismatch: 'The passwords do not match',
  dob: 'Date of birth',
  agree1: 'I agree to the',
  terms: 'Terms',
  and: 'and',
  privacy: 'Privacy Policy',
  continue: 'Continue',
  haveAccount: 'Have an account?',
  ageTitle: 'Your age',
  ageSub: 'This helps us keep the platform safe for everyone.',
  ageFromDob: 'Worked out from your date of birth. To change it, go back.',
  ageMismatch: 'This does not match the date of birth you gave.',
  changeDob: 'Change date of birth',
  codeNeeded: 'Enter the 6-digit code.',
  fillBoth: 'Enter your email, username or phone number, and your password.',
  phoneNeeded: 'Enter your parent or guardian\'s phone number.',
  adult: 'I am 18 or above',
  adultSub: 'I can manage my own account.',
  teen: 'I am 13 – 17',
  teenSub: 'My parent or guardian will approve my account.',
  child: 'I am under 13',
  childSub: 'You must be at least 13 years old to create an account.',
  childStop: 'Sorry, Fukweni is for people aged 13 and over.',
  verifyTitle: 'Check your phone',
  verifyTitleEmail: 'Check your email',
  verifySub: 'We sent a 6-digit code to',
  code: 'Code',
  verify: 'Verify',
  resend: 'Send a new code',
  resendIn: 'New code in',
  signOut: 'Sign out',
  parentTitle: 'Ask a parent or guardian',
  parentSub: 'Because you are under 18, we’ll send a secure approval link to your parent or guardian.',
  parentContact: 'Parent or guardian’s contact',
  sendApproval: 'Send approval request',
  sendAgain: 'Send again',
  parentInfo: 'They will receive an SMS with a secure link to review and approve your account.',
  sent: 'Request sent. Waiting for their approval.',
  approvedCheck: 'I have been approved',
  notYet: 'Not approved yet. We will open your account as soon as they approve.',
  forgotTitle: 'Forgot password',
  forgotSub: 'Enter your username, email or phone. If an account matches, we send a reset link to its verified phone or email.',
  sendLink: 'Send reset link',
  resetTitle: 'Choose a new password',
  newPassword: 'New password',
  savePassword: 'Save new password',
  backToSignIn: 'Back to sign in',
  country: 'Country',
}
const sw: typeof en = {
  tagline: 'Kukua Katika Imani Pamoja',
  intro: 'Jumuiya ya Kikristo ya kusoma Biblia, kuuliza maswali, kujiunga na makanisa na kutembea pamoja katika Kristo.',
  verse: '“Uwe hodari na moyo wa ushujaa; usiogope, wala usifadhaike; kwa kuwa Bwana, Mungu wako, yu pamoja nawe kila uendako.”',
  verseRef: 'Yoshua 1:9',
  signIn: 'Ingia',
  createAccount: 'Fungua akaunti',
  back: 'Rudi',
  signInSub: 'Karibu tena. Endelea na safari yako ya imani.',
  identifier: 'Barua pepe, jina la mtumiaji au namba ya simu',
  identifierPh: 'wewe@mfano.com au +255...',
  password: 'Nenosiri',
  passwordPh: 'Weka nenosiri lako',
  show: 'Onyesha nenosiri',
  hide: 'Ficha nenosiri',
  remember: 'Nikumbuke',
  forgot: 'Umesahau nenosiri?',
  noAccount: 'Huna akaunti?',
  createOne: 'Fungua moja',
  createTitle: 'Fungua akaunti yako',
  createSub: 'Jiunge na Fukweni uwe sehemu ya jumuiya ya Kikristo duniani.',
  fullName: 'Jina kamili',
  fullNamePh: 'mf. Neema Joseph',
  username: 'Jina la mtumiaji',
  usernamePh: 'Chagua jina la kipekee',
  usernameFree: 'linapatikana',
  usernameTaken: 'Jina hili limeshachukuliwa',
  usernameRule: 'Tumia herufi ndogo 3 hadi 30, namba, nukta au _',
  email: 'Barua pepe',
  phone: 'Namba ya simu',
  optional: '(si lazima)',
  contactRule: 'Weka barua pepe au namba ya simu. Tutatuma namba ya uthibitisho mara moja.',
  newPasswordPh: 'Tengeneza nenosiri imara',
  passwordRule: 'Angalau herufi 10. Sentensi fupi ni rahisi kukumbuka.',
  confirm: 'Thibitisha nenosiri',
  confirmPh: 'Weka nenosiri tena',
  mismatch: 'Manenosiri hayalingani',
  dob: 'Tarehe ya kuzaliwa',
  agree1: 'Ninakubali',
  terms: 'Masharti',
  and: 'na',
  privacy: 'Sera ya Faragha',
  continue: 'Endelea',
  haveAccount: 'Una akaunti?',
  ageTitle: 'Umri wako',
  ageSub: 'Hii inatusaidia kuweka jukwaa salama kwa kila mtu.',
  ageFromDob: 'Umehesabiwa kutoka tarehe yako ya kuzaliwa. Kubadilisha, rudi nyuma.',
  ageMismatch: 'Hii hailingani na tarehe ya kuzaliwa uliyoandika.',
  changeDob: 'Badilisha tarehe ya kuzaliwa',
  codeNeeded: 'Andika namba ya tarakimu 6.',
  fillBoth: 'Andika barua pepe, jina la mtumiaji au namba ya simu, na nenosiri lako.',
  phoneNeeded: 'Andika namba ya simu ya mzazi au mlezi wako.',
  adult: 'Nina miaka 18 au zaidi',
  adultSub: 'Ninaweza kusimamia akaunti yangu.',
  teen: 'Nina miaka 13 – 17',
  teenSub: 'Mzazi au mlezi wangu ataidhinisha akaunti yangu.',
  child: 'Nina chini ya miaka 13',
  childSub: 'Lazima uwe na angalau miaka 13 kufungua akaunti.',
  childStop: 'Samahani, Fukweni ni kwa watu wenye miaka 13 na zaidi.',
  verifyTitle: 'Angalia simu yako',
  verifyTitleEmail: 'Angalia barua pepe yako',
  verifySub: 'Tumetuma namba ya tarakimu 6 kwa',
  code: 'Namba',
  verify: 'Thibitisha',
  resend: 'Tuma namba mpya',
  resendIn: 'Namba mpya baada ya',
  signOut: 'Toka',
  parentTitle: 'Muombe mzazi au mlezi',
  parentSub: 'Kwa sababu una chini ya miaka 18, tutatuma kiungo salama cha idhini kwa mzazi au mlezi wako.',
  parentContact: 'Namba ya mzazi au mlezi',
  sendApproval: 'Tuma ombi la idhini',
  sendAgain: 'Tuma tena',
  parentInfo: 'Atapokea SMS yenye kiungo salama cha kuangalia na kuidhinisha akaunti yako.',
  sent: 'Ombi limetumwa. Tunasubiri idhini yake.',
  approvedCheck: 'Nimeshaidhinishwa',
  notYet: 'Bado hajaidhinisha. Tutafungua akaunti yako mara atakapoidhinisha.',
  forgotTitle: 'Umesahau nenosiri',
  forgotSub: 'Weka jina la mtumiaji, barua pepe au simu. Kama akaunti ipo, tutatuma kiungo cha kubadilisha nenosiri.',
  sendLink: 'Tuma kiungo',
  resetTitle: 'Chagua nenosiri jipya',
  newPassword: 'Nenosiri jipya',
  savePassword: 'Hifadhi nenosiri jipya',
  backToSignIn: 'Rudi kuingia',
  country: 'Nchi',
}

export type Strings = typeof en
const STRINGS: Record<Lang, Strings> = { en, sw }

function read(): Lang {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'en' || v === 'sw') return v
  } catch {
    /* storage blocked */
  }
  return navigator.language?.toLowerCase().startsWith('sw') ? 'sw' : 'en'
}

export function setLang(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    /* storage blocked */
  }
  document.documentElement.lang = lang
  window.dispatchEvent(new Event(EVENT))
}

export function useT(): { t: Strings; lang: Lang } {
  const [lang, set] = useState<Lang>(read)
  useEffect(() => {
    const update = () => set(read())
    window.addEventListener(EVENT, update)
    document.documentElement.lang = read()
    return () => window.removeEventListener(EVENT, update)
  }, [])
  return { t: STRINGS[lang], lang }
}
