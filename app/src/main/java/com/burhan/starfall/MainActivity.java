package com.burhan.starfall;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import android.app.Activity;

// MainActivity - just a shell. The game (HTML/CSS/JS) is in assets/starfall/
// and runs in one full-screen WebView. No internet needed, it loads from
// the APK itself. This class sets up the screen and the WebView settings.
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
        // Honour the page's viewport (width=device-width) and fit it to
        // the screen exactly. With the wide viewport off, WebView lays
        // the page out at its own wider default width and the menu can
        // be dragged sideways and looks zoomed.
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false); // no pinch / double-tap zoom
        settings.setBuiltInZoomControls(false);
        settings.setTextZoom(100); // system font-size setting must not stretch the layout
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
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
