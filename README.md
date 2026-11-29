# Starfall Shooter — Android App

The Starfall Shooter game as a native Android app. The game itself is
HTML/CSS/JavaScript and ships **inside** the APK (in `assets/`), so the
app needs **no server, no deployment, and no internet** — it runs fully
offline. The Java/XML side is a thin shell around it.

## Run it

1. Open this folder (`StarfallShooter`) in **Android Studio**.
2. Let Gradle sync finish (first sync downloads Gradle + the Android
   Gradle Plugin — that is the only step that needs internet).
3. Press **Run ▶** with an emulator or a connected phone.

That's all. No backend to start, no address to configure.

## How it is put together

| Part | Where | What it does |
| --- | --- | --- |
| Splash screen | `SplashActivity.java` + `res/layout/activity_splash.xml` | Shows the ship logo and title for ~1.2 s, then opens the game and finishes itself. |
| Game screen | `MainActivity.java` + `res/layout/activity_main.xml` | One full-screen `WebView`. Keeps the screen awake, hides the system bars (immersive mode), and forwards `onPause`/`onResume` so the game pauses when the app is backgrounded. |
| The game | `app/src/main/assets/starfall/` | `index.html`, `style.css`, `game.js`, `sprites/`, `fonts/` — loaded with `file:///android_asset/starfall/index.html`. |
| Manifest | `app/src/main/AndroidManifest.xml` | Splash is the launcher activity; the game activity is portrait-locked. No permissions are requested — the app is fully offline. |

WebView settings that matter (in `MainActivity`):

- `setJavaScriptEnabled(true)` — the game itself.
- `setDomStorageEnabled(true)` — the game keeps its best score and
  settings in `localStorage`; without this they would not persist.
- `setMediaPlaybackRequiresUserGesture(false)` — the game's WebAudio
  sound works from the first frame.

## Offline fonts

The web version loads Orbitron + Rajdhani from Google Fonts. Inside the
app they are bundled instead (`assets/starfall/fonts/*.woff2`, declared
with `@font-face` at the top of the bundled `style.css`), so the game
looks identical with the phone in airplane mode.

## Notes

- Package: `com.burhan.starfall` · minSdk 24 (Android 7) · targetSdk 34.
- No third-party libraries — the shell is plain Android framework.
- To update the game, replace the files in `assets/starfall/` with the
  newer web build (keep the bundled-fonts header in `style.css` and the
  plain `style.css` / `game.js` references in `index.html` — asset URLs
  must not carry `?v=` query strings).
