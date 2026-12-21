import React, { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BrandMark } from '@/components/brand-mark';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { setLang, useT, type Lang } from './i18n';
import { COUNTRIES } from './countries';

/** Colours of the coastal sign-in screens (same as the web app). White on teal is 5.4:1. */
const PALETTE = {
  light: { sky: '#EAF6FA', sea1: '#D8F0F4', sea2: '#B5E3EA', sea3: '#8FD3DE', card: '#FFFFFF', line: '#DBE7EA', text: '#0F2A33', text2: '#4E6369', teal: '#0E7490', tealInk: '#0B5A70', tealSoft: '#E3F5F7', onTeal: '#FFFFFF', danger: '#B42318', dangerBg: '#FDECEA', success: '#0F7A4A', successBg: '#E6F6EE', warn: '#8A4300', warnBg: '#FCEFDD' },
  dark: { sky: '#061A20', sea1: '#0B2D36', sea2: '#0E3A45', sea3: '#124A57', card: '#0C242C', line: '#1D4350', text: '#E3F1F4', text2: '#97B3BA', teal: '#4CC3D1', tealInk: '#7FD8E2', tealSoft: '#0F3540', onTeal: '#04232A', danger: '#FF8A80', dangerBg: '#3A1513', success: '#6FD3A0', successBg: '#0F2E22', warn: '#F6B26B', warnBg: '#3A2A15' },
};
export function usePalette() {
  return PALETTE[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

const ICONS = {
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 8c.6-3 3-4.8 6-4.8s5.4 1.8 6 4.8M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.6c1.6.6 2.6 2 3 4.4',
  mail: 'M3.5 6.5h17v11h-17zM4 7l8 6 8-6',
  phone: 'M7 3h10v18H7zM11 18h2',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeOff: 'M3 3l18 18M10.6 5.6c.5-.1.9-.1 1.4-.1 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.1 3.9M6.4 6.5C3.9 8.2 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.2-1',
  back: 'M15 5l-7 7 7 7',
  bell: 'M6 17h12l-1.5-2v-4a4.5 4.5 0 0 0-9 0v4zM10 20a2 2 0 0 0 4 0',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  chevron: 'M6 9l6 6 6-6',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-11v6m0-9h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  at: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm0 0v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  church: 'M12 2v4M10 4h4M5 21v-8l7-5 7 5v8M5 21h14M10 21v-4a2 2 0 0 1 4 0v4',
  close: 'M6 6l12 12M18 6L6 18',
  chevronRight: 'M9 6l6 6-6 6',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4',
  alert: 'M12 3 2.5 20h19L12 3Zm0 6v5m0 3h.01',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  call: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1',
};
export type IconName = keyof typeof ICONS;
export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d={ICONS[name]} />
    </Svg>
  );
}

export function Logo({ big }: { big?: boolean }) {
  const p = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessible accessibilityRole="header" accessibilityLabel="Fukweni">
      <BrandMark size={big ? 48 : 40} />
      <Text style={{ fontSize: big ? 30 : 24, fontWeight: '700', color: p.text, letterSpacing: -0.3 }}>Fukweni</Text>
    </View>
  );
}

function Sea({ flip }: { flip?: boolean }) {
  const p = usePalette();
  return (
    <Svg width="100%" height={120} viewBox="0 0 400 120" preserveAspectRatio="none" style={[styles.sea, flip ? { top: 0, transform: [{ scaleY: -1 }] } : { bottom: 0 }]} pointerEvents="none">
      <Path d="M0 60c60-30 120-30 200 0s140 30 200 0v60H0z" fill={p.sea3} />
      <Path d="M0 80c70-24 130-20 200 4s130 20 200-4v40H0z" fill={p.sea2} />
      <Path d="M0 100c60-14 140-14 200 2s140 12 200-2v20H0z" fill={p.sea1} />
    </Svg>
  );
}

export function LangSwitch() {
  const p = usePalette();
  const { lang } = useT();
  const next: Lang = lang === 'en' ? 'sw' : 'en';
  return (
    <Pressable
      onPress={() => setLang(next)}
      accessibilityRole="button"
      accessibilityLabel={next === 'sw' ? 'Badilisha lugha kuwa Kiswahili' : 'Change language to English'}
      hitSlop={6}
      style={[styles.lang, { backgroundColor: p.card }]}>
      <Text style={{ fontWeight: '600', color: p.text }}>{lang.toUpperCase()}</Text>
      <Icon name="chevron" size={16} color={p.text} />
    </Pressable>
  );
}

