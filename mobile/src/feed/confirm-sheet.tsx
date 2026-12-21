import { Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { usePalette } from '@/auth/kit';

/** A bottom sheet that asks "are you sure?" before something that cannot be undone easily. */
export function ConfirmSheet({ visible, title, body, confirmLabel, cancelLabel, busy, onConfirm, onCancel }: { visible: boolean; title: string; body: string; confirmLabel: string; cancelLabel: string; busy?: boolean; onConfirm: () => void; onCancel: () => void }) {
  const p = usePalette();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable onPress={onCancel} accessibilityLabel={cancelLabel} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => undefined} style={{ backgroundColor: p.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: p.line }}>
          <SafeAreaView edges={['bottom']}>
            <View style={{ padding: 18, gap: 8 }}>
              <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '800', color: p.text }}>{title}</Text>
              <Text style={{ fontSize: 14, lineHeight: 20, color: p.text2 }}>{body}</Text>
              <Pressable onPress={onConfirm} disabled={busy} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 12, backgroundColor: p.danger, alignItems: 'center', justifyContent: 'center', marginTop: 8, opacity: busy ? 0.6 : 1 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700' }}>{confirmLabel}</Text>
              </Pressable>
              <Pressable onPress={onCancel} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: p.line, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: p.text, fontSize: 15, fontWeight: '600' }}>{cancelLabel}</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
