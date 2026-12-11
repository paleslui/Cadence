package ch.novusopus.cadence;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.Locale;

/**
 * The Cadence home-screen widget: today's plan, tickable (stage 2).
 *
 * It never touches real app data — Cadence's store is end-to-end encrypted and
 * this runs outside the app process, so it reads only the plaintext snapshot
 * the app writes into the {@link WidgetBridgePlugin#PREFS} SharedPreferences
 * (key "today"). The header (date label, done/total) is bound here; the task
 * rows come from {@link CadenceWidgetService}'s RemoteViewsFactory. Row taps
 * (both regions: the check glyph and the rest of the row) fire the broadcast
 * template bound here and land in {@link CadenceWidgetTapReceiver}.
 *
 * Updates arrive from four places: the OS's updatePeriodMillis tick (floored
 * at 30 min), the app's reloadWidget() broadcast after it rewrites the
 * snapshot, the tap receiver after it queues a toggle, and the usual
 * add-to-home-screen lifecycle. All of them repaint the header and poke the
 * row factory.
 */
public class CadenceWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int widgetId : widgetIds) {
            manager.updateAppWidget(widgetId, buildViews(context, widgetId));
        }
        // The launcher caches collection rows; without this poke a reload
        // would repaint the header but keep yesterday's list.
        manager.notifyAppWidgetViewDataChanged(widgetIds, R.id.widget_list);
    }

    @Override
    public void onDisabled(Context context) {
        clearIfNoneRemain(context);
    }

    /**
     * Erase the plaintext snapshot once NO Cadence widget of any kind is left
     * on a home screen — the checklist's last removal used to wipe it outright,
     * which would blank a calendar widget still placed. Checked across every
     * provider this package declares, so whichever one is removed last clears.
     */
    static void clearIfNoneRemain(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (AppWidgetProviderInfo info : manager.getInstalledProviders()) {
            if (!context.getPackageName().equals(info.provider.getPackageName())) continue;
            int[] ids = manager.getAppWidgetIds(info.provider);
            if (ids != null && ids.length > 0) return;   // one still placed — keep the snapshot
        }
        context.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .edit().clear().apply();
    }

    /**
     * Repaint every placed Cadence widget from the current snapshot — header
     * and rows. Used by the tap receiver after its optimistic patch; the same
     * work onUpdate does, minus needing a broadcast round-trip.
     */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, CadenceWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) {
            manager.updateAppWidget(id, buildViews(context, id));
        }
        manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
    }

    private static RemoteViews buildViews(Context context, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.cadence_widget);

        // Header straight from the snapshot. The label is the snapshot's OWN
        // date on purpose: if the app hasn't run since yesterday, the widget
        // honestly shows which day it's describing instead of a wrong "today".
        String label = null;
        int done = 0;
        int total = 0;
        String raw = context
            .getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .getString(WidgetBridgePlugin.KEY_TODAY, null);
        if (raw != null) {
            try {
                JSONObject snapshot = new JSONObject(raw);
                label = snapshot.optString("label", null);
                done = snapshot.optInt("done", 0);
                total = snapshot.optInt("total", 0);
            } catch (Exception ignored) {
                // A malformed snapshot renders as the empty state.
            }
        }
        views.setTextViewText(R.id.widget_label,
            label == null || label.isEmpty()
                ? context.getString(R.string.widget_label_fallback)
                : label.toUpperCase(Locale.ROOT));
        views.setTextViewText(R.id.widget_count, total > 0 ? done + " / " + total : "");

        // The whole widget opens the app — built like a launcher tap so the
        // singleTask activity resumes instead of restacking. A deep link to
        // the planner's Today tab would need an intent-extra bridge into the
        // JS side that doesn't exist yet; that belongs to stage 2.
        Intent launch = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER);
        PendingIntent open = PendingIntent.getActivity(
            context, 0, launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_root, open);

        // Rows get their own template (stage 2): a collection allows exactly
        // ONE PendingIntent template, and a template's target can't be changed
        // by a fill-in — so it can't be the activity intent above, or the
        // check glyph would open the app too. Instead every row tap broadcasts
        // to CadenceWidgetTapReceiver and the fill-in extras say which region
        // was hit: the glyph queues a toggle, anywhere else launches the app
        // from the receiver. MUTABLE is required or the launcher may not merge
        // the fill-in extras at all (pre-S mutability is the default and the
        // flag bit is ignored). The fill-ins carry only extras — action, data
        // and component stay the template's own.
        //
        // Platform limit, accepted since stage 1: blank space BELOW the last
        // row still belongs to the ListView, which consumes those taps
        // without firing anything — AdapterView behavior every collection
        // widget shares. Header and the empty state open the app directly.
        Intent tap = new Intent(context, CadenceWidgetTapReceiver.class)
            .setAction(CadenceWidgetTapReceiver.ACTION_ROW_TAP);
        PendingIntent rowTap = PendingIntent.getBroadcast(
            context, 1, tap,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
        views.setPendingIntentTemplate(R.id.widget_list, rowTap);

        Intent adapter = new Intent(context, CadenceWidgetService.class);
        adapter.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        // Embed the extras in the data URI: intents that differ only in
        // extras are deduplicated when the launcher binds adapters.
        adapter.setData(Uri.parse(adapter.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_list, adapter);
        views.setEmptyView(R.id.widget_list, R.id.widget_empty);

        return views;
    }
}
