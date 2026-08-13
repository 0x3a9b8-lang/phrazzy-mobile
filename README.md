# Phrazzy Mobile

Expo / React Native flashcards app: local SQLite decks, ZIP import/export, Android folder sync, and timed playback with optional TTS.

Built as a real study tool (not a tutorial). Current stack: **Expo 55**, **React Native 0.83**, **expo-router**, TypeScript, Zustand, Zod.

## What it does

- Create / rename decks and cards locally (`expo-sqlite`)
- Import and export decks as ZIP (JSON-in-ZIP)
- Android: optional `PhrazzyImports` folder sync via storage access (bundled ZIPs copy in only if a same-named file is missing)
- Playback: prompt → inter-phrase pause → answer → hold, with TTS when available; silent mode estimates dwell from text length
- Release APK via `yarn android:apk`

Playback rules are documented in [`docs/deck-playback.md`](docs/deck-playback.md).

## Run

```bash
yarn install
yarn start
```

Uses a **dev client** (`expo-dev-client`), not Expo Go.

```bash
yarn android   # or yarn ios
```

## Bundled decks

This public tree does **not** ship personal study ZIPs. Add your own files under `assets/decks/`, then:

```bash
yarn sync-deck-assets
```

That regenerates `src/constants/bundled-deck-zip-assets.ts` (Metro only bundles static `require()`). Commit the generated file together with the ZIPs if you want them in the binary.

## Scripts

| Command | Purpose |
|---|---|
| `yarn start` | Expo dev server (dev client) |
| `yarn sync-deck-assets` | Refresh bundled ZIP `require()` list |
| `yarn android` / `yarn ios` | Native debug run |
| `yarn android:apk` | Release APK |
| `yarn lint` | ESLint |

## Layout

```
src/app/          expo-router screens (decks, playback, ZIP folder setup)
src/lib/          ZIP import/export, TTS, Android folder sync
src/data/         SQLite
src/store/        Zustand
```
