package com.bard0228.lovetravel;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

public final class PendingStore {
    private static final String PREFS = "lovetravel_pending_store";
    private static final String KEY_EXPENSES = "pending_expenses";
    private static final String KEY_FAILED = "pending_failed_drafts";

    private PendingStore() {}

    public static synchronized void appendExpenses(Context ctx, JSONArray newExpenses) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONArray existing = new JSONArray(sp.getString(KEY_EXPENSES, "[]"));
            for (int i = 0; i < newExpenses.length(); i++) {
                existing.put(newExpenses.get(i));
            }
            sp.edit().putString(KEY_EXPENSES, existing.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    public static synchronized void appendFailedDraft(Context ctx, JSONObject draft) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONArray existing = new JSONArray(sp.getString(KEY_FAILED, "[]"));
            existing.put(draft);
            sp.edit().putString(KEY_FAILED, existing.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    public static synchronized String consumeAll(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String expStr = sp.getString(KEY_EXPENSES, "[]");
        String failStr = sp.getString(KEY_FAILED, "[]");
        sp.edit().remove(KEY_EXPENSES).remove(KEY_FAILED).apply();
        try {
            JSONObject out = new JSONObject();
            out.put("expenses", new JSONArray(expStr));
            out.put("failedDrafts", new JSONArray(failStr));
            return out.toString();
        } catch (Exception e) {
            return "{\"expenses\":[],\"failedDrafts\":[]}";
        }
    }
}
