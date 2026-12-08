package com.richard.spendlens;

import android.os.Bundle;
import android.view.Display;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Registered before the bridge starts so the web layer can call it.
        registerPlugin(ApkUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        applyHighestRefreshRate();
    }

    @Override
    public void onResume() {
        super.onResume();
        // A phone can drop back to 60 Hz after the screen was off or the app was
        // backgrounded; re-asking on resume keeps the scroll at the panel's rate.
        applyHighestRefreshRate();
    }

    /**
     * Phones ship 90/120/144 Hz panels but let each window choose, and the WebView
     * does not ask for the fast mode on its own — the app then scrolls at 60 Hz on
     * a 120 Hz screen. This asks for the highest mode the panel reports, which is
     * exactly what "adapt to the screen" means here: a 60 Hz phone is unchanged,
     * a 120 Hz phone is not throttled.
     */
    private void applyHighestRefreshRate() {
        try {
            Display display = getWindow().getDecorView().getDisplay();
            if (display == null) return;
            float highest = display.getRefreshRate();
            for (Display.Mode mode : display.getSupportedModes()) {
                if (mode.getRefreshRate() > highest) highest = mode.getRefreshRate();
            }
            WindowManager.LayoutParams params = getWindow().getAttributes();
            if (Math.abs(params.preferredRefreshRate - highest) < 0.01f) return;
            params.preferredRefreshRate = highest;
            getWindow().setAttributes(params);
        } catch (Throwable ignored) {
            // A device that refuses the hint keeps the default mode; nothing breaks.
        }
    }
}
