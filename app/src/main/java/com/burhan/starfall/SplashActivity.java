package com.burhan.starfall;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import android.app.Activity;

/**
 * Splash screen: shows the game's logo and name for a moment,
 * then opens the game (MainActivity) and finishes itself so the
 * Back button never returns here.
 */
public class SplashActivity extends Activity {

    private static final long SPLASH_MS = 1200;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_splash);

        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            startActivity(new Intent(SplashActivity.this, MainActivity.class));
            finish();
        }, SPLASH_MS);
    }
}
