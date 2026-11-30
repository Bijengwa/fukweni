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
