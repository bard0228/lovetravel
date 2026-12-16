package com.bard0228.lovetravel;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.webkit.JavascriptInterface;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

public class WebAppBridge {
    private final Activity activity;

    public WebAppBridge(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public boolean isCompanionApp() {
        return true;
    }

    @JavascriptInterface
    public void closeQuickAdd() {
        activity.runOnUiThread(() -> {
            if (activity instanceof QuickAddActivity) {
                activity.finish();
                activity.overridePendingTransition(0, 0);
            }
        });
    }

    @JavascriptInterface
    public void startBackgroundAnalysis(String payloadJson) {
        try {
            // 寫入暫存檔避免 Intent Binder 1MB 上限（多張高解析壓縮圖）
            File jobFile = new File(activity.getCacheDir(), "ai_job_" + System.currentTimeMillis() + ".json");
            try (FileOutputStream fos = new FileOutputStream(jobFile)) {
                fos.write(payloadJson.getBytes(StandardCharsets.UTF_8));
            }
            Intent intent = new Intent(activity, AiAnalysisService.class);
            intent.putExtra(AiAnalysisService.EXTRA_JOB_FILE, jobFile.getAbsolutePath());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                activity.startForegroundService(intent);
            } else {
                activity.startService(intent);
            }
        } catch (Exception e) {
            AiAnalysisService.postResultNotification(
                    activity,
                    "旅記 AI 啟動失敗",
                    e.getMessage() != null ? e.getMessage() : "無法建立背景任務"
            );
        }
    }

    @JavascriptInterface
    public String consumePendingResults() {
        return PendingStore.consumeAll(activity);
    }

    @JavascriptInterface
    public void showNotification(String title, String body) {
        AiAnalysisService.postResultNotification(activity, title, body);
    }
}
