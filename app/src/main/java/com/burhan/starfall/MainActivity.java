package com.burhan.starfall;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import android.app.Activity;

/**
 * Starfall Shooter — the whole game (HTML/CSS/JS) ships inside the APK
 * under assets/starfall/ and runs in this single full-screen WebView.
 *
 * No server, no deployment, no internet: the WebView loads the game
 * straight from the app's own assets with file:///android_asset/.
 * All game logic stays in JavaScript; this class is only the shell —
 * it sets up the screen, switches on the WebView features the game
 * needs, and forwards the activity lifecycle so the game pauses
 * when the app is backgrounded.
 */
public class MainActivity extends Activity {

    private WebView webView;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        // Keep the screen awake while playing, and hide the system
        // bars so the game gets the whole display.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();

        webView = findViewById(R.id.gameWebView);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);   // the game itself
        settings.setDomStorageEnabled(true);   // localStorage: best score + settings persist
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false); // game audio (WebAudio)
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(false);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setBackgroundColor(0xFF04060D); // matches the game's space backdrop

        // Keep every navigation inside the WebView (the game has no
        // external links, but this guarantees nothing can leave the app).
        webView.setWebViewClient(new WebViewClient());

        webView.loadUrl("file:///android_asset/starfall/index.html");
    }

    private void hideSystemBars() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars(); // re-hide after dialogs / recents
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause(); // stops the game's loop while backgrounded
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
