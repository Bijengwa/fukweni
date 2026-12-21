import { useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { useTokens } from './tokens';

export function Banner({ height = 150, children }: { height?: number; children?: ReactNode }) {
  return (
    <View style={{ height, backgroundColor: '#0E7490', overflow: 'hidden' }}>
      <Svg width="100%" height={height} viewBox="0 0 390 150" preserveAspectRatio="none" style={{ position: 'absolute', left: 0, top: 0 }}>
        <Path d="M0 70C60 44 120 92 190 72S310 38 390 62V150H0Z" fill="#1491AD" />
        <Path d="M0 102C70 82 140 122 210 102S330 76 390 94V150H0Z" fill="#38B6D1" />
        <Path d="M0 128C80 116 150 140 220 128S340 112 390 122V150H0Z" fill="#9FE3F0" />
      </Svg>
      {children}
    </View>
  );
}

export function RoundIcon({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' }}>
      {children}
    </Pressable>
  );
}

export function GearIcon({ color = '#FFFFFF' }: { color?: string }) {
  return (
    <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={12} cy={12} r={3} />
      <Path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
    </Svg>
  );
}

export function Chevron({ color }: { color?: string }) {
  const t = useTokens();
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color ?? t.muted} strokeWidth={2} strokeLinecap="round">
      <Path d="M9 6l6 6-6 6" />
    </Svg>
  );
}

/** A white card with a thin border and rounded corners, like the prototype's lists. */
export function Group({ children }: { children: ReactNode }) {
  const t = useTokens();
  return <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 12, overflow: 'hidden' }}>{children}</View>;
}

export function Row({ icon, title, sub, onPress, last, right, tint, footer }: { icon: ReactNode; title: string; sub?: string; onPress?: () => void; last?: boolean; right?: ReactNode; tint?: string; footer?: ReactNode }) {
  const t = useTokens();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: last ? 0 : 1, borderBottomColor: t.line }}>
      <View style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: tint ?? t.soft, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: t.ink }}>{title}</Text>
        {sub ? <Text style={{ fontSize: 12, color: t.muted }}>{sub}</Text> : null}
        {footer}
      </View>
      {right ?? (onPress ? <Chevron /> : null)}
    </Pressable>
  );
}

export function PIcon({ d, size = 17, color }: { d: string; size?: number; color?: string }) {
  const t = useTokens();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? t.accent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={d} />
    </Svg>
  );
}
export const ICON = {
  chat: 'M21 12a8 8 0 01-11.5 7.2L4 21l1.8-5.5A8 8 0 1121 12z',
  pin: 'M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12zM12 6v6M9.5 8.5h5',
  book: 'M2 5h6a4 4 0 014 4v11a3 3 0 00-3-3H2zM22 5h-6a4 4 0 00-4 4v11a3 3 0 013-3h7z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  phone: 'M7 3h10v18H7zM11 18h2',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3z',
  moon: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z',
  bell: 'M6 17h12l-1.5-2v-4a4.5 4.5 0 0 0-9 0v4zM10 20a2 2 0 0 0 4 0',
  pin2: 'M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12zM12 11.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-.8.6-1.5 1-1.5 2M12 17h.01',
};

/**
 * True only while this screen is the one on top. The floating settings button uses it, so it can never
 * show through a screen opened over Profile (seen on Android: the gear over the New post language switch).
 */
export function useOnTop(): boolean {
  const [on, setOn] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setOn(true);
      return () => setOn(false);
    }, []),
  );
  return on;
}
