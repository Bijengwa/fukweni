import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatLocal, searchCountries, splitInternational, WORLD, type Country } from '@/auth/countries';
import { useT } from '@/auth/i18n';
import { Icon, usePalette, type IconName } from '@/auth/kit';

// The inputs and rows of the Edit Profile screen. One size and one look for every field:
// 48 high, 12 radius, 14 side padding, label above, helper or error below.

export const FIELD = { height: 48, radius: 12, pad: 14, gap: 6 } as const;
type Palette = ReturnType<typeof usePalette>;
export type Tone = 'success' | 'warn' | 'danger' | 'neutral';

function toneColors(p: Palette, tone: Tone) {
  if (tone === 'success') return { fg: p.success, bg: p.successBg };
  if (tone === 'warn') return { fg: p.warn, bg: p.warnBg };
  if (tone === 'danger') return { fg: p.danger, bg: p.dangerBg };
  return { fg: p.text2, bg: p.tealSoft };
}

/** A small status pill: Verified, Available, Pending... Always icon + word, never colour alone. */
export function Badge({ tone, icon, children }: { tone: Tone; icon?: IconName; children: string }) {
  const p = usePalette();
  const c = toneColors(p, tone);
  return (
    <Animated.View entering={FadeIn.duration(150)} style={[styles.badge, { backgroundColor: c.bg }]} accessible accessibilityLabel={children}>
      {icon ? <Icon name={icon} size={13} color={c.fg} /> : null}
      <Text style={{ fontSize: 12, fontWeight: '700', color: c.fg }}>{children}</Text>
    </Animated.View>
  );
}

export function SectionHeader({ icon, title }: { icon: IconName; title: string }) {
  const p = usePalette();
  return (
    <View style={styles.section}>
      <Icon name={icon} size={20} color={p.tealInk} />
      <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: '700', color: p.text, letterSpacing: -0.2 }}>{title}</Text>
    </View>
  );
}

export function Label({ children, required, right }: { children: string; required?: boolean; right?: ReactNode }) {
  const p = usePalette();
  return (
    <View style={styles.labelRow}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: p.text }}>
        {children}
        {required ? <Text style={{ color: p.danger }} accessibilityLabel="required"> *</Text> : null}
      </Text>
      {right}
    </View>
  );
}

/** Helper text under a field. An error replaces the helper; a counter sits on the right. */
export function Helper({ text, error, counter }: { text?: string; error?: string; counter?: string }) {
  const p = usePalette();
  if (!text && !error && !counter) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 2 }}>
      <Text accessibilityLiveRegion={error ? 'polite' : 'none'} style={{ flex: 1, fontSize: 13, lineHeight: 18, color: error ? p.danger : p.text2 }}>{error || text}</Text>
      {counter ? <Text style={{ fontSize: 13, lineHeight: 18, color: p.text2, fontVariant: ['tabular-nums'] }}>{counter}</Text> : null}
    </View>
  );
}

type FieldProps = TextInputProps & {
  label: string;
  required?: boolean;
  icon?: IconName;
  helper?: string;
  error?: string;
  /** Shows "52 / 300" under the field. */
  max?: number;
  status?: ReactNode;
  end?: ReactNode;
};

