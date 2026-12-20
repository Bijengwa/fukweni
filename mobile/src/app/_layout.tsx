import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';

import { AuthProvider } from '@/auth/context';
import { VerseSplash } from '@/components/verse-splash';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

SplashScreen.preventAutoHideAsync();

// The app always opens on Home (the tabs). Browsing needs no account; sign-in screens open on top from Profile.
export const unstable_settings = { initialRouteName: '(tabs)' };

export default function RootLayout() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const c = Colors[scheme];
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;

  return (
    <ThemeProvider
      value={{
        ...base,
        colors: {
          ...base.colors,
          primary: c.accent,
          background: c.background,
          card: c.backgroundElement,
          text: c.text,
          border: c.line,
        },
      }}>
      <StatusBar style="auto" />
      <AuthProvider>
        {/* Tabs first. Sign-in, sign-up and the other account screens open on top, full screen, without the tab bar. */}
        <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
          <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
        </Stack>
      </AuthProvider>
      <VerseSplash />
    </ThemeProvider>
  );
}
