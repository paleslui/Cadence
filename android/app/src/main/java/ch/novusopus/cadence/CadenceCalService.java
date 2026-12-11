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
 * Serves the calendar widget's rows for whichever face it's on. The face is NOT
 * carried in the adapter intent — it's read from prefs fresh on every
 * onDataSetChanged, so a header tap only needs to save the face and poke the
 * list (notifyAppWidgetViewDataChanged); the adapter intent stays stable and
 * the launcher never has to rebind, which is what made the old toggle stick.
 *
 *   Today → one row per timed thing (colour bar · time · title)
 *   Week  → seven day rows (weekday · day · colour bar · item titles)
 *   Month → six week strips of seven day cells (day number + one busy dot)
 *
 * Reads only the plaintext "cal" snapshot (see CadenceCalWidgetProvider).
 */
public class CadenceCalService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        return new Factory(getApplicationContext(), id);
    }

    private static final int INK = 0xFFECE8E1, MUTED = 0xFF9A94A3, BRASS = 0xFFE0A458, FAINT = 0xFF615D6B;

    private static int color(String hex, int fallback) {
        if (hex == null || hex.isEmpty()) return fallback;
        try { return Color.parseColor(hex); } catch (Exception e) { return fallback; }
    }

    private static class Factory implements RemoteViewsFactory {
        private final Context ctx;
        private final int widgetId;
        private String mode = CadenceCalWidgetProvider.DEFAULT_MODE;
        private JSONArray day = new JSONArray();
        private JSONArray week = new JSONArray();
        private JSONArray month = new JSONArray();

        private final int[] cellDay = { R.id.c0_day, R.id.c1_day, R.id.c2_day, R.id.c3_day, R.id.c4_day, R.id.c5_day, R.id.c6_day };
        private final int[] cellDot = { R.id.c0_dot, R.id.c1_dot, R.id.c2_dot, R.id.c3_dot, R.id.c4_dot, R.id.c5_dot, R.id.c6_dot };

        Factory(Context ctx, int widgetId) { this.ctx = ctx; this.widgetId = widgetId; }

        @Override public void onCreate() { }

        @Override
        public void onDataSetChanged() {
            mode = CadenceCalWidgetProvider.modeFor(ctx, widgetId);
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

            JSONArray titles = o.optJSONArray("titles");
            int n = titles == null ? 0 : titles.length();
            if (n == 0) {
                r.setViewVisibility(R.id.wk_bar, View.INVISIBLE);
                r.setTextViewText(R.id.wk_titles, "");
            } else {
                r.setViewVisibility(R.id.wk_bar, View.VISIBLE);
                r.setInt(R.id.wk_bar, "setBackgroundColor", color(titles.optJSONObject(0).optString("color", null), MUTED));
                StringBuilder sb = new StringBuilder();
                for (int i = 0; i < n; i++) {
                    if (i > 0) sb.append("  ·  ");
                    sb.append(titles.optJSONObject(i).optString("title", ""));
                }
                int count = o.optInt("count", n);
                if (count > n) sb.append("   +").append(count - n);
                r.setTextViewText(R.id.wk_titles, sb.toString());
            }
            r.setOnClickFillInIntent(R.id.wk_titles, new Intent());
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