export function Field({ label, required, icon, helper, error, max, status, end, multiline, editable = true, value, style, onFocus, onBlur, ...input }: FieldProps) {
  const p = usePalette();
  const [focus, setFocus] = useState(false);
  const border = error ? p.danger : focus ? p.teal : p.line;
  return (
    <View style={{ gap: FIELD.gap }}>
      <Label required={required} right={status}>{label}</Label>
      <View
        style={[
          styles.box,
          multiline ? { minHeight: 96, alignItems: 'flex-start', paddingVertical: 12 } : { height: FIELD.height },
          { borderColor: border, backgroundColor: editable ? p.card : p.tealSoft },
        ]}>
        {icon ? (
          <View style={multiline ? { paddingTop: 1 } : null}>
            <Icon name={icon} size={20} color={focus ? p.tealInk : p.text2} />
          </View>
        ) : null}
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={error || helper}
          editable={editable}
          value={value}
          multiline={multiline}
          maxLength={max}
          placeholderTextColor={p.text2}
          onFocus={(e) => {
            setFocus(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            onBlur?.(e);
          }}
          style={[
            { flex: 1, minWidth: 0, fontSize: 16, color: editable ? p.text : p.text2, paddingVertical: 0 },
            multiline && { minHeight: 70, textAlignVertical: 'top', lineHeight: 22 },
            Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
            style,
          ]}
          {...input}
        />
        {end}
      </View>
      <Helper text={helper} error={error} counter={max !== undefined ? `${(value ?? '').length} / ${max}` : undefined} />
    </View>
  );
}

/**
 * Phone or email, shown like the other inputs but read-only: tapping opens the verified change flow.
 * The status badge sits by the label (like the username check), the action sits inside the box.
 */
export function ContactField({ label, status, start, value, placeholder, action, helper, onPress, a11y }: { label: string; status?: ReactNode; start?: ReactNode; value?: string | null; placeholder: string; action: string; helper?: string; onPress: () => void; a11y: string }) {
  const p = usePalette();
  return (
    <View style={{ gap: FIELD.gap }}>
      <Label right={status}>{label}</Label>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint={helper}
        style={({ pressed }) => [styles.box, { height: FIELD.height, borderColor: p.line, backgroundColor: pressed ? p.tealSoft : p.card, transform: [{ scale: pressed ? 0.985 : 1 }] }]}>
        {start}
        <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, minWidth: 0, fontSize: 16, color: value ? p.text : p.text2, fontVariant: ['tabular-nums'] }}>{value || placeholder}</Text>
        <Text style={{ fontSize: 15, fontWeight: '700', color: p.tealInk }}>{action}</Text>
      </Pressable>
      <Helper text={helper} />
    </View>
  );
}

/**
 * The Save pill in the top bar. It fills with teal when there is something to save (200ms ease-out),
 * presses down to 0.95, shows a spinner while saving and a short "Saved" tick after.
 */
export function SaveButton({ label, doneLabel, enabled, busy, done, onPress }: { label: string; doneLabel: string; enabled: boolean; busy: boolean; done: boolean; onPress: () => void }) {
  const p = usePalette();
  const on = useSharedValue(enabled ? 1 : 0);
  const scale = useSharedValue(1);
  useEffect(() => {
    on.set(withTiming(enabled || busy || done ? 1 : 0, { duration: 200, easing: Easing.out(Easing.cubic) }));
  }, [enabled, busy, done, on]);
  const pill = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(on.value, [0, 1], [p.tealSoft, done ? p.success : p.teal]),
    transform: [{ scale: scale.value }],
  }));
  const word = useAnimatedStyle(() => ({ color: interpolateColor(on.value, [0, 1], [p.text2, p.onTeal]) }));
  const state = busy ? 'busy' : done ? 'done' : 'idle';
  return (
    <Pressable
      onPress={onPress}
      disabled={!enabled || busy}
      onPressIn={() => scale.set(withTiming(0.95, { duration: 100, easing: Easing.out(Easing.cubic) }))}
      onPressOut={() => scale.set(withSpring(1, { damping: 18, stiffness: 320 }))}
      accessibilityRole="button"
      accessibilityLabel={done ? doneLabel : label}
      accessibilityState={{ disabled: !enabled || busy, busy }}
      hitSlop={8}>
      <Animated.View style={[styles.save, pill]}>
        <Animated.View key={state} entering={FadeIn.duration(150)} exiting={FadeOut.duration(100)} style={styles.saveInner}>
          {state === 'busy' ? <ActivityIndicator size="small" color={p.onTeal} />
            : state === 'done' ? (
              <>
                <Icon name="check" size={16} color={p.onTeal} />
                <Text style={{ fontSize: 15, fontWeight: '700', color: p.onTeal }}>{doneLabel}</Text>
              </>
            ) : <Animated.Text style={[{ fontSize: 15, fontWeight: '700' }, word]}>{label}</Animated.Text>}
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

/** A tappable card row: icon tile, title, subtitle, chevron. Used for church rows. */
export function NavCard({ icon, title, sub, onPress, right, disabled, label }: { icon: IconName; title: string; sub?: ReactNode; onPress?: () => void; right?: ReactNode; disabled?: boolean; label?: string }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.card, { backgroundColor: p.card, borderColor: p.line, opacity: disabled ? 0.6 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <View style={[styles.tile, { backgroundColor: p.tealSoft }]}>
        <Icon name={icon} size={20} color={p.tealInk} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '600', color: p.text }}>{title}</Text>
        {typeof sub === 'string' ? <Text numberOfLines={2} style={{ fontSize: 14, color: p.text2 }}>{sub}</Text> : sub}
      </View>
      {right}
      {onPress ? <Icon name="chevronRight" size={18} color={p.text2} /> : null}
    </Pressable>
  );
}

