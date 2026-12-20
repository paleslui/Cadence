package ch.novusopus.cadence;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

/**
 * The combined widget: the checklist and the calendar in one, flipped by the
 * Checklist | Calendar tabs. Both collections are hosted at once — the checklist
 * list is fed by {@link CadenceWidgetService} (and tickable, exactly like the
 * standalone checklist, via {@link CadenceWidgetTapReceiver}), the calendar list
 * by {@link CadenceCalService}. A tab flip only toggles which wrap is visible,
 * so neither adapter rebinds; in Calendar mode a Today/Week/Month row appears.
 *
 * Per-widget state in the shared prefs file: the primary face under
 * "combo_face_<id>" (list|cal), and the calendar sub-face reuses
 * CadenceCalWidgetProvider's "cal_mode_<id>" keyed by THIS widget's id. All
 * header flips are light partiallyUpdateAppWidget repaints so the highlight
 * keeps pace with the tap; only placement / snapshot rewrites do a full build.
 */
public class CadenceComboWidgetProvider extends AppWidgetProvider {

    static final String FACE_PREFIX = "combo_face_";
    static final String FACE_LIST = "list";
    static final String FACE_CAL = "cal";
    private static final int BRASS = 0xFFE0A458, MUTED = 0xFF9A94A3;

    static String faceFor(Context c, int id) {
        String f = c.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .getString(FACE_PREFIX + id, FACE_LIST);
        return FACE_CAL.equals(f) ? FACE_CAL : FACE_LIST;
    }

