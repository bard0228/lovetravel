package com.bard0228.lovetravel;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class AiAnalysisService extends Service {
    public static final String EXTRA_JOB_FILE = "extra_job_file";
    private static final String CHANNEL_PROGRESS = "lovetravel_ai_progress";
    private static final String CHANNEL_RESULT = "lovetravel_ai_result";
    private static final int NOTIF_PROGRESS_ID = 3001;

    private static final String[] OPENROUTER_MODELS = new String[]{
            "google/gemma-3-27b-it:free",
            "qwen/qwen2.5-vl-72b-instruct:free",
            "meta-llama/llama-3.2-11b-vision-instruct:free",
            "openrouter/free"
    };

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureChannels(this);
        Notification fg = new Notification.Builder(this, CHANNEL_PROGRESS)
                .setSmallIcon(R.drawable.ic_money_bag)
                .setContentTitle("旅記 AI 分析中")
                .setContentText("正在背景辨識收據與消費資訊...")
                .setOngoing(true)
                .build();
        startForeground(NOTIF_PROGRESS_ID, fg);

        String jobPath = intent != null ? intent.getStringExtra(EXTRA_JOB_FILE) : null;
        executor.execute(() -> {
            try {
                if (jobPath != null) {
                    processJobFile(new File(jobPath));
                }
            } finally {
                stopForeground(STOP_FOREGROUND_REMOVE);
                stopSelf(startId);
            }
        });
        return START_NOT_STICKY;
    }

    private void processJobFile(File jobFile) {
        String raw = "";
        try {
            try (FileInputStream fis = new FileInputStream(jobFile)) {
                raw = readAll(fis);
            }
            // noinspection ResultOfMethodCallIgnored
            jobFile.delete();

            JSONObject job = new JSONObject(raw);
            String draftId = job.optString("draftId", "draft_" + System.currentTimeMillis());
            String tripId = job.optString("tripId", "");
            String defaultCurrency = job.optString("defaultCurrency", "JPY");
            boolean singleMode = job.optBoolean("singleMode", false);
            String existingCoords = job.optString("coordinates", "");
            JSONArray images = job.optJSONArray("images");
            JSONObject aiConfig = job.optJSONObject("aiConfig");
            JSONObject rates = job.optJSONObject("rates");

            if (images == null || images.length() == 0 || aiConfig == null) {
                throw new IllegalArgumentException("缺少照片或 AI 設定");
            }

            String prompt = buildPrompt(defaultCurrency, getTaipeiDate(), singleMode, existingCoords, images.length());
            String aiJsonText = callAiWithFallback(aiConfig, images, prompt);
            JSONObject parsed = parseJsonObject(aiJsonText);

            JSONArray builtExpenses = buildExpenseItems(parsed, tripId, defaultCurrency, singleMode, existingCoords, images, rates);
            PendingStore.appendExpenses(this, builtExpenses);

            String summary = parsed.optString("summary", "已自動記帳 " + builtExpenses.length() + " 筆消費");
            postResultNotification(this, "旅記 AI 記帳完成", summary);
        } catch (Exception e) {
            String errMsg = e.getMessage() != null ? e.getMessage() : "分析過程發生未知錯誤";
            try {
                JSONObject job = raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
                JSONObject failed = new JSONObject();
                failed.put("id", job.optString("draftId", "draft_" + System.currentTimeMillis()));
                failed.put("tripId", job.optString("tripId", ""));
                failed.put("images", job.optJSONArray("images") != null ? job.optJSONArray("images") : new JSONArray());
                failed.put("coordinates", job.optString("coordinates", ""));
                failed.put("singleMode", job.optBoolean("singleMode", false));
                failed.put("status", "failed");
                failed.put("errorMessage", errMsg);
                failed.put("createdAt", System.currentTimeMillis());
                PendingStore.appendFailedDraft(this, failed);
            } catch (Exception ignored) {
            }
            postResultNotification(this, "旅記 AI 辨識失敗", "已保留照片草稿，開啟 App 可重試：" + errMsg);
        }
    }

    private static final String[] THINKING_TIERS = {"minimal", "low", "medium", "high", "xhigh"};

    private static int tierIndex(String tier) {
        for (int i = 0; i < THINKING_TIERS.length; i++) {
            if (THINKING_TIERS[i].equals(tier)) return i;
        }
        return -1;
    }

    private static String mapLegacyModeToTier(String mode) {
        if ("fast".equals(mode)) return "minimal";
        if ("hard".equals(mode)) return "high";
        return "medium";
    }

    private static String[] getSupportedTiersForModel(String normalizedModel) {
        if (normalizedModel.startsWith("gemini-helium")) {
            return new String[]{"minimal", "low", "medium", "high", "xhigh"};
        }
        if (normalizedModel.startsWith("gemini-3.8-flash") || normalizedModel.startsWith("gemini-4-hydrogen")) {
            return new String[]{"low", "medium", "high"};
        }
        return null;
    }

    public static String clampThinkingTier(String model, String desiredTier) {
        String normModel = model == null ? "" : model.trim().toLowerCase(Locale.US);
        String normTier = desiredTier == null ? "" : desiredTier.trim().toLowerCase(Locale.US);
        if (normTier.isEmpty()) normTier = "medium";

        String[] supported = getSupportedTiersForModel(normModel);
        if (supported == null) {
            return normTier;
        }
        int desiredIdx = tierIndex(normTier);
        if (desiredIdx < 0) {
            return normTier;
        }
        for (String s : supported) {
            if (s.equals(normTier)) return normTier;
        }
        String bestTier = supported[0];
        int bestDist = Math.abs(tierIndex(bestTier) - desiredIdx);
        for (int i = 1; i < supported.length; i++) {
            String candidate = supported[i];
            int dist = Math.abs(tierIndex(candidate) - desiredIdx);
            // 距離相等時採降檔優先（supported 由低到高排列）
            if (dist < bestDist) {
                bestDist = dist;
                bestTier = candidate;
            }
        }
        return bestTier;
    }

    public static String resolveThinkingLevel(JSONObject aiConfig, String model) {
        String desired = aiConfig.optString("geminiDesiredThinkingTier", "").trim();
        if (desired.isEmpty()) {
            desired = aiConfig.optString("geminiThinkingLevel", "").trim();
        }
        if (desired.isEmpty()) {
            desired = mapLegacyModeToTier(aiConfig.optString("geminiThinkingMode", "balance"));
        }
        return clampThinkingTier(model, desired);
    }

    private String callAiWithFallback(JSONObject aiConfig, JSONArray images, String prompt) throws Exception {
        String geminiKey = aiConfig.optString("geminiApiKey", "").trim();
        String geminiModel = aiConfig.optString("geminiModel", "gemini-2.5-flash").trim();
        String thinkingLevel = resolveThinkingLevel(aiConfig, geminiModel);
        String openRouterKey = aiConfig.optString("openRouterApiKey", "").trim();
        String preferred = aiConfig.optString("preferredProvider", "gemini");

        boolean geminiFirst = !"openrouter".equals(preferred);
        StringBuilder errs = new StringBuilder();

        for (int pass = 0; pass < 2; pass++) {
            boolean useGemini = (pass == 0) == geminiFirst;
            if (useGemini && !geminiKey.isEmpty()) {
                try {
                    return callGemini(geminiKey, geminiModel, thinkingLevel, images, prompt);
                } catch (Exception e) {
                    errs.append("Gemini: ").append(e.getMessage()).append(" | ");
                }
            } else if (!useGemini && !openRouterKey.isEmpty()) {
                try {
                    return callOpenRouter(openRouterKey, images, prompt);
                } catch (Exception e) {
                    errs.append("OpenRouter: ").append(e.getMessage()).append(" | ");
                }
            }
        }
        throw new Exception(errs.length() > 0 ? errs.toString() : "尚未設定 API 金鑰");
    }

    private String callGemini(
            String apiKey,
            String model,
            String thinkingLevel,
            JSONArray images,
            String prompt
    ) throws Exception {
        String encModel = URLEncoder.encode(model, "UTF-8");
        String encKey = URLEncoder.encode(apiKey, "UTF-8");
        String vertex = "https://aiplatform.googleapis.com/v1/publishers/google/models/" + encModel + ":generateContent?key=" + encKey;
        String studio = "https://generativelanguage.googleapis.com/v1beta/models/" + encModel + ":generateContent?key=" + encKey;
        String[] endpoints = apiKey.startsWith("AQ.") ? new String[]{vertex, studio} : new String[]{studio, vertex};

        JSONArray parts = new JSONArray();
        parts.put(new JSONObject().put("text", prompt));
        for (int i = 0; i < images.length(); i++) {
            String dataUrl = images.getJSONObject(i).optString("dataUrl", "");
            if (dataUrl.isEmpty()) continue;
            String mime = "image/jpeg";
            String b64 = dataUrl;
            int comma = dataUrl.indexOf(',');
            if (dataUrl.startsWith("data:") && comma > 0) {
                int semi = dataUrl.indexOf(';');
                if (semi > 5 && semi < comma) mime = dataUrl.substring(5, semi);
                b64 = dataUrl.substring(comma + 1);
            }
            parts.put(new JSONObject().put("inlineData", new JSONObject().put("mimeType", mime).put("data", b64)));
        }

        String effectiveLevel = clampThinkingTier(model, thinkingLevel);
        Exception lastEx = null;
        for (String endpoint : endpoints) {
            try {
                String resp = postGemini(endpoint, parts, effectiveLevel, true);
                if (resp == null) {
                    resp = postGemini(endpoint, parts, effectiveLevel, false);
                }
                JSONObject root = new JSONObject(resp);
                JSONArray outParts = root.getJSONArray("candidates").getJSONObject(0).getJSONObject("content").getJSONArray("parts");
                StringBuilder sb = new StringBuilder();
                for (int i = 0; i < outParts.length(); i++) {
                    sb.append(outParts.getJSONObject(i).optString("text", ""));
                }
                return sb.toString();
            } catch (Exception e) {
                lastEx = e;
            }
        }
        throw lastEx != null ? lastEx : new Exception("Gemini 連線失敗");
    }

    private String postGemini(String endpoint, JSONArray parts, String thinkingLevel, boolean withThinking) throws Exception {
        JSONObject genCfg = new JSONObject();
        double temp = ("high".equals(thinkingLevel) || "xhigh".equals(thinkingLevel)) ? 0.2 : 0.1;
        genCfg.put("temperature", temp);
        genCfg.put("responseMimeType", "application/json");
        if (withThinking && thinkingLevel != null && !thinkingLevel.isEmpty()) {
            genCfg.put("thinkingConfig", new JSONObject().put("thinkingLevel", thinkingLevel));
        }
        JSONObject body = new JSONObject();
        body.put("contents", new JSONArray().put(new JSONObject().put("role", "user").put("parts", parts)));
        body.put("generationConfig", genCfg);

        HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(60000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        try (OutputStream os = conn.getOutputStream()) {
            os.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = conn.getResponseCode();
        InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
        String text = is != null ? readAll(is) : "";
        if (code == 400 && withThinking && text.toLowerCase(Locale.US).contains("thinking")) {
            return null;
        }
        if (code < 200 || code >= 300) {
            throw new Exception("HTTP " + code + " " + text.substring(0, Math.min(120, text.length())));
        }
        return text;
    }

    private String callOpenRouter(String apiKey, JSONArray images, String prompt) throws Exception {
        JSONArray content = new JSONArray();
        content.put(new JSONObject().put("type", "text").put("text", prompt));
        for (int i = 0; i < images.length(); i++) {
            String dataUrl = images.getJSONObject(i).optString("dataUrl", "");
            if (dataUrl.isEmpty()) continue;
            content.put(new JSONObject()
                    .put("type", "image_url")
                    .put("image_url", new JSONObject().put("url", dataUrl)));
        }

        String lastErr = "OpenRouter 免費模型暫時無法使用";
        for (String model : OPENROUTER_MODELS) {
            try {
                JSONObject body = new JSONObject();
                body.put("model", model);
                body.put("messages", new JSONArray().put(new JSONObject().put("role", "user").put("content", content)));

                HttpURLConnection conn = (HttpURLConnection) new URL("https://openrouter.ai/api/v1/chat/completions").openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("Authorization", "Bearer " + apiKey);
                conn.setRequestProperty("HTTP-Referer", "https://bard0228.github.io/lovetravel/");
                conn.setRequestProperty("X-Title", "LoveTravel Ledger");
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
                int code = conn.getResponseCode();
                InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
                String text = is != null ? readAll(is) : "";
                if (code >= 200 && code < 300) {
                    JSONObject root = new JSONObject(text);
                    return root.getJSONArray("choices").getJSONObject(0).getJSONObject("message").getString("content");
                }
                lastErr = model + " HTTP " + code;
                if (code == 401 || code == 403) break;
            } catch (Exception e) {
                lastErr = e.getMessage();
            }
        }
        throw new Exception(lastErr);
    }

    private JSONArray buildExpenseItems(
            JSONObject parsed,
            String tripId,
            String defaultCurrency,
            boolean singleMode,
            String existingCoords,
            JSONArray images,
            JSONObject rates
    ) throws Exception {
        JSONArray rawItems = parsed.optJSONArray("items");
        if (rawItems == null || rawItems.length() == 0) {
            throw new Exception("AI 未辨識出有效品項");
        }
        JSONArray imageTypes = parsed.optJSONArray("imageTypes");
        JSONArray taggedImages = new JSONArray();
        for (int i = 0; i < images.length(); i++) {
            JSONObject img = new JSONObject(images.getJSONObject(i).toString());
            String t = (imageTypes != null && i < imageTypes.length()) ? imageTypes.optString(i, "item") : "item";
            img.put("typeHint", "receipt".equals(t) ? "receipt" : "item");
            taggedImages.put(img);
        }

        String coords = !existingCoords.isEmpty() ? existingCoords : parsed.optString("inferredCoordinates", "");
        String summary = parsed.optString("summary", "");
        long now = System.currentTimeMillis();
        String today = getTaipeiDate();
        JSONArray out = new JSONArray();

        if (singleMode) {
            JSONObject first = rawItems.getJSONObject(0);
            double total = 0;
            for (int i = 0; i < rawItems.length(); i++) {
                total += rawItems.getJSONObject(i).optDouble("originalAmount", 0);
            }
            String curr = first.optString("originalCurrency", defaultCurrency);
            double rate = rates != null ? rates.optDouble(curr, 1.0) : 1.0;
            JSONObject exp = new JSONObject();
            exp.put("id", "exp_" + now + "_0");
            exp.put("tripId", tripId);
            exp.put("title", rawItems.length() == 1
                    ? first.optString("title", "旅遊消費")
                    : first.optString("merchant", first.optString("title", "旅遊消費")) + " 等 " + rawItems.length() + " 項");
            exp.put("category", first.optString("category", "其他"));
            exp.put("originalAmount", total);
            exp.put("originalCurrency", curr);
            exp.put("exchangeRate", rate);
            exp.put("amountTwd", Math.round(total * rate));
            exp.put("date", first.optString("date", today));
            if (!first.optString("time", "").isEmpty()) exp.put("time", first.optString("time"));
            if (!first.optString("merchant", "").isEmpty()) exp.put("merchant", first.optString("merchant"));
            exp.put("paymentMethod", first.optString("paymentMethod", "信用卡"));
            if (!coords.isEmpty()) exp.put("coordinates", coords);
            exp.put("images", taggedImages);
            exp.put("aiAnalysisSummary", summary);
            exp.put("createdAt", now);
            out.put(exp);
            return out;
        }

        for (int i = 0; i < rawItems.length(); i++) {
            JSONObject line = rawItems.getJSONObject(i);
            String curr = line.optString("originalCurrency", defaultCurrency);
            double amt = line.optDouble("originalAmount", 0);
            double rate = rates != null ? rates.optDouble(curr, 1.0) : 1.0;
            JSONObject exp = new JSONObject();
            exp.put("id", "exp_" + now + "_" + i);
            exp.put("tripId", tripId);
            exp.put("title", line.optString("title", "未命名消費"));
            exp.put("category", line.optString("category", "其他"));
            exp.put("originalAmount", amt);
            exp.put("originalCurrency", curr);
            exp.put("exchangeRate", rate);
            exp.put("amountTwd", Math.round(amt * rate));
            exp.put("date", line.optString("date", today));
            if (!line.optString("time", "").isEmpty()) exp.put("time", line.optString("time"));
            if (!line.optString("merchant", "").isEmpty()) exp.put("merchant", line.optString("merchant"));
            exp.put("paymentMethod", line.optString("paymentMethod", "信用卡"));
            if (!coords.isEmpty()) exp.put("coordinates", coords);
            // 逐項拆帳：照片統一附在第 1 筆，避免重複佔用容量
            exp.put("images", i == 0 ? taggedImages : new JSONArray());
            if (i == 0 && !summary.isEmpty()) exp.put("aiAnalysisSummary", summary);
            exp.put("createdAt", now + i);
            out.put(exp);
        }
        return out;
    }

    private static JSONObject parseJsonObject(String raw) throws Exception {
        String s = raw.trim();
        int start = s.indexOf('{');
        int end = s.lastIndexOf('}');
        if (start >= 0 && end > start) {
            s = s.substring(start, end + 1);
        }
        return new JSONObject(s);
    }

    private static String buildPrompt(
            String defaultCurrency,
            String today,
            boolean singleMode,
            String existingCoords,
            int imageCount
    ) {
        String modeRule = singleMode
                ? "請將所有照片與商品彙總為單筆消費（items 長度為 1）。"
                : "請將收據每個獨立商品逐項拆成多筆消費（items 每項代表一個商品）。";
        String coordRule = existingCoords.isEmpty()
                ? "請依收據店名地址推估 WGS 84 經緯度（格式 \"lat, lng\"），無法判斷則留空。"
                : "已有座標 " + existingCoords + "，inferredCoordinates 留空。";
        return "你是旅遊記帳 AI。請分析附上的 " + imageCount + " 張圖片，只回傳純 JSON："
                + modeRule + coordRule
                + "預設幣別 " + defaultCurrency + "，預設日期 " + today
                + "。category 限用：機票、交通、住宿、吃喝、購物、其他；paymentMethod 限用：信用卡、現金、行動支付、其他。"
                + "格式：{\"items\":[{\"title\":\"\",\"category\":\"吃喝\",\"originalAmount\":0,\"originalCurrency\":\""
                + defaultCurrency + "\",\"merchant\":\"\",\"date\":\"" + today + "\",\"time\":\"\",\"paymentMethod\":\"信用卡\"}],"
                + "\"imageTypes\":[\"receipt\"],\"inferredCoordinates\":\"\",\"summary\":\"已自動記帳摘要\"}";
    }

    private static String getTaipeiDate() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("Asia/Taipei"));
        return sdf.format(new Date());
    }

    private static String readAll(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line).append('\n');
            }
        }
        return sb.toString();
    }

    private static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return;
            NotificationChannel prog = new NotificationChannel(
                    CHANNEL_PROGRESS, "旅記背景分析", NotificationManager.IMPORTANCE_LOW);
            NotificationChannel res = new NotificationChannel(
                    CHANNEL_RESULT, "旅記 AI 記帳結果", NotificationManager.IMPORTANCE_DEFAULT);
            nm.createNotificationChannel(prog);
            nm.createNotificationChannel(res);
        }
    }

    public static void postResultNotification(Context ctx, String title, String body) {
        ensureChannels(ctx);
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                ctx,
                (int) (System.currentTimeMillis() & 0xffff),
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification notif = new Notification.Builder(ctx, CHANNEL_RESULT)
                .setSmallIcon(R.drawable.ic_money_bag)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();
        nm.notify((int) (System.currentTimeMillis() & 0x7fffffff), notif);
    }
}
