package io.github.sqwer2017.noctra;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // plugins that live in the app itself (not in an npm package) are registered by hand
        registerPlugin(MediaControlsPlugin.class);
        super.onCreate(savedInstanceState);

        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView wv = getBridge().getWebView();
                WebSettings ws = wv.getSettings();
                ws.setMediaPlaybackRequiresUserGesture(false);
                wv.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                    @Override
                    public void onPermissionRequest(final PermissionRequest request) {
                        runOnUiThread(() -> {
                            try {
                                String[] resources = request.getResources();
                                List<String> grant = new ArrayList<>();
                                for (String res : resources) {
                                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                                        if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                                            grant.add(res);
                                        }
                                    } else if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(res)) {
                                        grant.add(res);
                                    }
                                }
                                if (!grant.isEmpty()) {
                                    request.grant(grant.toArray(new String[0]));
                                } else {
                                    super.onPermissionRequest(request);
                                }
                            } catch (Throwable ignored) {
                                try { request.deny(); } catch (Throwable ignored2) {}
                            }
                        });
                    }
                });
            }
        } catch (Throwable ignored) {}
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
