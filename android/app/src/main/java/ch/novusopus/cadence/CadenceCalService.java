package ch.novusopus.cadence;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Serves the calendar widget's rows for whichever face it's on (read from the
 * adapter intent). Today → one row per timed thing; Week → seven day rows;
 * Month → six week strips of seven day cells. Reads the plaintext "cal"
 * snapshot only (see CadenceCalWidgetProvider).
 */
public class CadenceCalService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        String mode = intent.getStringExtra("cadence.mode");
        if (mode == null) mode = CadenceCalWidgetProvider.modeFor(getApplicationContext(), id);
        return new Factory(getApplicationContext(), mode);
    }

    private static final int INK = 0xFFECE8E1, MUTED = 0xFF9A94A3, BRASS = 0xFFE0A458, FAINT = 0xFF615D6B;

    private static int color(String hex, int fallback) {
        if (hex == null || hex.isEmpty()) return fallback;
        try { return Color.parseColor(hex); } catch (Exception e) { return fallback; }
    }

    private static class Factory implements RemoteViewsFactory {
        private final Context ctx;
        private final String mode;
        private JSONArray day = new JSONArray();
        private JSONArray week = new JSONArray();
        private JSONArray month = new JSONArray();

        private final int[] cellDay = { R.id.c0_day, R.id.c1_day, R.id.c2_day, R.id.c3_day, R.id.c4_day, R.id.c5_day, R.id.c6_day };
        private final int[] cellDot = { R.id.c0_dot, R.id.c1_dot, R.id.c2_dot, R.id.c3_dot, R.id.c4_dot, R.id.c5_dot, R.id.c6_dot };
        private final int[] wkDot = { R.id.wk_d0, R.id.wk_d1, R.id.wk_d2, R.id.wk_d3 };

        Factory(Context ctx, String mode) { this.ctx = ctx; this.mode = mode; }

        @Override public void onCreate() { }

        @Override
        public void onDataSetChanged() {
            day = new JSONArray(); week = new JSONArray(); month = new JSONArray();
            String raw = ctx.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
                .getString(WidgetBridgePlugin.KEY_CAL, null);
            if (raw == null) return;
            try {
                JSONObject s = new JSONObject(raw);
                day = s.optJSONArray("day") != null ? s.optJSONArray("day") : new JSONArray();
                week = s.optJSONArray("week") != null ? s.optJSONArray("week") : new JSONArray();
                month = s.optJSONArray("month") != null ? s.optJSONArray("month") : new JSONArray();
            } catch (Exception ignored) { /* empty faces */ }
        }

        @Override
        public int getCount() {
            if ("week".equals(mode)) return Math.min(7, week.length());
            if ("month".equals(mode)) return month.length() >= 42 ? 6 : 0;
            return day.length();
        }

        @Override
        public RemoteViews getViewAt(int pos) {
            if ("week".equals(mode)) return weekRow(pos);
            if ("month".equals(mode)) return monthRow(pos);
            return todayRow(pos);
        }

        private RemoteViews todayRow(int pos) {
            RemoteViews r = new RemoteViews(ctx.getPackageName(), R.layout.cal_row_today);
            JSONObject o = day.optJSONObject(pos);
            if (o == null) return r;
            r.setInt(R.id.row_bar, "setBackgroundColor", color(o.optString("color", null), MUTED));
            r.setTextViewText(R.id.row_time, o.optString("time", ""));
            r.setTextViewText(R.id.row_title, o.optString("title", ""));
            r.setOnClickFillInIntent(R.id.row_title, new Intent());
            return r;
        }

        private RemoteViews weekRow(int pos) {
            RemoteViews r = new RemoteViews(ctx.getPackageName(), R.layout.cal_row_week);
            JSONObject o = week.optJSONObject(pos);
            if (o == null) return r;
            boolean today = o.optBoolean("today", false);
            r.setTextViewText(R.id.wk_dow, o.optString("dow", ""));
            r.setTextViewText(R.id.wk_day, String.valueOf(o.optInt("day", 0)));
            r.setTextColor(R.id.wk_day, today ? BRASS : INK);
            JSONArray colors = o.optJSONArray("colors");
            int shown = colors == null ? 0 : Math.min(colors.length(), wkDot.length);
            for (int i = 0; i < wkDot.length; i++) {
                if (i < shown) {
                    r.setViewVisibility(wkDot[i], View.VISIBLE);
                    r.setInt(wkDot[i], "setColorFilter", color(colors.optString(i, null), MUTED));
                } else {
                    r.setViewVisibility(wkDot[i], View.GONE);
                }
            }
            int count = o.optInt("count", 0);
            r.setTextViewText(R.id.wk_more, count > shown ? "+" + (count - shown) : "");
            return r;
        }

        private RemoteViews monthRow(int week) {
            RemoteViews r = new RemoteViews(ctx.getPackageName(), R.layout.cal_row_month);
            for (int j = 0; j < 7; j++) {
                JSONObject c = month.optJSONObject(week * 7 + j);
                if (c == null) { r.setTextViewText(cellDay[j], ""); r.setViewVisibility(cellDot[j], View.INVISIBLE); continue; }
                boolean out = c.optBoolean("out", false);
                boolean today = c.optBoolean("today", false);
                r.setTextViewText(cellDay[j], String.valueOf(c.optInt("day", 0)));
                r.setTextColor(cellDay[j], today ? BRASS : out ? FAINT : INK);
                int count = c.optInt("count", 0);
                if (count > 0) {
                    r.setViewVisibility(cellDot[j], View.VISIBLE);
                    r.setInt(cellDot[j], "setColorFilter", color(c.optString("color", null), MUTED));
                } else {
                    r.setViewVisibility(cellDot[j], View.INVISIBLE);
                }
            }
            return r;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 3; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
        @Override public void onDestroy() { }
    }
}
