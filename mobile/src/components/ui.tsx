import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch as RNSwitch, TextInput, View, type TextInputProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function Button({ title, onPress, busy, disabled, variant = 'primary' }: { title: string; onPress: () => void; busy?: boolean; disabled?: boolean; variant?: 'primary' | 'secondary' | 'danger' | 'ghost' }) {
  const t = useTheme();
  const off = disabled || busy;
  const bg = variant === 'primary' ? t.accent : variant === 'danger' ? '#B42318' : variant === 'secondary' ? t.backgroundElement : 'transparent';
  const fg = variant === 'primary' ? t.onAccent : variant === 'danger' ? '#FFFFFF' : variant === 'secondary' ? t.text : t.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.btn, { backgroundColor: bg, borderColor: variant === 'secondary' ? t.line : 'transparent', opacity: off ? 0.55 : pressed ? 0.85 : 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : null}
      <ThemedText type="smallBold" style={{ color: fg, fontSize: 16 }}>
        {title}
      </ThemedText>
    </Pressable>
  );
}

export function Field({ label, hint, style, ...rest }: TextInputProps & { label: string; hint?: string }) {
  const t = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: Spacing.one }}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.textSecondary}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        style={[styles.input, { color: t.text, backgroundColor: t.backgroundElement, borderColor: focus ? t.accent : t.line }, style]}
        {...rest}
      />
      {hint ? (
        <ThemedText type="small" themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function Notice({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info' | 'warning'; children?: ReactNode }) {
  const t = useTheme();
  if (!children) return null;
  const palette = { error: ['#FDECEA', '#B42318'], success: ['#E6F6EE', '#0F7A4A'], warning: ['#FFF4DC', '#8A5A00'], info: [t.backgroundSelected, t.text] }[kind];
  return (
    <View accessibilityRole={kind === 'error' ? 'alert' : undefined} style={[styles.notice, { backgroundColor: palette[0] }]}>
      <ThemedText type="small" style={{ color: palette[1] }}>
        {children}
      </ThemedText>
    </View>
  );
}

export function SwitchRow({ label, description, value, onChange, disabled }: { label: string; description?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.switchRow, { borderTopColor: t.line }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <ThemedText type="smallBold">{label}</ThemedText>
        {description ? (
          <ThemedText type="small" themeColor="textSecondary">
            {description}
          </ThemedText>
        ) : null}
      </View>
      <RNSwitch accessibilityLabel={label} value={value} disabled={disabled} onValueChange={onChange} trackColor={{ true: t.accent, false: t.line }} />
    </View>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={[styles.panel, { backgroundColor: t.backgroundElement, borderColor: t.line }]}>{children}</View>;
}

const styles = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: Spacing.four, flexDirection: 'row', gap: Spacing.two, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: Spacing.three, fontSize: 16 },
  notice: { borderRadius: 12, padding: Spacing.three },
  switchRow: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start', paddingVertical: Spacing.three, borderTopWidth: StyleSheet.hairlineWidth },
  panel: { borderRadius: 18, borderWidth: 1, padding: Spacing.four, gap: Spacing.three },
});
