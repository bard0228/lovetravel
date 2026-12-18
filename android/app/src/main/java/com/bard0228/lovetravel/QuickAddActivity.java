package com.bard0228.lovetravel;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;

public class QuickAddActivity extends BaseWebActivity {
    @Override
    protected String getTargetUrl() {
        return BASE_PWA_URL + "?mode=quickadd&t=" + System.currentTimeMillis();
    }

    @Override
    protected boolean isTransparentMode() {
        return true;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND);
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.setBlurBehindRadius(60);
            getWindow().setAttributes(lp);
        }
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (webView != null) {
            webView.loadUrl(getTargetUrl());
        }
    }
}