    static void setFace(Context c, int id, String face) {
        c.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .edit().putString(FACE_PREFIX + id, face).apply();
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int id : widgetIds) manager.updateAppWidget(id, buildViews(context, id));
        manager.notifyAppWidgetViewDataChanged(widgetIds, R.id.combo_list);
        manager.notifyAppWidgetViewDataChanged(widgetIds, R.id.combo_cal);
    }

    @Override
    public void onDisabled(Context context) {
        CadenceWidgetProvider.clearIfNoneRemain(context);
    }

    /** Repaint every placed combo widget from the snapshot — header + both lists. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, CadenceComboWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) manager.updateAppWidget(id, buildViews(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.combo_list);
        manager.notifyAppWidgetViewDataChanged(ids, R.id.combo_cal);
    }

    /**
     * Light repaint after a checklist tick: update only the done/total count and
     * reload the checklist rows — WITHOUT rebuilding the widget. A full
     * updateAppWidget re-attaches the list adapter at the same moment as the
     * notify and swallows it, so the count moved but the row's tick didn't flip
     * until a face toggle forced a clean rebind. This mirrors the snappy
     * face-flip path, so the tick now lands at once.
     */
    static void refreshChecklistLight(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, CadenceComboWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) {
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.cadence_combo_widget);
            v.setTextViewText(R.id.combo_ctx, ctxLabel(context, id, faceFor(context, id)));
            manager.partiallyUpdateAppWidget(id, v);
        }
        manager.notifyAppWidgetViewDataChanged(ids, R.id.combo_list);
    }

    // The right-hand context label: done/total in Checklist, the period in Calendar.
    private static String countLabel(Context context) {
        String raw = context.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE)
            .getString(WidgetBridgePlugin.KEY_TODAY, null);
        if (raw == null) return "";
        try {
            JSONObject s = new JSONObject(raw);
            int total = s.optInt("total", 0), done = s.optInt("done", 0);
            return total > 0 ? done + " / " + total : "";
        } catch (Exception e) { return ""; }
    }

    private static String ctxLabel(Context context, int id, String face) {
        return FACE_CAL.equals(face)
            ? CadenceCalWidgetProvider.periodLabel(context, CadenceCalWidgetProvider.modeFor(context, id))
            : countLabel(context);
    }

    /** Paint the header to match the current primary face + calendar sub-face. */
    private static void paintHeaderOps(Context context, RemoteViews v, int id, String face) {
        boolean cal = FACE_CAL.equals(face);
        v.setTextColor(R.id.combo_tab_list, cal ? MUTED : BRASS);
        v.setTextColor(R.id.combo_tab_cal, cal ? BRASS : MUTED);
        v.setViewVisibility(R.id.combo_faces, cal ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.combo_cal_wrap, cal ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.combo_list_wrap, cal ? View.GONE : View.VISIBLE);
        v.setTextViewText(R.id.combo_ctx, ctxLabel(context, id, face));
        paintCalFaceOps(context, v, id);
    }

    private static void paintCalFaceOps(Context context, RemoteViews v, int id) {
        String m = CadenceCalWidgetProvider.modeFor(context, id);
        v.setTextColor(R.id.combo_cal_today, "today".equals(m) ? BRASS : MUTED);
        v.setTextColor(R.id.combo_cal_week, "week".equals(m) ? BRASS : MUTED);
        v.setTextColor(R.id.combo_cal_month, "month".equals(m) ? BRASS : MUTED);
    }

    /** Light repaint after a primary (Checklist/Calendar) flip. */
    static void paintPrimary(Context context, int id, String face) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.cadence_combo_widget);
        paintHeaderOps(context, v, id, face);
        AppWidgetManager.getInstance(context).partiallyUpdateAppWidget(id, v);
    }

    /** Light repaint after a calendar sub-face (Today/Week/Month) flip. */
    static void paintCalFaces(Context context, int id) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.cadence_combo_widget);
        paintCalFaceOps(context, v, id);
        v.setTextViewText(R.id.combo_ctx, ctxLabel(context, id, FACE_CAL));
        AppWidgetManager.getInstance(context).partiallyUpdateAppWidget(id, v);
    }

    private static RemoteViews buildViews(Context context, int id) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.cadence_combo_widget);
        String face = faceFor(context, id);
        paintHeaderOps(context, v, id, face);

        // Primary tabs → ACTION_FACE; calendar faces → ACTION_CALMODE. Unique
        // data per (widget, target) so the pending intents aren't coalesced.
        bindBroadcast(context, v, R.id.combo_tab_list, CadenceComboWidgetReceiver.ACTION_FACE,
            "cadence.face", FACE_LIST, "cadence://combo/" + id + "/face/list", id);
        bindBroadcast(context, v, R.id.combo_tab_cal, CadenceComboWidgetReceiver.ACTION_FACE,
            "cadence.face", FACE_CAL, "cadence://combo/" + id + "/face/cal", id);
        bindBroadcast(context, v, R.id.combo_cal_today, CadenceComboWidgetReceiver.ACTION_CALMODE,
            "cadence.mode", "today", "cadence://combo/" + id + "/cal/today", id);
        bindBroadcast(context, v, R.id.combo_cal_week, CadenceComboWidgetReceiver.ACTION_CALMODE,
            "cadence.mode", "week", "cadence://combo/" + id + "/cal/week", id);
        bindBroadcast(context, v, R.id.combo_cal_month, CadenceComboWidgetReceiver.ACTION_CALMODE,
            "cadence.mode", "month", "cadence://combo/" + id + "/cal/month", id);

        // The context label opens the app.
        Intent openApp = new Intent(context, CadenceComboWidgetReceiver.class)
            .setAction(CadenceComboWidgetReceiver.ACTION_OPEN);
        PendingIntent openPi = PendingIntent.getBroadcast(context, 8000, openApp,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.combo_ctx, openPi);

        // Checklist collection — same service, template and ticking as the
        // standalone checklist. The row fill-ins (toggle / open) come from the
        // service's factory; the template lands in CadenceWidgetTapReceiver.
        Intent listTap = new Intent(context, CadenceWidgetTapReceiver.class)
            .setAction(CadenceWidgetTapReceiver.ACTION_ROW_TAP);
        PendingIntent listTapPi = PendingIntent.getBroadcast(context, 8001, listTap,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
        v.setPendingIntentTemplate(R.id.combo_list, listTapPi);
        Intent listAdapter = new Intent(context, CadenceWidgetService.class);
        listAdapter.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        listAdapter.setData(Uri.parse("cadence://combolist/" + id));
        v.setRemoteAdapter(R.id.combo_list, listAdapter);
        v.setEmptyView(R.id.combo_list, R.id.combo_list_empty);

        // Calendar collection — same service as the standalone calendar; the
        // face is read from prefs (cal_mode_<this id>). Rows open the app.
        PendingIntent openTemplate = PendingIntent.getBroadcast(context, 8002, openApp,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
        v.setPendingIntentTemplate(R.id.combo_cal, openTemplate);
        Intent calAdapter = new Intent(context, CadenceCalService.class);
        calAdapter.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        calAdapter.setData(Uri.parse("cadence://combocal/" + id));
        v.setRemoteAdapter(R.id.combo_cal, calAdapter);
        v.setEmptyView(R.id.combo_cal, R.id.combo_cal_empty);

        return v;
    }

    private static void bindBroadcast(Context context, RemoteViews v, int viewId, String action,
                                      String extraKey, String extraVal, String data, int widgetId) {
        Intent i = new Intent(context, CadenceComboWidgetReceiver.class)
            .setAction(action)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
            .putExtra(extraKey, extraVal)
            .setData(Uri.parse(data));
        PendingIntent pi = PendingIntent.getBroadcast(context, 0, i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(viewId, pi);
    }
}
