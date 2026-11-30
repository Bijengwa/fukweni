import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { useIsClient } from '@/hooks/use-is-client';
import { useTheme } from '@/hooks/use-theme';

/**
 * A wave path two screens wide. One period = `width`, so sliding it left by
 * `width` and starting again makes a seamless loop.
 */
function wavePath(width: number, height: number, amp: number, crest: number) {
  const q = width / 4;
  return (
    `M0 ${crest} Q ${q} ${crest - amp} ${q * 2} ${crest}` +
    ` T ${q * 4} ${crest} T ${q * 6} ${crest} T ${q * 8} ${crest}` +
    ` V ${height} H 0 Z`
  );
}

type LayerProps = {
  color: string;
  height: number;
  amp: number;
  crest: number;
  duration: number;
  opacity?: number;
};

function WaveLayer({ color, height, amp, crest, duration, opacity = 1 }: LayerProps) {
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const x = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    x.value = 0;
    x.value = withRepeat(withTiming(-width, { duration, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(x);
  }, [width, duration, reduceMotion, x]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { width: width * 2, opacity }, style]}>
      <Svg width={width * 2} height={height}>
        <Path d={wavePath(width, height, amp, crest)} fill={color} />
      </Svg>
    </Animated.View>
  );
}

/** Three moving wave layers for the bottom of the screen. */
export function MovingWaves({ height = 220 }: { height?: number }) {
  const theme = useTheme();
  // Waves depend on the screen width, which the web server does not know.
  if (!useIsClient()) return null;
  return (
    <View pointerEvents="none" style={[styles.bottom, { height }]}>
      <WaveLayer color={theme.wave3} height={height} amp={26} crest={height * 0.25} duration={9000} />
      <WaveLayer color={theme.wave2} height={height} amp={22} crest={height * 0.45} duration={6500} />
      <WaveLayer color={theme.wave1} height={height} amp={18} crest={height * 0.65} duration={4500} />
    </View>
  );
}

/** Still waves for the top of a screen, same shape as the prototype header. */
export function TopWaves({ height = 200 }: { height?: number }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  if (!useIsClient()) return null;
  return (
    <View pointerEvents="none" style={[styles.top, { height }]}>
      <Svg width={width} height={height} viewBox="0 0 390 250" preserveAspectRatio="none">
        <Path
          d="M0 0H390V160C345 186 300 138 240 152C180 166 148 204 90 190C50 180 24 158 0 168Z"
          fill={theme.wave3}
        />
        <Path
          d="M0 0H390V112C346 134 304 96 250 108C190 121 160 148 100 136C60 128 30 112 0 120Z"
          fill={theme.wave2}
        />
        <Path
          d="M0 0H390V66C350 86 310 56 255 66C200 76 165 96 110 88C70 82 35 68 0 74Z"
          fill={theme.wave1}
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
});
