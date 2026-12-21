import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/auth/kit';
import { useTokens } from './tokens';

/** The switch from the design: 44 by 26, accent when on. */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  const t = useTokens();
  return (
    <Pressable onPress={() => onChange(!on)} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label} hitSlop={8} style={{ width: 44, height: 26, borderRadius: 13, backgroundColor: on ? t.accent : t.line, justifyContent: 'center' }}>
      <View style={{ position: 'absolute', top: 3, left: on ? 21 : 3, width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2 }} />
    </Pressable>
  );
}

export type Choice<T extends string> = { value: T; label: string; sub?: string };

/** What a dropdown row shows on its right side (the current choice and an arrow). */
export function ValueText({ children }: { children: string }) {
  const t = useTokens();
  return <Text style={{ fontSize: 13, color: t.muted }}>{children} ›</Text>;
}

/** A list that opens from the bottom. Used for choices that will grow, like languages. */
export function ChoiceSheet<T extends string>({ visible, title, options, value, onPick, onClose }: { visible: boolean; title: string; options: Choice<T>[]; value: T; onPick: (v: T) => void; onClose: () => void }) {
  const t = useTokens();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => undefined} style={{ backgroundColor: t.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: t.line }}>
          <SafeAreaView edges={['bottom']}>
            <Text accessibilityRole="header" style={{ fontSize: 15, fontWeight: '700', color: t.ink, padding: 16, paddingBottom: 8 }}>{title}</Text>
            {options.map((o, i) => {
              const on = o.value === value;
              return (
                <Pressable key={o.value} onPress={() => { onPick(o.value); onClose(); }} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ minHeight: 52, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.line }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: on ? '700' : '500', color: t.ink }}>{o.label}</Text>
                    {o.sub ? <Text style={{ fontSize: 12, color: t.muted }}>{o.sub}</Text> : null}
                  </View>
                  {on ? <Icon name="check" size={20} color={t.accent} /> : null}
                </Pressable>
              );
            })}
            <View style={{ height: 8 }} />
          </SafeAreaView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Hook for a row that opens a ChoiceSheet. */
export function useSheet() {
  const [open, setOpen] = useState(false);
  return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}
