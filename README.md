# Starfall Shooter - Android app

My space shooter game as an Android app. The game itself is HTML, CSS
and JavaScript, and it is packed inside the APK in the assets folder,
so the app works fully offline. No server, nothing to deploy.
The Java part is just a small shell around the game.

## How to run it

1. Open this folder (StarfallShooter) in Android Studio.
2. Wait for Gradle sync to finish. The first sync downloads Gradle,
   that is the only step that needs internet.
3. Press Run with an emulator or a connected phone.

## What is where

- SplashActivity.java + activity_splash.xml
  Shows the ship and title for about a second, then opens the game.

- MainActivity.java + activity_main.xml
  One full-screen WebView with the game in it. Keeps the screen on,
  hides the system bars, and pauses the game when the app goes to
  the background.

- app/src/main/assets/starfall/
  The game itself: index.html, style.css, game.js, sprites/, fonts/.
  Loaded with file:///android_asset/starfall/index.html

- AndroidManifest.xml
  Splash screen is the launcher. Game is locked to portrait.
  The app asks for no permissions at all.

WebView settings that matter (in MainActivity):
- JavaScript on, obviously, the game is JavaScript.
- DOM storage on, so localStorage works. The game saves its best
  score, salvage, ships and upgrades there.
- Media playback without user gesture, so the sound works.
- Wide viewport on + load with overview mode, so the page fits the
  screen width exactly and cant be dragged sideways.

## Fonts

On the web the game loads Orbitron and Rajdhani from Google Fonts.
In the app the font files are bundled in assets/starfall/fonts/
and declared at the top of style.css with @font-face, so it looks
the same offline.

## Updating the game

Copy the newer web build into assets/starfall/. Two things to keep:
the @font-face block at the top of the bundled style.css, and no
query strings on the css/js links in index.html.

Package name: com.burhan.starfall
minSdk 24 (Android 7), targetSdk 34
No third-party libraries, plain Android framework only.
