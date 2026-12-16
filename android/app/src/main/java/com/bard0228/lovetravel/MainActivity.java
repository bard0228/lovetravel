package com.bard0228.lovetravel;

import android.content.Intent;

public class MainActivity extends BaseWebActivity {
    @Override
    protected String getTargetUrl() {
        return BASE_PWA_URL;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (webView != null) {
            webView.reload();
        }
    }
}
