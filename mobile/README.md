# Fukweni mobile app

Expo (React Native) app for Fukweni. Follows the phone's light or dark mode.

## Run

Start the API first (see `../server/README.md`), then:

```bash
npm install
cp .env.example .env     # set EXPO_PUBLIC_API_URL (see below)
npm start                # Expo on port 8200
npm run typecheck
npm run lint
```

`EXPO_PUBLIC_API_URL` is where the app finds the API:

| Where the app runs | Value |
| --- | --- |
| Web, or iOS simulator | `http://localhost:3201` |
| Android emulator | `http://10.0.2.2:3201` |
| Real phone on the same Wi-Fi | `http://<your PC's IP>:3201` (find it with `ipconfig`) |

Restart Expo after changing `.env`.

Login uses `expo-secure-store`, which is included in Expo Go. A development build is not needed.

## Login

- People can browse without an account. Actions that need one call `useRequireLogin()` from `src/lib/auth.tsx`, which opens the login screens.
- Steps: phone number → SMS code → (only for numbers unused for 180 days) name check → name and language for new accounts.
- The refresh token is kept in the phone's secure storage. The access token is kept only in memory and is refreshed automatically.
- Profile shows the **Acting as** switcher (me, or a church/organization I have a role on), invitations to accept, and logged-in devices.

## Structure

| Path | What it is |
| --- | --- |
| `src/app/(tabs)/` | Tab screens: Mwanzo, Bible, Q/A, Churches, Profile |
| `src/app/login/` | Login steps: `index` (phone), `code`, `identity`, `name` |
| `src/lib/api.ts` | API client: tokens, automatic refresh, device id |
| `src/lib/auth.tsx` | `AuthProvider`, `useAuth()`, `useRequireLogin()` |
| `src/components/form.tsx` | Button, text field, choice, form screen layout |
| `src/components/verse-splash.tsx` | Splash screen: logo, a Bible verse (KJV), moving waves |
| `src/components/waves.tsx` | Moving and still wave backgrounds (SVG) |
| `src/components/fukweni-logo.tsx` | Brand logo as SVG (icon or full with wordmark) |
| `src/components/tab-icons.tsx` | Tab bar icons (SVG) |
| `src/constants/theme.ts` | Light and dark colours |
| `src/constants/verses.ts` | Splash verses |
| `assets/logo.svg` | Logo source (copy of `../assets/brand/fukweni-icon.svg`). The PNG app icons in `assets/images/` are made from it, because Expo needs PNG for the app icon and native splash. |
