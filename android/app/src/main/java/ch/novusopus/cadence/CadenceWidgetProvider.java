package ch.novusopus.cadence;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.Locale;

/**
 * The Cadence home-screen widget: today's plan, read-only (stage 1).
 *
 * It never touches real app data — Cadence's store is end-to-end encrypted and
 * this runs outside the app process, so it reads only the plaintext snapshot
 * the app writes into the {@link WidgetBridgePlugin#PREFS} SharedPreferences
 * (key "today"). The header (date label, done/total) is bound here; the task
 * rows come from {@link CadenceWidgetService}'s RemoteViewsFactory.
 *
 * Updates arrive from three places: the OS's updatePeriodMillis tick (floored
 * at 30 min), the app's reloadWidget() broadcast after it rewrites the
 * snapshot, and the usual add-to-home-screen lifecycle. All of them land in
 * onUpdate, which repaints the header and pokes the row factory.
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
        // Last widget removed → nothing may read the snapshot any more, so
        // the plaintext copy is erased immediately. (setItem also refuses to
        // write while no widget exists, so it stays gone.)
        context.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .edit().clear().apply();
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

        // ListView rows swallow taps on the root, so they get the same intent
        // as a template. It is IMMUTABLE on purpose this stage: the rows'
        // empty fill-in intents are ignored and every tap simply opens the
        // app. Stage 2 (tick-from-widget) makes it mutable and puts the item
        // id in the fill-in.
        //
        // Platform limit, accepted for stage 1: blank space BELOW the last
        // row still belongs to the ListView, which consumes those taps
        // without firing anything — AdapterView behavior every collection
        // widget shares. Header, rows and the empty state all open the app.
        views.setPendingIntentTemplate(R.id.widget_list, open);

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
