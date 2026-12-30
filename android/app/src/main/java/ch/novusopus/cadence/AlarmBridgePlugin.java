package ch.novusopus.cadence;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * AlarmBridge — schedules Cadence's full-screen alarms.
 *
 * The Capacitor local-notifications plugin can't post a full-screen intent, so
 * these alarms don't go through it: schedule() sets an exact AlarmManager alarm
 * (setAlarmClock, which also grants the fire the privilege to show full-screen)
 * whose broadcast — CadenceAlarmReceiver — brings up CadenceAlarmActivity. The
 * display fields and the sound/vibrate choice ride along as intent extras, so
 * the fired alarm, and any snooze it sets, carries everything it needs.
 *
 * A custom plugin (vs. patching a dependency) in the same spirit as WidgetBridge:
 * the whole job is schedule/cancel plus the full-screen-permission helpers, the
 * native project is plain Java, and one fewer dependency is one fewer to audit.
 */
@CapacitorPlugin(name = "AlarmBridge")
public class AlarmBridgePlugin extends Plugin {

    @PluginMethod
    public void schedule(PluginCall call) {
        Integer id = call.getInt("id");
        Long at = call.getLong("at"); // epoch ms
        if (id == null || at == null) {
            call.reject("id and at are required");
            return;
        }

        Intent fire = new Intent(getContext(), CadenceAlarmReceiver.class)
            .setAction(CadenceAlarmReceiver.ACTION_FIRE);
        fire.putExtra(CadenceAlarmReceiver.EXTRA_ID, id.intValue());
        fire.putExtra(CadenceAlarmReceiver.EXTRA_TITLE, call.getString("title", "Cadence"));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_BODY, call.getString("body", ""));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_WHEN, at.longValue());
        fire.putExtra(CadenceAlarmReceiver.EXTRA_SOUND, Boolean.TRUE.equals(call.getBoolean("sound", true)));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_VIBRATE, Boolean.TRUE.equals(call.getBoolean("vibrate", true)));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_MODULE, call.getString("module", ""));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_ROUTE_ID, call.getString("routeId", ""));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_IMAGE, call.getString("image", ""));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_MODE, call.getString("mode", ""));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_CHECKLIST, call.getString("checklist", ""));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_VIBRATION, call.getString("vibration", ""));
        fire.putExtra(CadenceAlarmReceiver.EXTRA_CLASS, call.getString("cls", ""));

        PendingIntent pi = PendingIntent.getBroadcast(
            getContext(), id.intValue(), fire, CadenceAlarmReceiver.piFlags());
        AlarmManager am = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            call.reject("no alarm manager");
            return;
        }

        try {
            PendingIntent show = PendingIntent.getActivity(getContext(), id.intValue(),
                new Intent(getContext(), MainActivity.class), CadenceAlarmReceiver.piFlags());
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at.longValue(), show), pi);
        } catch (Exception e) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at.longValue(), pi);
            } catch (Exception e2) {
                call.reject("could not schedule exact alarm");
                return;
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        Integer id = call.getInt("id");
        if (id == null) { call.resolve(); return; }

        Intent fire = new Intent(getContext(), CadenceAlarmReceiver.class)
            .setAction(CadenceAlarmReceiver.ACTION_FIRE);
        PendingIntent pi = PendingIntent.getBroadcast(getContext(), id.intValue(), fire,
            CadenceAlarmReceiver.piFlags() | PendingIntent.FLAG_NO_CREATE);
        if (pi != null) {
            AlarmManager am = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
            if (am != null) am.cancel(pi);
            pi.cancel();
        }
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) { try { nm.cancel(id.intValue()); } catch (Exception ignored) {} }
        call.resolve();
    }

    /** Whether the OS will let us post a full-screen intent (Android 14+ gate). */
    @PluginMethod
    public void canUseFullScreen(PluginCall call) {
        boolean ok = true;
        if (Build.VERSION.SDK_INT >= 34) {
            NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            try { ok = nm != null && nm.canUseFullScreenIntent(); } catch (Exception e) { ok = false; }
        }
        JSObject ret = new JSObject();
        ret.put("granted", ok);
        call.resolve(ret);
    }

    /** Open the OS page where the full-screen-notifications permission is granted. */
    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        try {
            Intent i;
            if (Build.VERSION.SDK_INT >= 34) {
                i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                    Uri.parse("package:" + getContext().getPackageName()));
            } else {
                i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName()));
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception ignored) {}
        call.resolve();
    }
}
