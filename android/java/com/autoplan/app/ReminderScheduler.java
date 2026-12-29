package com.autoplan.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

public final class ReminderScheduler {
    private static final String PREFS = "autoplan";
    private static final String KEY_REMINDERS = "reminders";
    private static final String KEY_COUNT = "reminder_count";
    private static final int BASE_CODE = 3000;
    private static final int MAX_REMINDERS = 80;

    private ReminderScheduler() {}

    public static synchronized void update(Context ctx, String json) {
        try {
            cancelAll(ctx);
            JSONArray arr = new JSONArray(json == null ? "[]" : json);
            JSONArray kept = new JSONArray();
            int count = 0;
            long now = System.currentTimeMillis();
            for (int i = 0; i < arr.length() && count < MAX_REMINDERS; i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                long time = o.optLong("time", 0);
                if (time <= now + 500) continue;
                String title = o.optString("title", "日程提醒");
                String body = o.optString("body", "");
                String id = o.optString("id", String.valueOf(i));
                schedule(ctx, BASE_CODE + count, time, title, body, id);
                JSONObject k = new JSONObject();
                k.put("time", time);
                k.put("title", title);
                k.put("body", body);
                k.put("id", id);
                kept.put(k);
                count++;
            }
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_REMINDERS, kept.toString()).putInt(KEY_COUNT, count).commit();
        } catch (Exception e) {
            // ignore
        }
    }

    public static synchronized void reschedule(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String saved = prefs.getString(KEY_REMINDERS, "[]");
        cancelAll(ctx);
        try {
            JSONArray arr = new JSONArray(saved);
            int count = 0;
            long now = System.currentTimeMillis();
            for (int i = 0; i < arr.length() && count < MAX_REMINDERS; i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                long time = o.optLong("time", 0);
                if (time <= now + 500) continue;
                schedule(ctx, BASE_CODE + count, time, o.optString("title", "日程提醒"),
                        o.optString("body", ""), o.optString("id", ""));
                count++;
            }
            prefs.edit().putInt(KEY_COUNT, count).apply();
        } catch (Exception e) {
            // ignore
        }
    }

    private static void cancelAll(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        int count = Math.min(prefs.getInt(KEY_COUNT, 0), MAX_REMINDERS);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        for (int i = 0; i < count; i++) {
            Intent intent = new Intent(ctx, ReminderReceiver.class);
            intent.setAction("com.autoplan.app.REMINDER");
            PendingIntent pi = PendingIntent.getBroadcast(ctx, BASE_CODE + i, intent,
                    PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
            if (pi != null) {
                if (am != null) am.cancel(pi);
                pi.cancel();
            }
        }
        prefs.edit().putInt(KEY_COUNT, 0).apply();
    }

    private static void schedule(Context ctx, int code, long time, String title, String body, String id) {
        Intent intent = new Intent(ctx, ReminderReceiver.class);
        intent.setAction("com.autoplan.app.REMINDER");
        intent.putExtra("time", time);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        intent.putExtra("id", id);
        intent.putExtra("code", code);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, code, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
        if (Build.VERSION.SDK_INT >= 23) {
            if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, pi);
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, pi);
        } else {
            if (exact) am.setExact(AlarmManager.RTC_WAKEUP, time, pi);
            else am.set(AlarmManager.RTC_WAKEUP, time, pi);
        }
    }
}