/** Frame for every sign-in screen: sky and waves on top, a white sheet with a wavy top edge, sea at the bottom. */
export function AuthShell({ children, onBack, art, compact }: { children: ReactNode; onBack?: () => void; art?: ReactNode; compact?: boolean }) {
  const p = usePalette();
  const { t } = useT();
  return (
    <View style={{ flex: 1, backgroundColor: p.sky }}>
      <Sea flip />
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <ScrollView contentContainerStyle={[styles.col, compact && { paddingTop: 4 }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <View style={styles.head}>
              {onBack ? (
                <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t.back} style={[styles.round, { backgroundColor: p.card }]}>
                  <Icon name="back" color={p.text} />
                </Pressable>
              ) : (
                <View style={{ width: 44 }} />
              )}
              <Logo />
              <LangSwitch />
            </View>
            <View style={[styles.sheetWrap, compact && { marginTop: 4 }]}>
              <Svg width="100%" height={34} viewBox="0 0 400 40" preserveAspectRatio="none" style={{ marginBottom: -1 }}>
                <Path d="M0 22C70 4 130 2 200 14s140 18 200 0v26H0z" fill={p.card} />
              </Svg>
              <View style={[styles.sheetBody, { backgroundColor: p.card }, compact && { paddingBottom: 24, gap: 10, paddingTop: 4 }]}>
                {art}
                {children}
              </View>
              <Sea />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export function Title({ children, sub }: { children: string; sub?: string }) {
  const p = usePalette();
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 34, fontWeight: '800', color: p.text, letterSpacing: -0.5 }}>{children}</Text>
      {sub ? <Text style={{ fontSize: 16, lineHeight: 23, color: p.text2 }}>{sub}</Text> : null}
    </View>
  );
}

export function Primary({ title, onPress, busy, disabled, arrow, outline }: { title: string; onPress: () => void; busy?: boolean; disabled?: boolean; arrow?: boolean; outline?: boolean }) {
  const p = usePalette();
  const off = disabled || busy;
  const fg = outline ? p.tealInk : p.onTeal;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cta,
        { backgroundColor: outline ? p.card : p.teal, borderColor: p.teal, opacity: off ? 0.5 : 1, transform: [{ scale: pressed && !off ? 0.97 : 1 }] },
      ]}>
      {busy ? <ActivityIndicator color={fg} /> : null}
      <Text style={{ color: fg, fontSize: 17, fontWeight: '700' }}>{title}</Text>
      {arrow && !busy ? <Icon name="arrow" color={fg} /> : null}
    </Pressable>
  );
}

type BoxProps = TextInputProps & { label: string; icon: IconName; hint?: string; error?: string; end?: ReactNode; optional?: string; outside?: boolean };

export function Box({ label, icon, hint, error, end, optional, outside, style, ...input }: BoxProps) {
  const p = usePalette();
  const [focus, setFocus] = useState(false);
  const labelText = (
    <Text style={outside ? { fontSize: 15, fontWeight: '600', color: p.text, paddingHorizontal: 2, paddingBottom: 2 } : { fontSize: 13, fontWeight: '700', color: p.text }}>
      {label}
      {optional ? <Text style={{ fontWeight: '400', color: p.text2 }}> {optional}</Text> : null}
    </Text>
  );
  return (
    <View style={{ gap: 4 }}>
      {outside ? labelText : null}
      <View style={[styles.box, outside && { minHeight: 50 }, { backgroundColor: p.card, borderColor: error ? p.danger : focus ? p.teal : p.line }]}>
        <Icon name={icon} color={p.text2} />
        <View style={{ flex: 1, minWidth: 0 }}>
          {outside ? null : labelText}
          <TextInput
            accessibilityLabel={label}
            placeholderTextColor={p.text2}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            style={[{ fontSize: 16, color: p.text, paddingVertical: 2, minHeight: 26 }, style]}
            {...input}
          />
        </View>
        {end}
      </View>
      {error ? <Text style={[styles.helper, { color: p.danger }]}>{error}</Text> : hint && focus ? <Text style={[styles.helper, { color: p.text2 }]}>{hint}</Text> : null}
    </View>
  );
}

