package com.bard0228.lovetravel;

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;

public class QuickAddActivity extends BaseWebActivity {
    @Override
    protected String getTargetUrl() {
        return BASE_PWA_URL + "?mode=quickadd";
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
}
