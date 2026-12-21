# Fukweni mobile app

Expo (React Native) app for Fukweni. Follows the phone's light or dark mode.

## Run

```bash
npm install
npm start        # Expo on port 8200
npm run typecheck
```

## Structure

| Path | What it is |
| --- | --- |
| `src/app/` | Screens (one file per tab): Mwanzo, Bible, Q/A, Churches, Profile |
| `src/components/verse-splash.tsx` | Splash screen: logo, a Bible verse (KJV), moving waves |
| `src/components/waves.tsx` | Moving and still wave backgrounds (SVG) |
| `src/components/fukweni-logo.tsx` | Logo as an SVG component |
| `src/components/tab-icons.tsx` | Tab bar icons (SVG) |
| `src/constants/theme.ts` | Light and dark colours |
| `src/constants/verses.ts` | Splash verses |
| `assets/logo.svg` | Logo source. The PNG app icons in `assets/images/` are made from it (Expo needs PNG for the app icon and native splash). |

## Sign-in (phone code)

The Profile tab handles sign-in, first-time setup (name, date of birth, separate consent switches), parent approval for
under-18s, signed-in devices and account deletion. Tokens are kept in the phone's secure storage (Keychain / Keystore).

- API address: set `EXPO_PUBLIC_API_URL` (default `http://localhost:3201`). The Android emulator reaches your PC at `http://10.0.2.2:3201`.
- Not built yet: app attestation (Play Integrity / App Attest). It needs your Google Play and Apple developer accounts.
