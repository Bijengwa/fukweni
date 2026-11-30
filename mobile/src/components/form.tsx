import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { TopWaves } from '@/components/waves';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
};

export function Button({ title, onPress, variant = 'primary', disabled, loading }: ButtonProps) {
  const theme = useTheme();
  const off = disabled || loading;
  const bg = variant === 'primary' ? theme.accent : 'transparent';
  const fg = variant === 'primary' ? theme.onAccent : variant === 'danger' ? '#DC2626' : theme.accent;
  const border = variant === 'primary' ? theme.accent : variant === 'danger' ? '#DC2626' : theme.accentLine;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: border, opacity: off ? 0.5 : pressed ? 0.8 : 1 },
      ]}>
      {loading ? <ActivityIndicator color={fg} /> : <ThemedText style={[styles.buttonText, { color: fg }]}>{title}</ThemedText>}
    </Pressable>
  );
}

type FieldProps = TextInputProps & { label: string; error?: string | null; prefix?: string };

export function TextField({ label, error, prefix, style, ...rest }: FieldProps) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <View
        style={[
          styles.inputRow,
          { backgroundColor: theme.backgroundElement, borderColor: error ? '#DC2626' : theme.line },
        ]}>
        {prefix ? <ThemedText style={[styles.prefix, { color: theme.textSecondary }]}>{prefix}</ThemedText> : null}
        <TextInput
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, { color: theme.text }, style]}
          accessibilityLabel={label}
          {...rest}
        />
      </View>
      {error ? (
        <ThemedText type="small" style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Message line under a form (errors and notes). */
export function FormMessage({ text, tone = 'error' }: { text: string | null; tone?: 'error' | 'info' }) {
  const theme = useTheme();
  if (!text) return null;
  return (
    <ThemedText type="small" style={{ color: tone === 'error' ? '#DC2626' : theme.textSecondary }} accessibilityLiveRegion="polite">
      {text}
    </ThemedText>
  );
}

/** Screen layout for the login steps: waves, title, text, then the form. */
export function FormScreen({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <TopWaves height={160} />
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <ThemedText type="title">{title}</ThemedText>
            {subtitle ? <ThemedText themeColor="textSecondary">{subtitle}</ThemedText> : null}
            <View style={styles.body}>{children}</View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

/** Two or more choices in a row (for example Kiswahili / English). */
export function Choice<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <View style={styles.choiceRow} accessibilityRole="radiogroup">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => onChange(o.value)}
              style={[
                styles.choice,
                { backgroundColor: on ? theme.accent : theme.backgroundElement, borderColor: on ? theme.accent : theme.line },
              ]}>
              <ThemedText type="smallBold" style={{ color: on ? theme.onAccent : theme.text }}>
                {o.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.six + Spacing.four,
    paddingBottom: Spacing.five,
    gap: Spacing.two,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  body: { marginTop: Spacing.four, gap: Spacing.three },
  button: {
    minHeight: 50,
    borderRadius: 25,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  buttonText: { fontSize: 16, fontWeight: 700 },
  field: { gap: Spacing.one },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: 14, minHeight: 52, overflow: 'hidden' },
  prefix: { paddingLeft: Spacing.three, fontSize: 18, fontWeight: 600 },
  // minWidth 0: on web an input is ~20 characters wide by default and would push the row off screen.
  input: { flex: 1, minWidth: 0, width: '100%', fontSize: 18, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  error: { color: '#DC2626' },
  choiceRow: { flexDirection: 'row', gap: Spacing.two },
  choice: { flex: 1, minHeight: 46, borderRadius: 23, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