export function PasswordBox(props: Omit<BoxProps, 'icon' | 'end' | 'secureTextEntry'>) {
  const p = usePalette();
  const { t } = useT();
  const [show, setShow] = useState(false);
  return (
    <Box
      {...props}
      icon="lock"
      secureTextEntry={!show}
      autoCapitalize="none"
      autoCorrect={false}
      end={
        <Pressable onPress={() => setShow((s) => !s)} accessibilityRole="button" accessibilityLabel={show ? t.hide : t.show} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={show ? 'eyeOff' : 'eye'} color={p.text2} />
        </Pressable>
      }
    />
  );
}

export function PhoneBox({ label, optional, dial, onDial, value, onChange, error, hint, outside }: { label: string; optional?: string; outside?: boolean; dial: string; onDial: (d: string) => void; value: string; onChange: (v: string) => void; error?: string; hint?: string }) {
  const p = usePalette();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const country = COUNTRIES.find((c) => c.dial === dial) ?? COUNTRIES[0]!;
  const picker = (
    <Pressable
      onPress={() => setOpen(true)}
      accessibilityRole="button"
      accessibilityLabel={`${t.country}: ${country.name} ${country.dial}`}
      style={outside ? [styles.ccSplit, { borderRightColor: p.line }] : [styles.cc, { backgroundColor: p.tealSoft }]}>
      <Text style={{ fontSize: 16 }}>{country.flag}</Text>
      <Text style={{ fontWeight: '700', fontSize: outside ? 16 : 14, color: p.text }}>{country.dial}</Text>
      <Icon name="chevron" size={14} color={p.text} />
    </Pressable>
  );
  return (
    <>
      {outside ? (
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: p.text, paddingHorizontal: 2, paddingBottom: 2 }}>{label}</Text>
          <View style={[styles.box, { minHeight: 52, paddingLeft: 0, paddingVertical: 0, gap: 0, backgroundColor: p.card, borderColor: error ? p.danger : p.line }]}>
            {picker}
            <TextInput
              accessibilityLabel={label}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              placeholder={country.example}
              placeholderTextColor={p.text2}
              value={value}
              onChangeText={onChange}
              style={{ flex: 1, minWidth: 0, fontSize: 16, color: p.text, paddingHorizontal: 14, minHeight: 50 }}
            />
          </View>
          {error ? <Text style={[styles.helper, { color: p.danger }]}>{error}</Text> : null}
        </View>
      ) : (
        <Box
          label={label}
          optional={optional}
          icon="phone"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          placeholder={country.example}
          value={value}
          onChangeText={onChange}
          error={error}
          hint={hint}
          end={picker}
        />
      )}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.scrim} onPress={() => setOpen(false)} accessibilityLabel={t.back}>
          <View style={[styles.sheet, { backgroundColor: p.card }]} onStartShouldSetResponder={() => true}>
            <TextInput
              accessibilityLabel={t.searchCountry}
              placeholder={t.searchCountry}
              placeholderTextColor={p.text2}
              value={query}
              onChangeText={setQuery}
              autoCapitalize="none"
              autoCorrect={false}
              style={{ fontSize: 16, color: p.text, borderWidth: 1.5, borderColor: p.line, borderRadius: 12, paddingHorizontal: 12, minHeight: 46, marginBottom: 6 }}
            />
            {COUNTRIES.filter((c) => {
              const q = query.trim().toLowerCase().replace(/^\+/, '');
              return !q || c.name.toLowerCase().includes(q) || c.dial.replace('+', '').startsWith(q) || c.code.toLowerCase() === q;
            }).map((c) => (
              <Pressable key={c.code} onPress={() => { onDial(c.dial); setQuery(''); setOpen(false); }} accessibilityRole="button" style={styles.sheetRow}>
                <Text style={{ fontSize: 20 }}>{c.flag}</Text>
                <Text style={{ flex: 1, fontSize: 16, color: p.text }}>{c.name}</Text>
                <Text style={{ fontSize: 16, color: p.text2 }}>{c.dial}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

/** Date of birth as three number boxes (DD MM YYYY), so no extra native date picker is needed. */
export function DateBox({ label, value, onChange, error }: { label: string; value: { d: string; m: string; y: string }; onChange: (v: { d: string; m: string; y: string }) => void; error?: string }) {
  const p = usePalette();
  const part = (key: 'd' | 'm' | 'y', ph: string, len: number, a11y: string) => (
    <TextInput
      accessibilityLabel={`${label}: ${a11y}`}
      keyboardType="number-pad"
      maxLength={len}
      placeholder={ph}
      placeholderTextColor={p.text2}
      value={value[key]}
      onChangeText={(v) => onChange({ ...value, [key]: v.replace(/\D/g, '') })}
      style={{ fontSize: 16, color: p.text, minHeight: 26, width: len === 4 ? 56 : 32, textAlign: 'center' }}
    />
  );
  return (
    <View style={{ gap: 4 }}>
      <View style={[styles.box, { backgroundColor: p.card, borderColor: error ? p.danger : p.line }]}>
        <Icon name="calendar" color={p.text2} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: p.text }}>{label}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {part('d', 'DD', 2, 'day')}
            <Text style={{ color: p.text2 }}>/</Text>
            {part('m', 'MM', 2, 'month')}
            <Text style={{ color: p.text2 }}>/</Text>
            {part('y', 'YYYY', 4, 'year')}
          </View>
        </View>
      </View>
      {error ? <Text style={[styles.helper, { color: p.danger }]}>{error}</Text> : null}
    </View>
  );
}

/** Compact box: the placeholder moves up and becomes the label once you tap or type. */
export function FloatBox({ label, icon, error, end, value, ...input }: Omit<BoxProps, 'hint' | 'optional' | 'outside'>) {
  const p = usePalette();
  const [focus, setFocus] = useState(false);
  const up = focus || !!value;
  return (
    <View style={{ gap: 3 }}>
      <View style={[styles.box, { minHeight: 52, paddingVertical: 0, backgroundColor: p.card, borderColor: error ? p.danger : focus ? p.teal : p.line }]}>
        <Icon name={icon} color={p.text2} />
        <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', minHeight: 50 }}>
          <Text pointerEvents="none" numberOfLines={1} style={{ position: 'absolute', left: 0, right: 0, top: up ? 4 : 14, fontSize: up ? 11 : 16, fontWeight: up ? '700' : '400', color: up ? p.tealInk : p.text2 }}>{label}</Text>
          <TextInput
            accessibilityLabel={label}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            value={value}
            style={{ fontSize: 16, color: p.text, paddingTop: up ? 16 : 0, paddingBottom: 0, minHeight: 50 }}
            {...input}
          />
        </View>
        {end}
      </View>
      {error ? <Text style={[styles.helper, { color: p.danger }]}>{error}</Text> : null}
    </View>
  );
}

export function FloatPassword(props: Omit<BoxProps, 'icon' | 'end' | 'secureTextEntry' | 'hint' | 'optional' | 'outside'>) {
  const p = usePalette();
  const { t } = useT();
  const [show, setShow] = useState(false);
  return (
    <FloatBox
      {...props}
      icon="lock"
      secureTextEntry={!show}
      autoCapitalize="none"
      autoCorrect={false}
      end={
        <Pressable onPress={() => setShow((s) => !s)} accessibilityRole="button" accessibilityLabel={show ? t.hide : t.show} hitSlop={8} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={show ? 'eyeOff' : 'eye'} color={p.text2} />
        </Pressable>
      }
    />
  );
}

/** Phone with a country picker on the left; "Phone number" floats up when you type. */
export function FloatPhone({ label, dial, onDial, value, onChange, error }: { label: string; dial: string; onDial: (d: string) => void; value: string; onChange: (v: string) => void; error?: string }) {
  const p = usePalette();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState(false);
  const country = COUNTRIES.find((c) => c.dial === dial) ?? COUNTRIES[0]!;
  const up = focus || !!value;
  return (
    <View style={{ gap: 3 }}>
      <View style={[styles.box, { minHeight: 52, paddingLeft: 0, paddingVertical: 0, gap: 0, backgroundColor: p.card, borderColor: error ? p.danger : focus ? p.teal : p.line }]}>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${t.country}: ${country.name} ${country.dial}`} style={[styles.ccSplit, { borderRightColor: p.line }]}>
          <Text style={{ fontSize: 16 }}>{country.flag}</Text>
          <Text style={{ fontWeight: '700', fontSize: 16, color: p.text }}>{country.dial}</Text>
          <Icon name="chevron" size={14} color={p.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0, minHeight: 50, justifyContent: 'center', paddingHorizontal: 14 }}>
          <Text pointerEvents="none" numberOfLines={1} style={{ position: 'absolute', left: 14, top: up ? 4 : 14, fontSize: up ? 11 : 16, fontWeight: up ? '700' : '400', color: up ? p.tealInk : p.text2 }}>{label}</Text>
          <TextInput
            accessibilityLabel={label}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            value={value}
            onChangeText={onChange}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            placeholder={focus ? country.example : undefined}
            placeholderTextColor={p.text2}
            style={{ fontSize: 16, color: p.text, paddingTop: up ? 16 : 0, paddingBottom: 0, minHeight: 50 }}
          />
        </View>
      </View>
      {error ? <Text style={[styles.helper, { color: p.danger }]}>{error}</Text> : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.scrim} onPress={() => setOpen(false)} accessibilityLabel={t.back}>
          <View style={[styles.sheet, { backgroundColor: p.card }]} onStartShouldSetResponder={() => true}>
            <TextInput accessibilityLabel={t.searchCountry} placeholder={t.searchCountry} placeholderTextColor={p.text2} value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} style={{ fontSize: 16, color: p.text, borderWidth: 1.5, borderColor: p.line, borderRadius: 12, paddingHorizontal: 12, minHeight: 46, marginBottom: 6 }} />
            {COUNTRIES.filter((c) => {
              const q = query.trim().toLowerCase().replace(/^\+/, '');
              return !q || c.name.toLowerCase().includes(q) || c.dial.replace('+', '').startsWith(q) || c.code.toLowerCase() === q;
            }).map((c) => (
              <Pressable key={c.code} onPress={() => { onDial(c.dial); setQuery(''); setOpen(false); }} accessibilityRole="button" style={styles.sheetRow}>
                <Text style={{ fontSize: 20 }}>{c.flag}</Text>
                <Text style={{ flex: 1, fontSize: 16, color: p.text }}>{c.name}</Text>
                <Text style={{ fontSize: 16, color: p.text2 }}>{c.dial}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/** Date of birth: shows "Date of birth" like a placeholder; when you tap it, it becomes the label above DD / MM / YYYY. */
export function FloatDate({ label, value, onChange, error }: { label: string; value: { d: string; m: string; y: string }; onChange: (v: { d: string; m: string; y: string }) => void; error?: string }) {
  const p = usePalette();
  const [focus, setFocus] = useState(0);
  const dayRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const monthRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const yearRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const up = focus > 0 || !!(value.d || value.m || value.y);
  const part = (key: 'd' | 'm' | 'y', ph: string, len: number, a11y: string, ref: React.RefObject<React.ComponentRef<typeof TextInput> | null>, nextRef?: React.RefObject<React.ComponentRef<typeof TextInput> | null>) => (
    <TextInput
      ref={ref}
      accessibilityLabel={`${label}: ${a11y}`}
      keyboardType="number-pad"
      maxLength={len}
      placeholder={ph}
      placeholderTextColor={p.text2}
      value={value[key]}
      onFocus={() => setFocus((n) => n + 1)}
      onBlur={() => setFocus((n) => Math.max(0, n - 1))}
      onChangeText={(v) => {
        const d = v.replace(/\D/g, '');
        onChange({ ...value, [key]: d });
        if (d.length === len && nextRef) nextRef.current?.focus();
      }}
      style={{ fontSize: 16, color: p.text, minHeight: 26, paddingVertical: 0, width: len === 4 ? 56 : 32, textAlign: 'center', opacity: up ? 1 : 0 }}
    />
  );
  return (
    <View style={{ gap: 3 }}>
      <Pressable onPress={() => dayRef.current?.focus()} style={[styles.box, { minHeight: 52, paddingVertical: 0, backgroundColor: p.card, borderColor: error ? p.danger : focus > 0 ? p.teal : p.line }]}>
        <Icon name="calendar" color={p.text2} />
        <View style={{ flex: 1, minHeight: 50, justifyContent: 'center' }}>
          <Text pointerEvents="none" style={{ position: 'absolute', left: 0, top: up ? 4 : 14, fontSize: up ? 11 : 16, fontWeight: up ? '700' : '400', color: up ? p.tealInk : p.text2 }}>{label}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: up ? 14 : 0, marginLeft: -6 }}>
            {part('d', 'DD', 2, 'day', dayRef, monthRef)}
            <Text style={{ color: p.text2, opacity: up ? 1 : 0 }}>/</Text>
            {part('m', 'MM', 2, 'month', monthRef, yearRef)}
            <Text style={{ color: p.text2, opacity: up ? 1 : 0 }}>/</Text>
            {part('y', 'YYYY', 4, 'year', yearRef)}
          </View>
        </View>
      </Pressable>
      {error ? <Text style={[styles.helper, { color: p.danger }]}>{error}</Text> : null}
    </View>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  const p = usePalette();
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => onChange(!checked)} hitSlop={10} style={[styles.checkbox, { borderColor: checked ? p.teal : p.text2, backgroundColor: checked ? p.teal : 'transparent' }]}>
        {checked ? <Icon name="check" size={16} color={p.onTeal} /> : null}
      </Pressable>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

export function Note({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children?: ReactNode }) {
  const p = usePalette();
  if (!children) return null;
  const [bg, fg] = kind === 'error' ? [p.dangerBg, p.danger] : kind === 'success' ? [p.successBg, p.success] : [p.tealSoft, p.text];
  return (
    <View accessibilityRole={kind === 'error' ? 'alert' : undefined} style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 14, backgroundColor: bg }}>
      {kind === 'info' ? <Icon name="info" color={p.tealInk} /> : null}
      <Text style={{ flex: 1, color: fg, fontSize: 14, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}

export function TextLink({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="link" hitSlop={10} style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ color: disabled ? p.text2 : p.tealInk, fontWeight: '700', textDecorationLine: disabled ? 'none' : 'underline' }}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sea: { position: 'absolute', left: 0, right: 0 },
  col: { flexGrow: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingTop: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  sheetWrap: { flex: 1, marginTop: 24 },
  sheetBody: { flex: 1, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 150, gap: 16 },
  ccSplit: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 12, alignSelf: 'stretch', borderRightWidth: 1 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', shadowColor: '#0F505F', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  lang: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, minWidth: 44, paddingHorizontal: 10, borderRadius: 10, justifyContent: 'center' },
  cta: { minHeight: 54, borderRadius: 14, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, borderWidth: 1, borderRadius: 12, paddingLeft: 14, paddingRight: 8, paddingVertical: 6 },
  helper: { fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  cc: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, minHeight: 36, borderRadius: 8 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingBottom: 40 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
});

/** Six boxes for a 6-digit code. One hidden input takes the typing, the paste and the SMS or email autofill. */
export function CodeInput({ value, onChange, onDone, error }: { value: string; onChange: (v: string) => void; onDone?: (v: string) => void; error?: boolean }) {
  const p = usePalette();
  const { t } = useT();
  const ref = useRef<React.ComponentRef<typeof TextInput>>(null);
  return (
    <Pressable onPress={() => ref.current?.focus()} accessibilityRole="none" style={{ marginVertical: 4 }}>
      <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={{ width: 46, height: 56, borderRadius: 14, borderWidth: 1.5, borderColor: error ? p.danger : i === value.length ? p.teal : p.line, backgroundColor: p.card, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 24, fontWeight: '700', color: p.text }}>{value[i] ?? ''}</Text>
          </View>
        ))}
      </View>
      <TextInput
        ref={ref}
        accessibilityLabel={t.code}
        value={value}
        onChangeText={(v) => {
          const d = v.replace(/\D/g, '').slice(0, 6);
          onChange(d);
          if (d.length === 6) onDone?.(d);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={6}
        style={{ position: 'absolute', opacity: 0.02, width: '100%', height: '100%' }}
      />
    </Pressable>
  );
}

/** Password rules as a checklist. Each line turns green as it is met. */
export function PasswordChecklist({ password, personal }: { password: string; personal: string[] }) {
  const p = usePalette();
  const { t } = useT();
  const lower = password.toLowerCase();
  const rules = [
    { ok: password.length >= 8, label: t.ruleLen },
    { ok: password.length > 0 && !personal.some((v) => v.length >= 4 && lower.includes(v.toLowerCase())), label: t.ruleNotPersonal },
  ];
  return (
    <View style={{ gap: 6, paddingHorizontal: 2 }} accessibilityLiveRegion="polite">
      {rules.map((r) => (
        <View key={r.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: r.ok ? p.teal : 'transparent', borderWidth: r.ok ? 0 : 1.5, borderColor: p.text2 }}>
            {r.ok ? <Icon name="check" size={12} color={p.onTeal} /> : null}
          </View>
          <Text style={{ fontSize: 14, color: r.ok ? p.text : p.text2 }}>{r.label}</Text>
        </View>
      ))}
    </View>
  );
}
