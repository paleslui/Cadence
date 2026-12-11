package ch.novusopus.cadence;

import android.appwidget.AppWidgetManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Taps on the calendar widget: a face button flips the face; the header or a
 * row/cell opens the app. Not exported (same-package delivery only), so no
 * other app can forge face flips.
 */
public class CadenceCalWidgetReceiver extends BroadcastReceiver {

    static final String ACTION_MODE = "ch.novusopus.cadence.cal.MODE";
    static final String ACTION_OPEN = "ch.novusopus.cadence.cal.OPEN";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (ACTION_MODE.equals(action)) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            String mode = intent.getStringExtra("cadence.mode");
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID || mode == null) return;
            CadenceCalWidgetProvider.setMode(context, id, mode);
            // Light header repaint (lands fast, no list rebind), then reload the
            // list from the face we just saved. Keeps the highlight in step with
            // the tap instead of trailing a full-widget update.
            CadenceCalWidgetProvider.paintHeader(context, id, mode);
            AppWidgetManager.getInstance(context).notifyAppWidgetViewDataChanged(id, R.id.cal_list);
            return;
        }
        if (ACTION_OPEN.equals(action)) {
            Intent launch = new Intent(context, MainActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try { context.startActivity(launch); } catch (Exception ignored) { /* never crash the widget */ }
        }
    }
}
