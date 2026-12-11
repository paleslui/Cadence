package ch.novusopus.cadence;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * WidgetBridge — the app-side half of the home-screen widget.
 *
 * The widget process cannot decrypt anything (the sync passphrase only ever
 * exists inside the running app), so the app writes it a small plaintext
 * snapshot of today's plan into a dedicated SharedPreferences file. This
 * plugin is that door: setItem() writes the snapshot, reloadWidget() tells
 * every Cadence widget to repaint, and — stage 2 — getItem() reads back the
 * pending-ops queue the widget's tap receiver fills while clearPendingOps()
 * retires exactly the ops the app has folded into the real store. Nothing
 * here reads app data, takes no permissions, and touches no network.
 *
 * The door is deliberately narrow. Keys are whitelisted and values size-capped
 * HERE, on the native side of the trust boundary, so the prefs file can only
 * ever hold the two audited shapes — the snapshot and the tick queue — not
 * become a general plaintext stash for whatever JS later runs in the WebView.
 * JS cannot write the queue at all: it appends only from the tap receiver,
 * and leaves only through the filtered clear. And nothing is written while no
 * widget is placed: a user who never adds the widget never has a plaintext
 * copy of their plan at rest.
 *
 * Concurrency: the tap receiver (main thread) and these plugin methods
 * (Capacitor's plugin thread) read-modify-write the same prefs file from the
 * same process, so every compound access holds {@link #LOCK} — a tap can
 * never be interleaved-away by a drain, and a freshly written snapshot can
 * never be clobbered by a patch of an older one.
 *
 * Written as a custom plugin (vs. a third-party widget-bridge package): the
 * whole job is these two methods, the native project is plain Java, and one
 * fewer dependency is one fewer thing to audit on a hardened phone.
 */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    /** The prefs file the widget reads. Only ever holds derived display data. */
    static final String PREFS = "cadence_widget";

    /** Today's plan snapshot (stage 1). */
    static final String KEY_TODAY = "today";

    /** The calendar widget's snapshot (day / week / month faces). */
    static final String KEY_CAL = "cal";

    /**
     * The widget's tick queue (stage 2): [{id, done, date, ts}] appended by
     * CadenceWidgetTapReceiver, drained and cleared by the app on wake. Ids
     * and flags only — never titles.
     */
    static final String KEY_PENDING = "pending_ops";

    /** Far above any real snapshot (~2 KB), far below "data stash". */
    private static final int MAX_VALUE_BYTES = 32 * 1024;

    /**
     * Serializes every compound read-modify-write of the prefs file across
     * the plugin thread and the tap receiver's main thread (same process).
     * SharedPreferences alone only makes the individual get/put atomic.
     */
    static final Object LOCK = new Object();

    @PluginMethod
    public void setItem(PluginCall call) {
        String key = call.getString("key");
        // JS may write ONLY the two display snapshots. The pending-ops queue is
        // appended by the tap receiver and retired via clearPendingOps' filter —
        // the WebView never composes queue contents.
        if (!KEY_TODAY.equals(key) && !KEY_CAL.equals(key)) {
            call.reject("unknown widget key");
            return;
        }
        String value = call.getString("value");
        if (value != null && value.length() > MAX_VALUE_BYTES) {
            call.reject("value too large for a widget snapshot");
            return;
        }
        SharedPreferences prefs =
            getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        synchronized (LOCK) {
            if (value == null || !hasWidgetInstances(getContext())) {
                // No widget on any home screen → nothing may read the snapshot,
                // so nothing is stored. (CadenceWidgetProvider.onDisabled clears
                // the file when the last widget is removed; this keeps it clear.)
                prefs.edit().remove(key).apply();
            } else {
                prefs.edit().putString(key, value).apply();
            }
        }
        call.resolve();
    }

    /**
     * Read one whitelisted key back — added (stage 2) so drainWidgetOps() can
     * collect the tick queue. Read-only and narrow: the two audited keys,
     * nothing else reachable from JS. Resolves {value} with the stored
     * string, or without it when the key is empty.
     */
    @PluginMethod
    public void getItem(PluginCall call) {
        String key = call.getString("key");
        if (!KEY_TODAY.equals(key) && !KEY_PENDING.equals(key)) {
            call.reject("unknown widget key");
            return;
        }
        String value;
        synchronized (LOCK) {
            value = getContext()
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(key, null);
        }
        JSObject ret = new JSObject();
        if (value != null) ret.put("value", value);
        call.resolve(ret);
    }

    /**
     * Retire exactly the ops the app has just folded into the real store:
     * {applied: [{id, ts}]} names them, and everything else in the queue —
     * above all a tap that landed while the drain was running — survives.
     * The whole read-filter-write happens under {@link #LOCK}, so unlike a
     * getItem/setItem pair from JS there is no window in which a fresh tap
     * can be overwritten (that lost-tick race is why this method exists).
     * Junk entries (no id/ts — nothing the receiver ever writes) and an
     * unparseable queue are dropped: they could never apply.
     */
    @PluginMethod
    public void clearPendingOps(PluginCall call) {
        JSArray appliedArr = call.getArray("applied");
        int n = appliedArr == null ? 0 : appliedArr.length();
        String[] appliedIds = new String[n];
        long[] appliedTs = new long[n];
        for (int i = 0; i < n; i++) {
            try {
                JSONObject pair = appliedArr.getJSONObject(i);
                appliedIds[i] = pair.optString("id", "");
                appliedTs[i] = pair.optLong("ts", Long.MIN_VALUE);
            } catch (Exception ignored) {
                appliedIds[i] = "";
                appliedTs[i] = Long.MIN_VALUE;
            }
        }
        SharedPreferences prefs =
            getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        synchronized (LOCK) {
            JSONArray remaining = new JSONArray();
            String raw = prefs.getString(KEY_PENDING, null);
            if (raw != null) {
                try {
                    JSONArray queue = new JSONArray(raw);
                    for (int i = 0; i < queue.length(); i++) {
                        JSONObject op = queue.optJSONObject(i);
                        if (op == null) continue;
                        String id = op.optString("id", "");
                        long ts = op.optLong("ts", Long.MIN_VALUE);
                        if (id.isEmpty() || ts == Long.MIN_VALUE) continue;
                        boolean wasApplied = false;
                        for (int j = 0; j < n && !wasApplied; j++) {
                            wasApplied = id.equals(appliedIds[j]) && ts == appliedTs[j];
                        }
                        if (!wasApplied) remaining.put(op);
                    }
                } catch (Exception ignored) {
                    // An unparseable queue can never be drained — reset it.
                }
            }
            if (remaining.length() == 0) {
                prefs.edit().remove(KEY_PENDING).apply();
            } else {
                prefs.edit().putString(KEY_PENDING, remaining.toString()).apply();
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void reloadWidget(PluginCall call) {
        Context context = getContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        // Send a normal APPWIDGET_UPDATE to every widget provider this app
        // declares, addressed by component so it stays inside the package.
        // Discovering providers by lookup (rather than naming a class) keeps
        // this plugin compilable and correct on its own, whatever widgets the
        // app grows: each provider's onUpdate() rebinds its views and pokes
        // its collection factory to re-read the snapshot.
        for (AppWidgetProviderInfo info : manager.getInstalledProviders()) {
            if (!context.getPackageName().equals(info.provider.getPackageName())) continue;
            int[] ids = manager.getAppWidgetIds(info.provider);
            if (ids == null || ids.length == 0) continue;
            Intent update = new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            update.setComponent(info.provider);
            update.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
            context.sendBroadcast(update);
        }
        call.resolve();
    }

    /** Is any widget from this app actually placed on a home screen? */
    private static boolean hasWidgetInstances(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (AppWidgetProviderInfo info : manager.getInstalledProviders()) {
            if (!context.getPackageName().equals(info.provider.getPackageName())) continue;
            int[] ids = manager.getAppWidgetIds(info.provider);
            if (ids != null && ids.length > 0) return true;
        }
        return false;
    }
}
