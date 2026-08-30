package ch.novusopus.cadence;

import android.content.Context;
import android.content.Intent;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StrikethroughSpan;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Serves the widget's task rows. The factory reads the plaintext snapshot the
 * app wrote (see WidgetBridgePlugin) — one row per task: the done/undone
 * glyph, the title (struck and dimmed when done), and the badge the in-app
 * plan row wears (the Ivy position, or the 1-3-5 slot letter).
 */
public class CadenceWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new SnapshotFactory(getApplicationContext());
    }

    private static class Row {
        final String id;
        final String title;
        final boolean done;
        final String badge;

        Row(String id, String title, boolean done, String badge) {
            this.id = id;
            this.title = title;
            this.done = done;
            this.badge = badge;
        }
    }

    private static class SnapshotFactory implements RemoteViewsFactory {

        private final Context context;
        private final List<Row> rows = new ArrayList<>();

        SnapshotFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() { }

        @Override
        public void onDataSetChanged() {
            // Runs on first bind and after every notifyAppWidgetViewDataChanged,
            // off the UI thread — the one right place to (re)read the snapshot.
            rows.clear();
            String raw = context
                .getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
                .getString(WidgetBridgePlugin.KEY_TODAY, null);
            if (raw == null) return;
            try {
                JSONArray tasks = new JSONObject(raw).optJSONArray("tasks");
                if (tasks == null) return;
                for (int i = 0; i < tasks.length(); i++) {
                    JSONObject task = tasks.getJSONObject(i);
                    rows.add(new Row(
                        task.optString("id", ""),
                        task.optString("title", ""),
                        task.optBoolean("done", false),
                        task.optString("badge", "")));
                }
            } catch (Exception ignored) {
                rows.clear(); // a malformed snapshot renders as the empty state
            }
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= rows.size()) return null;
            Row row = rows.get(position);
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.cadence_widget_row);

            views.setImageViewResource(R.id.row_tick,
                row.done ? R.drawable.widget_tick_done : R.drawable.widget_tick_open);

            CharSequence title = row.title;
            if (row.done) {
                // Spannables survive the trip to the launcher process, so the
                // strike-through needs no second layout.
                SpannableString struck = new SpannableString(row.title);
                struck.setSpan(new StrikethroughSpan(), 0, struck.length(),
                    Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                title = struck;
            }
            views.setTextViewText(R.id.row_title, title);
            views.setTextColor(R.id.row_title, ContextCompat.getColor(context,
                row.done ? R.color.widget_muted : R.color.widget_ink));
            views.setTextViewText(R.id.row_badge, row.badge);
            views.setTextColor(R.id.row_badge, ContextCompat.getColor(context,
                row.done ? R.color.widget_muted : R.color.widget_brass));

            // Both regions fire the provider's ONE broadcast template; the
            // extras say what a tap means. The check glyph's zone toggles —
            // it sits on top of the row, so its fill-in wins inside its
            // bounds and a tick does NOT also open the app. Everywhere else
            // on the row keeps the stage-1 meaning: open the app. Extras
            // only — a fill-in must leave action/data/component to the
            // template.
            views.setOnClickFillInIntent(R.id.widget_row, new Intent()
                .putExtra(CadenceWidgetTapReceiver.EXTRA_KIND, CadenceWidgetTapReceiver.KIND_OPEN));
            views.setOnClickFillInIntent(R.id.row_tick_zone, new Intent()
                .putExtra(CadenceWidgetTapReceiver.EXTRA_KIND, CadenceWidgetTapReceiver.KIND_TOGGLE)
                .putExtra(CadenceWidgetTapReceiver.EXTRA_TASK_ID, row.id));
            return views;
        }

        @Override
        public int getCount() {
            return rows.size();
        }

        @Override
        public RemoteViews getLoadingView() {
            return null; // the default spinner row is fine for the odd rebind
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }

        @Override
        public void onDestroy() {
            rows.clear();
        }
    }
}
