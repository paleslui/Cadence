package ch.novusopus.cadence;

import android.appwidget.AppWidgetManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Taps on the combined widget's header: the Checklist | Calendar tabs flip the
 * primary face; the Today/Week/Month row flips the calendar sub-face; the
 * context label opens the app. (Checklist row ticks go to
 * CadenceWidgetTapReceiver; calendar rows open the app via this receiver's
 * ACTION_OPEN template.) Not exported — same-package delivery only.
 */
public class CadenceComboWidgetReceiver extends BroadcastReceiver {

    static final String ACTION_FACE = "ch.novusopus.cadence.combo.FACE";
    static final String ACTION_CALMODE = "ch.novusopus.cadence.combo.CALMODE";
    static final String ACTION_OPEN = "ch.novusopus.cadence.combo.OPEN";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);

        if (ACTION_FACE.equals(action)) {
            String face = intent.getStringExtra("cadence.face");
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID || face == null) return;
            CadenceComboWidgetProvider.setFace(context, id, face);
            CadenceComboWidgetProvider.paintPrimary(context, id, face);
            // Reload the face we just switched to (its wrap is now visible).
            int listId = CadenceComboWidgetProvider.FACE_CAL.equals(face) ? R.id.combo_cal : R.id.combo_list;
            AppWidgetManager.getInstance(context).notifyAppWidgetViewDataChanged(id, listId);
            return;
        }

        if (ACTION_CALMODE.equals(action)) {
            String mode = intent.getStringExtra("cadence.mode");
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID || mode == null) return;
            CadenceCalWidgetProvider.setMode(context, id, mode);
            CadenceComboWidgetProvider.paintCalFaces(context, id);
            AppWidgetManager.getInstance(context).notifyAppWidgetViewDataChanged(id, R.id.combo_cal);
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