/** Small outlined button (Change photo, Remove). */
export function SmallButton({ title, icon, onPress, tone = 'default', disabled, busy }: { title: string; icon: IconName; onPress: () => void; tone?: 'default' | 'danger'; disabled?: boolean; busy?: boolean }) {
  const p = usePalette();
  const fg = tone === 'danger' ? p.danger : p.tealInk;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      style={({ pressed }) => [
        styles.small,
        { borderColor: tone === 'danger' ? p.danger : p.line, backgroundColor: tone === 'danger' ? p.dangerBg : p.card, opacity: disabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
      ]}>
      <Icon name={icon} size={18} color={fg} />
      <Text style={{ fontSize: 15, fontWeight: '600', color: fg }}>{title}</Text>
    </Pressable>
  );
}

/** Bottom sheet for short tasks (change phone, change email, pick a country). Dims the screen behind it. */
export function Sheet({ visible, onClose, children, label }: { visible: boolean; onClose: () => void; children: ReactNode; label: string }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={label} accessibilityRole="button" />
        <View style={[styles.sheet, { backgroundColor: p.card, paddingBottom: Math.max(insets.bottom, 16) + 8 }]} accessibilityViewIsModal>
          <View style={[styles.grabber, { backgroundColor: p.line }]} />
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SheetHeader({ icon, title, sub, onBack, onClose }: { icon: IconName; title: string; sub?: ReactNode; onBack?: () => void; onClose: () => void }) {
  const p = usePalette();
  const { t } = useT();
  const round = (name: IconName, label: string, fn?: () => void) =>
    fn ? (
      <Pressable onPress={fn} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={styles.headBtn}>
        <Icon name={name} size={20} color={p.text} />
      </Pressable>
    ) : (
      <View style={styles.headBtn} />
    );
  return (
    <View style={{ gap: 10, alignItems: 'center', marginBottom: 8 }}>
      <View style={{ flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'space-between' }}>
        {round('back', t.back, onBack)}
        {round('close', 'Close', onClose)}
      </View>
      <View style={[styles.headIcon, { backgroundColor: p.tealSoft }]}>
        <Icon name={icon} size={24} color={p.tealInk} />
      </View>
      <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '700', color: p.text, textAlign: 'center' }}>{title}</Text>
      {sub ? <Text style={{ fontSize: 14, lineHeight: 20, color: p.text2, textAlign: 'center', maxWidth: 320 }}>{sub}</Text> : null}
    </View>
  );
}

