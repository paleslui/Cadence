package ch.novusopus.cadence;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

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
 * plugin is that one-way door: setItem() writes a string, reloadWidget()
 * tells every Cadence widget to repaint. Nothing here reads app data, takes
 * no permissions, and touches no network.
 *
 * The door is deliberately narrow. Keys are whitelisted and values size-capped
 * HERE, on the native side of the trust boundary, so the prefs file can only
 * ever hold the audited snapshot shape — not become a general plaintext stash
 * for whatever JS later runs in the WebView. And nothing is written at all
 * while no widget is placed: a user who never adds the widget never has a
 * plaintext copy of their plan at rest.
 *
 * Written as a custom plugin (vs. a third-party widget-bridge package): the
 * whole job is these two methods, the native project is plain Java, and one
 * fewer dependency is one fewer thing to audit on a hardened phone.
 */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    /** The prefs file the widget reads. Only ever holds derived display data. */
    static final String PREFS = "cadence_widget";

    /** The one key stage 1 defines: today's plan snapshot. */
    static final String KEY_TODAY = "today";

    /** Far above any real snapshot (~2 KB), far below "data stash". */
    private static final int MAX_VALUE_BYTES = 32 * 1024;

    @PluginMethod
    public void setItem(PluginCall call) {
        String key = call.getString("key");
        if (!KEY_TODAY.equals(key)) {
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
        if (value == null || !hasWidgetInstances(getContext())) {
            // No widget on any home screen → nothing may read the snapshot,
            // so nothing is stored. (CadenceWidgetProvider.onDisabled clears
            // the file when the last widget is removed; this keeps it clear.)
            prefs.edit().remove(key).apply();
        } else {
            prefs.edit().putString(key, value).apply();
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
