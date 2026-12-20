package ch.novusopus.cadence;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Handles taps on the widget's list rows (stage 2).
 *
 * A RemoteViews collection gets ONE pending-intent template, so both row
 * regions land here and the fill-in extras say which one was hit:
 *
 *  - the check glyph → record a pending toggle op and repaint the widget;
 *  - the rest of the row → open the app (stage 1 behaviour).
 *
 * The toggle NEVER touches real data. Cadence's store is end-to-end encrypted
 * and the passphrase exists only inside the running app, so a widget tick is
 * queued as a plaintext pending op ({id, done, date, ts}) in the same
 * SharedPreferences file as the snapshot. The op holds no titles — just the
 * task id, the desired done state, the snapshot's own day, and a wall-clock
 * timestamp so the app's normal merge can resolve it against any concurrent
 * in-app or other-device change. The app drains and clears the queue on its
 * next start/foreground (services/widget.js, drainWidgetOps).
 *
 * This receiver is NOT exported (see the manifest): the pending-intent
 * template is created by this app, and same-package delivery doesn't need
 * exporting — so no other app can forge toggle broadcasts into the queue.
 * The widget provider itself must stay exported for the launcher; keeping
 * tap handling out of it keeps that surface read-only.
 */
public class CadenceWidgetTapReceiver extends BroadcastReceiver {

    static final String ACTION_ROW_TAP = "ch.novusopus.cadence.widget.ROW_TAP";
    static final String EXTRA_KIND = "cadence.kind";
    static final String EXTRA_TASK_ID = "cadence.taskId";
    static final String KIND_TOGGLE = "toggle";
    static final String KIND_OPEN = "open";

    /** Far above what coalescing-by-id can produce for 12-row days. */
    private static final int MAX_PENDING_OPS = 64;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!ACTION_ROW_TAP.equals(intent.getAction())) return;

        if (KIND_TOGGLE.equals(intent.getStringExtra(EXTRA_KIND))) {
            String taskId = intent.getStringExtra(EXTRA_TASK_ID);
            if (taskId == null || taskId.isEmpty()) return;
            recordToggle(context, taskId);
            // Header (done count) and the tapped row both changed. Repaint the
            // standalone checklist widgets, and the combined widget's checklist
            // via its light path (a full rebuild there re-attaches the list
            // adapter and swallows the row reload — the tick-lag bug).
            CadenceWidgetProvider.refreshAll(context);
            CadenceComboWidgetProvider.refreshChecklistLight(context);
            return;
        }

        // Anything else on the row opens the app, built like a launcher tap so
        // the singleTask activity resumes instead of restacking. NEW_TASK is
        // required when starting from a receiver context. On Android 14+ this
        // broadcast→startActivity hop is subject to background-activity-launch
        // rules; launchers send widget pending intents with BAL allowed, which
        // covers it — verified on-device rather than assumed.
        Intent launch = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(launch);
        } catch (Exception ignored) {
            // A blocked or failed launch must never crash the widget's process.
        }
    }

    /**
     * Queue {id, done, date, ts} into pending_ops and optimistically patch the
     * snapshot so the row flips instantly. The desired done state is computed
     * from the CURRENT snapshot (patches included), so repeated taps toggle
     * back and forth; ops coalesce by id — the last tap wins locally, and its
     * `ts` (epoch ms) is what the app-side reconcile stamps the real change
     * with, letting the existing timestamped merge settle any conflict.
     */
    private static void recordToggle(Context context, String taskId) {
        SharedPreferences prefs =
            context.getSharedPreferences(WidgetBridgePlugin.PREFS, Context.MODE_PRIVATE);
        // The whole read-modify-write holds the bridge's lock: the app's
        // Capacitor thread rewrites the snapshot and filter-clears the queue
        // in the same process, and an unserialized interleaving could clobber
        // a fresh snapshot with a patched old one — or drop this very tap.
        synchronized (WidgetBridgePlugin.LOCK) {
            String raw = prefs.getString(WidgetBridgePlugin.KEY_TODAY, null);
            if (raw == null) return; // no snapshot → nothing the tap could refer to
            try {
                JSONObject snapshot = new JSONObject(raw);
                JSONArray tasks = snapshot.optJSONArray("tasks");
                if (tasks == null) return;

                JSONObject hit = null;
                for (int i = 0; i < tasks.length(); i++) {
                    JSONObject task = tasks.getJSONObject(i);
                    if (taskId.equals(task.optString("id"))) { hit = task; break; }
                }
                if (hit == null) return; // a stale row the app has since rewritten

                boolean newDone = !hit.optBoolean("done", false);

                // Rebuild the queue without this id (coalesce: last tap wins),
                // keeping at most the newest MAX_PENDING_OPS - 1 others.
                JSONArray ops = new JSONArray();
                String rawOps = prefs.getString(WidgetBridgePlugin.KEY_PENDING, null);
                if (rawOps != null) {
                    try {
                        JSONArray prev = new JSONArray(rawOps);
                        int start = Math.max(0, prev.length() - (MAX_PENDING_OPS - 1));
                        for (int i = start; i < prev.length(); i++) {
                            JSONObject op = prev.optJSONObject(i);
                            if (op != null && !taskId.equals(op.optString("id"))) ops.put(op);
                        }
                    } catch (Exception ignored) {
                        // A malformed queue is dropped, not fatal — the fresh op
                        // below still records the tap that just happened.
                    }
                }
                JSONObject op = new JSONObject();
                op.put("id", taskId);
                op.put("done", newDone);
                op.put("date", snapshot.optString("date", ""));
                op.put("ts", System.currentTimeMillis());
                ops.put(op);

                // Optimistic patch: flip exactly this row and nudge the header
                // count (clamped — `total` counts the whole plan, rows are capped).
                // services/widgetOps.js applyOpToSnapshot states the same rule
                // in JS with a unit test; keep the two in step BY HAND when
                // editing either — nothing mechanical links them.
                hit.put("done", newDone);
                int total = snapshot.optInt("total", 0);
                int done = snapshot.optInt("done", 0) + (newDone ? 1 : -1);
                snapshot.put("done", Math.max(0, Math.min(total, done)));

                prefs.edit()
                    .putString(WidgetBridgePlugin.KEY_PENDING, ops.toString())
                    .putString(WidgetBridgePlugin.KEY_TODAY, snapshot.toString())
                    .apply();
            } catch (Exception ignored) {
                // Never let a bad snapshot/queue crash the tap — worst case the
                // tick simply doesn't register and the row stays as it was.
            }
        }
    }
}
