package ch.novusopus.cadence;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.Locale;

/**
 * The Cadence calendar widget: a version of the in-app calendar with three
 * faces it flips between — Today, Week, Month — chosen by the buttons in its
 * header. Like the checklist widget it reads only the plaintext snapshot the
 * app writes (WidgetBridgePlugin, key "cal"); the rows/cells come from
 * {@link CadenceCalService}'s RemoteViewsFactory, which reads the same snapshot.
 *
 * The chosen face is this device's business, kept per widget id in the same
 * prefs file under "cal_mode_<id>". A header button broadcasts to
 * {@link CadenceCalWidgetReceiver}, which stores the face and repaints.
 */
public class CadenceCalWidgetProvider extends AppWidgetProvider {

    static final String MODE_PREFIX = "cal_mode_";
    static final String DEFAULT_MODE = "today";
    private static final int BRASS = 0xFFE0A458, MUTED = 0xFF9A94A3;

    /** The period label for a face, read from the snapshot's own labels. */
    private static String periodLabel(Context context, String mode) {
        String raw = context.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .getString(WidgetBridgePlugin.KEY_CAL, null);
        if (raw == null) return "";
        try {
            JSONObject labels = new JSONObject(raw).optJSONObject("labels");
            return labels == null ? "" : labels.optString(mode, "").toUpperCase(Locale.ROOT);
        } catch (Exception e) { return ""; }
    }

    /**
     * A snappy, light repaint of just the header after a face flip: recolour the
     * three buttons and relabel the period, leaving the list adapter and the
     * click handlers untouched. partiallyUpdateAppWidget merges these few ops
     * onto the already-hosted views, so it lands far faster than rebuilding the
     * whole widget — which is what made the highlight lag a beat behind the tap.
     */
    static void paintHeader(Context context, int id, String mode) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.cadence_cal_widget);
        v.setTextColor(R.id.mode_today, "today".equals(mode) ? BRASS : MUTED);
        v.setTextColor(R.id.mode_week, "week".equals(mode) ? BRASS : MUTED);
        v.setTextColor(R.id.mode_month, "month".equals(mode) ? BRASS : MUTED);
        v.setTextViewText(R.id.cal_period, periodLabel(context, mode));
        AppWidgetManager.getInstance(context).partiallyUpdateAppWidget(id, v);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int id : widgetIds) manager.updateAppWidget(id, buildViews(context, id));
        manager.notifyAppWidgetViewDataChanged(widgetIds, R.id.cal_list);
    }

    @Override
    public void onDisabled(Context context) {
        // Clear the snapshot only if no Cadence widget of any kind remains.
        CadenceWidgetProvider.clearIfNoneRemain(context);
    }

    static String modeFor(Context c, int id) {
        String m = c.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .getString(MODE_PREFIX + id, DEFAULT_MODE);
        return ("week".equals(m) || "month".equals(m)) ? m : DEFAULT_MODE;
    }

    static void setMode(Context c, int id, String mode) {
        c.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .edit().putString(MODE_PREFIX + id, mode).apply();
    }

    /** Repaint every placed calendar widget — used after the app rewrites the snapshot. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, CadenceCalWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) manager.updateAppWidget(id, buildViews(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.cal_list);
    }

    private static RemoteViews buildViews(Context context, int widgetId) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.cadence_cal_widget);
        String mode = modeFor(context, widgetId);

        v.setTextViewText(R.id.cal_period, periodLabel(context, mode));

        // The three face buttons: the active one in brass, the rest muted; each
        // broadcasts its face to the receiver.
        bindMode(context, v, R.id.mode_today, "today", mode, widgetId, BRASS, MUTED);
        bindMode(context, v, R.id.mode_week, "week", mode, widgetId, BRASS, MUTED);
        bindMode(context, v, R.id.mode_month, "month", mode, widgetId, BRASS, MUTED);

        // Tapping the header, or a row/cell, opens the app.
        Intent openApp = new Intent(context, CadenceCalWidgetReceiver.class)
            .setAction(CadenceCalWidgetReceiver.ACTION_OPEN);
        PendingIntent openPi = PendingIntent.getBroadcast(context, 7000, openApp,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
        v.setOnClickPendingIntent(R.id.cal_root, openPi);
        v.setPendingIntentTemplate(R.id.cal_list, openPi);

        // The collection. The adapter intent is STABLE per widget (data keyed by
        // id only, NOT by face): a flip keeps the same factory, so saving the
        // face + notifyAppWidgetViewDataChanged reloads the rows from prefs with
        // no rebind. Baking the face into the intent is what made the old toggle
        // stick — the launcher raced tearing down and rebinding the service.
        Intent adapter = new Intent(context, CadenceCalService.class);
        adapter.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        adapter.setData(Uri.parse("cadence://callist/" + widgetId));
        v.setRemoteAdapter(R.id.cal_list, adapter);
        v.setEmptyView(R.id.cal_list, R.id.cal_empty);
        return v;
    }

    private static void bindMode(Context context, RemoteViews v, int viewId, String face,
                                 String active, int widgetId, int on, int off) {
        v.setTextColor(viewId, face.equals(active) ? on : off);
        Intent i = new Intent(context, CadenceCalWidgetReceiver.class)
            .setAction(CadenceCalWidgetReceiver.ACTION_MODE)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
            .putExtra("cadence.mode", face);
        // Unique data per (widget, face) so the three intents aren't coalesced.
        i.setData(Uri.parse("cadence://cal/" + widgetId + "/" + face));
        PendingIntent pi = PendingIntent.getBroadcast(context, 0, i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(viewId, pi);
    }
}
