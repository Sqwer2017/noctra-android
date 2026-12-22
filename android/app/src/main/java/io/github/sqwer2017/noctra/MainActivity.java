package io.github.sqwer2017.noctra;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // plugins that live in the app itself (not in an npm package) are registered by hand
        registerPlugin(MediaControlsPlugin.class);
        super.onCreate(savedInstanceState);
    }

    private void keepWebViewRunningInBackground() {
        if (!MediaControlsPlugin.playing && !MediaControlsPlugin.connectStandby) return;
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView wv = getBridge().getWebView();
                wv.onResume();
                wv.resumeTimers();
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewRunningInBackground();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewRunningInBackground();
    }
}
