import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { FukweniLogo } from '@/components/fukweni-logo';
import { ThemedText } from '@/components/themed-text';
import { MovingWaves } from '@/components/waves';
import { Fonts, Spacing } from '@/constants/theme';
import { randomVerse } from '@/constants/verses';
import { useTheme } from '@/hooks/use-theme';

const SHOW_MS = 3600;
const FADE_MS = 500;

/**
 * In-app splash: logo, a verse from the Word of God, and moving waves.
 * It takes over from the native splash, follows light/dark mode,
 * and fades away on its own (or when tapped).
 */
export function VerseSplash() {
  const theme = useTheme();
  const [verse] = useState(randomVerse);
  const [visible, setVisible] = useState(true);
  const opacity = useSharedValue(1);

  const close = () => {
    opacity.value = withTiming(0, { duration: FADE_MS, easing: Easing.out(Easing.quad) }, (done) => {
      if (done) scheduleOnRN(setVisible, false);
    });
  };

  useEffect(() => {
    const t = setTimeout(close, SHOW_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  if (!visible) return null;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: theme.background }, fadeStyle]}
      onLayout={() => SplashScreen.hideAsync()}>
      <Pressable
        style={styles.fill}
        onPress={close}
        accessibilityRole="button"
        accessibilityLabel="Skip splash screen">
        <MovingWaves height={240} />

        <View style={styles.center}>
          <Animated.View entering={ZoomIn.duration(600).springify()}>
            <FukweniLogo size={112} />
          </Animated.View>

          <Animated.View entering={FadeIn.delay(300).duration(500)}>
            <ThemedText style={styles.name}>Fukweni</ThemedText>
          </Animated.View>

          <Animated.View entering={FadeInDown.delay(700).duration(700)} style={styles.verseBox}>
            <View style={[styles.rule, { backgroundColor: theme.accent }]} />
            <ThemedText style={[styles.verse, { fontFamily: Fonts.serif }]}>
              “{verse.text}”
            </ThemedText>
            <ThemedText style={[styles.ref, { color: theme.accent }]}>
              {verse.reference} · KJV
            </ThemedText>
          </Animated.View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 1000 },
  fill: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.five,
    paddingBottom: 120,
    gap: Spacing.three,
  },
  name: { fontSize: 34, lineHeight: 40, fontWeight: 700, letterSpacing: -0.5 },
  verseBox: { alignItems: 'center', maxWidth: 360, gap: Spacing.two, marginTop: Spacing.three },
  rule: { width: 36, height: 3, borderRadius: 2, marginBottom: Spacing.two },
  verse: { fontSize: 19, lineHeight: 28, fontStyle: 'italic', textAlign: 'center' },
  ref: { fontSize: 13, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase' },
});
