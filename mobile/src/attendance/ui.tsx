import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { useTokens } from '@/profile/tokens';

/** The design's small round button (34 high, 12 bold). It dips when touched; the touch area is 44. */
export function Pill({ label, onPress, busy, disabled, kind = 'fill', big }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; kind?: 'fill' | 'line' | 'white'; big?: boolean }) {
  const t = useTokens();
  const still = useReducedMotion();
  const [down, setDown] = useState(false);
  const h = big ? 50 : 34;
  const [bg, fg, edge] = { fill: [t.accent, t.onAccent, t.accent], line: [t.surface, t.accent, t.accent], white: ['#FFFFFF', '#0B3440', '#FFFFFF'] }[kind] as [string, string, string];
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setDown(true)}
      onPressOut={() => setDown(false)}
      disabled={busy || disabled}
      hitSlop={big ? 0 : { top: 5, bottom: 5 }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy, disabled: !!(busy || disabled) }}
      style={{ flexGrow: 1, flexShrink: 1, flexBasis: 'auto' }}>
      <Animated.View style={{ minHeight: h, paddingHorizontal: 12, paddingVertical: 6, borderRadius: h / 2, borderWidth: 1, borderColor: edge, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1, transform: [{ scale: down && !still ? 0.97 : 1 }], transitionProperty: 'transform', transitionDuration: 120, transitionTimingFunction: 'ease-out' }}>
        {busy ? <ActivityIndicator size="small" color={fg} /> : <Text style={{ fontSize: big ? 15 : 12, fontWeight: '700', color: fg, textAlign: 'center' }}>{label}</Text>}
      </Animated.View>
    </Pressable>
  );
}

export function Tag({ label, tone }: { label: string; tone: 'soft' | 'good' | 'warn' }) {
  const t = useTokens();
  const [bg, fg] = { soft: [t.soft, t.accent], good: [t.goodBg, t.good], warn: [t.warnBg, t.warn] }[tone] as [string, string];
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: bg }}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: fg }}>{label}</Text>
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const t = useTokens();
  return <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}>{children}</View>;
}

/** The design's little map. It is only a picture: the dot shows "checked in" or not, never the person's real place. */
export function MiniMap({ inside }: { inside: boolean }) {
  const t = useTokens();
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 96, height: 80, borderRadius: 10, overflow: 'hidden', backgroundColor: t.soft }}>
      <Svg width={96} height={80} viewBox="0 0 96 80" fill="none">
        <Path d="M0 22H96M0 58H96M30 0V80M70 0V80" stroke={t.line} strokeWidth={5} />
        <Circle cx={50} cy={40} r={24} fill={t.accent} fillOpacity={0.15} stroke={t.accent} strokeDasharray="3 3" />
        <Path d="M50 30l7 6v9H43v-9z" fill={t.accent} />
        <Circle cx={inside ? 54 : 14} cy={inside ? 46 : 70} r={5} fill="#DC2626" stroke="#FFFFFF" strokeWidth={2} />
      </Svg>
    </View>
  );
}
