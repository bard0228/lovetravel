package com.bard0228.lovetravel;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public class WebAppBridge {
    private static final String[] OPENROUTER_MODELS = new String[]{
            "google/gemma-3-27b-it:free",
            "qwen/qwen2.5-vl-72b-instruct:free",
            "meta-llama/llama-3.2-11b-vision-instruct:free",
            "openrouter/free"
    };

    private final Activity activity;
    private final WebView webView;

    public WebAppBridge(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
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
    public void exportHtmlReport(String filename, String htmlContent) {
        try {
            String safeName = (filename == null || filename.trim().isEmpty())
                    ? "lovetravel_report.html"
                    : filename.replaceAll("[\\\\/:*?\"<>|]", "_");

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, "text/html");
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = activity.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri != null) {
                    try (OutputStream os = activity.getContentResolver().openOutputStream(uri)) {
                        if (os != null) {
                            os.write(htmlContent.getBytes(StandardCharsets.UTF_8));
                        }
                    }
                    activity.runOnUiThread(() ->
                            Toast.makeText(activity, "已匯出至下載資料夾：" + safeName, Toast.LENGTH_LONG).show()
                    );
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                    viewIntent.setDataAndType(uri, "text/html");
                    viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        activity.startActivity(Intent.createChooser(viewIntent, "開啟旅記報告"));
                    } catch (Exception ignored) {
                    }
                    return;
                }
            }

            File outFile = new File(activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(htmlContent.getBytes(StandardCharsets.UTF_8));
            }
            activity.runOnUiThread(() ->
                    Toast.makeText(activity, "已匯出：" + outFile.getAbsolutePath(), Toast.LENGTH_LONG).show()
            );
        } catch (Exception e) {
            activity.runOnUiThread(() ->
                    Toast.makeText(activity, "匯出失敗：" + e.getMessage(), Toast.LENGTH_LONG).show()
            );
        }
    }

    @JavascriptInterface
    public void testAiConnectionAsync(String configJson, String callbackName) {
        new Thread(() -> {
            String resultJson = testAiConnection(configJson);
            if (webView != null && callbackName != null && !callbackName.isEmpty()) {
                final String script = "window[" + JSONObject.quote(callbackName) + "] && window["
                        + JSONObject.quote(callbackName) + "](" + resultJson + ");";
                webView.post(() -> webView.evaluateJavascript(script, null));
            }
        }).start();
    }

    @JavascriptInterface
    public String testAiConnection(String configJson) {
        JSONArray results = new JSONArray();
        try {
            JSONObject cfg = new JSONObject(configJson);
            String geminiKey = cfg.optString("geminiApiKey", "").trim();
            String geminiModel = cfg.optString("geminiModel", "gemini-2.5-flash").trim();
            if (geminiModel.isEmpty()) geminiModel = "gemini-2.5-flash";
            String thinkingLevel = AiAnalysisService.resolveThinkingLevel(cfg, geminiModel);
            String openRouterKey = cfg.optString("openRouterApiKey", "").trim();

            if (!geminiKey.isEmpty()) {
                results.put(runGeminiTest(geminiKey, geminiModel, thinkingLevel));
            }
            if (!openRouterKey.isEmpty()) {
                results.put(runOpenRouterTest(openRouterKey));
            }
        } catch (Exception e) {
            try {
                results.put(new JSONObject()
                        .put("ok", false)
                        .put("provider", "gemini")
                        .put("model", "")
                        .put("latencyMs", 0)
                        .put("message", "設定格式錯誤：" + e.getMessage()));
            } catch (Exception ignored) {
            }
        }
        return results.toString();
    }

    private JSONObject runGeminiTest(String apiKey, String model, String thinkingLevel) throws Exception {
        long start = System.currentTimeMillis();
        String encModel = URLEncoder.encode(model, "UTF-8");
        String encKey = URLEncoder.encode(apiKey, "UTF-8");
        String vertex = "https://aiplatform.googleapis.com/v1/publishers/google/models/" + encModel + ":generateContent?key=" + encKey;
        String studio = "https://generativelanguage.googleapis.com/v1beta/models/" + encModel + ":generateContent?key=" + encKey;
        String[] endpoints = apiKey.startsWith("AQ.") ? new String[]{vertex, studio} : new String[]{studio, vertex};
        String effectiveLevel = AiAnalysisService.clampThinkingTier(model, thinkingLevel);

        HttpResult lastRes = new HttpResult(0, "網路異常");
        for (String endpoint : endpoints) {
            HttpResult res = postGeminiTest(endpoint, effectiveLevel, true);
            if (res.code == 400) {
                res = postGeminiTest(endpoint, effectiveLevel, false);
            }
            if (res.code >= 200 && res.code < 300) {
                long latency = System.currentTimeMillis() - start;
                return new JSONObject()
                        .put("ok", true)
                        .put("provider", "gemini")
                        .put("model", model)
                        .put("latencyMs", latency)
                        .put("message", "Gemini 連線成功（" + model + "・" + effectiveLevel.toUpperCase(Locale.US) + "・" + latency + "ms）");
            }
            lastRes = res;
        }
        long latency = System.currentTimeMillis() - start;
        return new JSONObject()
                .put("ok", false)
                .put("provider", "gemini")
                .put("model", model)
                .put("latencyMs", latency)
                .put("message", "Gemini 連線失敗 (" + lastRes.code + ")：" + extractErr(lastRes.body));
    }

    private HttpResult postGeminiTest(String endpoint, String thinkingLevel, boolean withThinking) {
        try {
            JSONObject genCfg = new JSONObject().put("maxOutputTokens", 16);
            if (withThinking && thinkingLevel != null && !thinkingLevel.isEmpty()) {
                genCfg.put("thinkingConfig", new JSONObject().put("thinkingLevel", thinkingLevel));
            }
            JSONObject body = new JSONObject()
                    .put("contents", new JSONArray().put(
                            new JSONObject().put("role", "user").put("parts",
                                    new JSONArray().put(new JSONObject().put("text", "Reply OK")))))
                    .put("generationConfig", genCfg);
            return postJson(endpoint, body.toString(), null);
        } catch (Exception e) {
            return new HttpResult(0, e.getMessage() != null ? e.getMessage() : "網路異常");
        }
    }

    private JSONObject runOpenRouterTest(String apiKey) throws Exception {
        long start = System.currentTimeMillis();
        String lastErr = "無法連線";
        for (String model : OPENROUTER_MODELS) {
            JSONObject body = new JSONObject()
                    .put("model", model)
                    .put("max_tokens", 16)
                    .put("messages", new JSONArray().put(
                            new JSONObject().put("role", "user").put("content", "Reply OK")));
            HttpResult res = postJson("https://openrouter.ai/api/v1/chat/completions", body.toString(), apiKey);
            long latency = System.currentTimeMillis() - start;
            if (res.code >= 200 && res.code < 300) {
                return new JSONObject()
                        .put("ok", true)
                        .put("provider", "openrouter")
                        .put("model", model)
                        .put("latencyMs", latency)
                        .put("message", "OpenRouter 連線成功（" + model + "・" + latency + "ms）");
            }
            lastErr = "(" + res.code + ") " + extractErr(res.body);
            if (res.code == 401 || res.code == 403) break;
        }
        return new JSONObject()
                .put("ok", false)
                .put("provider", "openrouter")
                .put("model", OPENROUTER_MODELS[0])
                .put("latencyMs", System.currentTimeMillis() - start)
                .put("message", "OpenRouter 連線失敗：" + lastErr);
    }

    private HttpResult postJson(String urlStr, String jsonBody, String bearerToken) {
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            if (bearerToken != null) {
                conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
                conn.setRequestProperty("HTTP-Referer", "https://bard0228.github.io/lovetravel/");
                conn.setRequestProperty("X-Title", "LoveTravel Ledger");
            }
            try (OutputStream os = conn.getOutputStream()) {
                os.write(jsonBody.getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
            StringBuilder sb = new StringBuilder();
            if (is != null) {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
            }
            return new HttpResult(code, sb.toString());
        } catch (Exception e) {
            return new HttpResult(0, e.getMessage() != null ? e.getMessage() : "網路異常");
        }
    }

    private static String extractErr(String raw) {
        try {
            JSONObject obj = new JSONObject(raw);
            if (obj.has("error")) {
                JSONObject err = obj.optJSONObject("error");
                if (err != null && err.has("message")) {
                    String m = err.getString("message");
                    return m.substring(0, Math.min(140, m.length()));
                }
            }
        } catch (Exception ignored) {
        }
        return raw.length() > 140 ? raw.substring(0, 140) : raw;
    }

    private static final class HttpResult {
        final int code;
        final String body;
        HttpResult(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }

    @JavascriptInterface
    public void startBackgroundAnalysis(String payloadJson) {
        try {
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