/** Searchable list of every country. Countries Fukweni cannot send SMS to yet are shown, but cannot be picked. */
export function CountrySheet({ visible, selected, onPick, onClose }: { visible: boolean; selected: string; onPick: (c: Country) => void; onClose: () => void }) {
  const p = usePalette();
  const { lang } = useT();
  const L = (en: string, sw: string) => (lang === 'sw' ? sw : en);
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const found = searchCountries(WORLD, query);
    return [...found.filter((c) => c.allowed), ...found.filter((c) => !c.allowed)];
  }, [query]);
  const close = () => {
    setQuery('');
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={close} label={L('Close', 'Funga')}>
      <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: '700', color: p.text, marginBottom: 12 }}>{L('Country or region', 'Nchi')}</Text>
      <View style={[styles.box, { height: FIELD.height, borderColor: p.line, backgroundColor: p.card, marginBottom: 8 }]}>
        <Icon name="search" size={20} color={p.text2} />
        <TextInput
          accessibilityLabel={L('Search country or code', 'Tafuta nchi au namba')}
          placeholder={L('Search country or code', 'Tafuta nchi au namba')}
          placeholderTextColor={p.text2}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={Platform.OS !== 'web'}
          style={[{ flex: 1, fontSize: 16, color: p.text, paddingVertical: 0 }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        />
      </View>
      <FlatList
        data={list}
        keyExtractor={(c) => c.code}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 420 }}
        initialNumToRender={20}
        ListEmptyComponent={<Text style={{ color: p.text2, paddingVertical: 16 }}>{L('No country matches your search.', 'Hakuna nchi inayolingana.')}</Text>}
        renderItem={({ item: c }) => {
          const on = c.code === selected;
          return (
            <Pressable
              disabled={!c.allowed}
              onPress={() => {
                onPick(c);
                close();
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: !c.allowed }}
              accessibilityLabel={`${c.name} ${c.dial}${c.allowed ? '' : L(', not available yet', ', bado haipatikani')}`}
              style={({ pressed }) => [styles.countryRow, { backgroundColor: on ? p.tealSoft : pressed ? p.tealSoft : 'transparent', opacity: c.allowed ? 1 : 0.45 }]}>
              <Text style={{ fontSize: 22 }}>{c.flag}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, color: p.text }}>{c.name}</Text>
                {!c.allowed ? <Text style={{ fontSize: 12, color: p.text2 }}>{L('Not available yet', 'Bado haipatikani')}</Text> : null}
              </View>
              <Text style={{ fontSize: 15, color: p.text2, fontVariant: ['tabular-nums'] }}>{c.dial}</Text>
              {on ? <Icon name="check" size={18} color={p.tealInk} /> : null}
            </Pressable>
          );
        }}
      />
    </Sheet>
  );
}

/** Country code on the left (its own button), the local number on the right, formatted as it is typed. */
export function PhoneField({ label, country, onCountry, value, onChange, error, helper, autoFocus }: { label: string; country: Country; onCountry: (c: Country) => void; value: string; onChange: (v: string) => void; error?: string; helper?: string; autoFocus?: boolean }) {
  const p = usePalette();
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(false);
  function change(text: string) {
    const pasted = splitInternational(text);
    if (pasted) {
      onCountry(pasted.country);
      onChange(formatLocal(pasted.country, pasted.local));
      return;
    }
    // Deleting a space must delete the digit before it, or the formatter would put the space straight back.
    const digits = text.replace(/\D/g, '');
    const before = value.replace(/\D/g, '');
    const next = text.length < value.length && digits === before ? digits.slice(0, -1) : digits;
    onChange(formatLocal(country, next));
  }
  return (
    <View style={{ gap: FIELD.gap }}>
      <Label required>{label}</Label>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`${country.name} ${country.dial}. Change country`}
          style={({ pressed }) => [styles.box, { height: FIELD.height, paddingRight: 10, gap: 8, borderColor: p.line, backgroundColor: pressed ? p.tealSoft : p.card }]}>
          <Text style={{ fontSize: 20 }}>{country.flag}</Text>
          <Text style={{ fontSize: 16, fontWeight: '600', color: p.text, fontVariant: ['tabular-nums'] }}>{country.dial}</Text>
          <Icon name="chevron" size={16} color={p.text2} />
        </Pressable>
        <View style={[styles.box, { flex: 1, height: FIELD.height, borderColor: error ? p.danger : focus ? p.teal : p.line, backgroundColor: p.card }]}>
          <TextInput
            accessibilityLabel={`${label}, ${country.name}`}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            autoFocus={autoFocus}
            placeholder={country.example}
            placeholderTextColor={p.text2}
            value={value}
            onChangeText={change}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            style={[{ flex: 1, minWidth: 0, fontSize: 16, color: p.text, paddingVertical: 0, fontVariant: ['tabular-nums'] }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
          />
        </View>
      </View>
      {error || helper ? (
        <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(100)}>
          <Helper text={helper} error={error} />
        </Animated.View>
      ) : null}
      <CountrySheet visible={open} selected={country.code} onPick={onCountry} onClose={() => setOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 24, borderRadius: 12 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24, paddingHorizontal: 2 },
  save: { minWidth: 84, height: 40, borderRadius: 20, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  saveInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: FIELD.radius, paddingHorizontal: FIELD.pad },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderWidth: 1 },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  small: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12 },
  scrim: { flex: 1, backgroundColor: 'rgba(4, 20, 26, 0.45)' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 8, width: '100%', maxWidth: 560, alignSelf: 'center' },
  grabber: { width: 36, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 8 },
  headBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  countryRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 10, borderRadius: 10 },
});
