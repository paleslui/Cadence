package ch.novusopus.cadence;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;

/**
 * Fires when a Cadence full-screen alarm comes due (set via AlarmBridgePlugin,
 * delivered by AlarmManager). Its one job: get the full-screen alarm screen
 * (CadenceAlarmActivity) in front of the user — on the lock screen, with the
 * screen off, or even while the phone is unlocked and in use.
 *
 * It hands off to CadenceAlarmService (a foreground service) to do that, because
 * a running foreground service — which an exact alarm is allowed to start from
 * the background — has a stronger, longer-lived claim to take over the screen
 * than this receiver's brief window, the difference that matters when the phone
 * is in use or Battery Saver is on. If the hand-off is refused, it does the same
 * work inline as a fallback (fireInline), so an alarm is never swallowed.
 *
 * Two routes to the screen either way:
 *   - a high-importance notification carrying a FULL-SCREEN INTENT, which the
 *     system launches full-screen when the device is locked/asleep and shows as
 *     a heads-up when it isn't; and
 *   - a direct startActivity, so an unlocked, in-use phone still gets the full
 *     takeover rather than only a heads-up.
 *
 * Not exported (see the manifest): only this app's own AlarmManager intents
 * reach it. Display fields and the sound/vibrate choice ride along as extras.
 */
public class CadenceAlarmReceiver extends BroadcastReceiver {

    static final String CHANNEL_ID = "cadence_fullscreen_alarm";
    static final String ACTION_FIRE = "ch.novusopus.cadence.alarm.FIRE";

    static final String EXTRA_ID = "cadence.alarm.id";
    static final String EXTRA_TITLE = "cadence.alarm.title";
    static final String EXTRA_BODY = "cadence.alarm.body";
    static final String EXTRA_WHEN = "cadence.alarm.when";
    static final String EXTRA_SOUND = "cadence.alarm.sound";
    static final String EXTRA_VIBRATE = "cadence.alarm.vibrate";
    static final String EXTRA_MODULE = "cadence.alarm.module";
    static final String EXTRA_ROUTE_ID = "cadence.alarm.routeId";
    static final String EXTRA_IMAGE = "cadence.alarm.image";   // a wallpaper filename in the app's data dir
    static final String EXTRA_MODE = "cadence.alarm.mode";     // "" ordinary alarm · "review" the day's checklist
    static final String EXTRA_CHECKLIST = "cadence.alarm.checklist"; // review mode: JSON [{t,d}]
    static final String EXTRA_VIBRATION = "cadence.alarm.vibration"; // Android waveform CSV, looped

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;

        // Briefly hold a wake lock so the hand-off (or the inline fallback) isn't
        // cut short while the device is dozing.
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        PowerManager.WakeLock wl = null;
        try {
            if (pm != null) {
                wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cadence:alarm-fire");
                wl.acquire(10_000L);
            }
        } catch (Exception ignored) {}

        ensureChannel(context);

        // The screen-off / locked takeover, done HERE in the brief window the
        // exact alarm grants us. Launching the activity from the receiver works
        // when the screen is off, where launching it later from the service does
        // not — the background-activity-start grant is tied to THIS delivery and
        // is gone by the time the service runs. So a screen-off alarm goes
        // straight to full screen instead of waiting as a notification to be
        // tapped (which would mean unlocking first). When the phone is in use
        // this is refused, and the ring + notification below carry the alarm.
        launchActivity(context, intent);

        // Hand off to the foreground service for the ring and the notification
        // (and the in-use case, where the launch above is refused but the alarm
        // must still ring loudly and be answerable from the shade). An exact
        // alarm may start a foreground service from the background; if the system
        // still refuses, fall back to doing the same work inline here.
        boolean handed = false;
        try {
            Intent svc = new Intent(context, CadenceAlarmService.class).setAction(ACTION_FIRE);
            copyExtras(intent, svc);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(svc);
            else context.startService(svc);
            handed = true;
        } catch (Throwable t) {
            handed = false;
        }

        if (!handed) fireInline(context, intent);

        if (wl != null) { try { wl.release(); } catch (Exception ignored) {} }
    }

    /**
     * Launch the alarm activity now, in the exact alarm's background-activity-
     * start window — the reliable screen-off / locked takeover. Refused while the
     * phone is in use (the service's ring + notification handle that).
     */
    static void launchActivity(Context context, Intent intent) {
        Intent activityIntent = new Intent(context, CadenceAlarmActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TASK
                    | Intent.FLAG_ACTIVITY_NO_USER_ACTION
                    | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS);
        copyExtras(intent, activityIntent);
        Bundle balOpts = balOptions();
        try {
            if (balOpts != null) context.startActivity(activityIntent, balOpts);
            else context.startActivity(activityIntent);
        } catch (Throwable ignored) {}
    }

    /** The fallback path: post the notification and start the activity from here. */
    static void fireInline(Context context, Intent intent) {
        int id = intent.getIntExtra(EXTRA_ID, 0);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        if (title == null) title = "Cadence";
        if (body == null) body = "";

        Intent activityIntent = new Intent(context, CadenceAlarmActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TASK
                    | Intent.FLAG_ACTIVITY_NO_USER_ACTION
                    | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS);
        copyExtras(intent, activityIntent);

        Bundle balOpts = balOptions();
        PendingIntent fsPi = (balOpts != null)
            ? PendingIntent.getActivity(context, id, activityIntent, piFlags(), balOpts)
            : PendingIntent.getActivity(context, id, activityIntent, piFlags());

        Notification notif = buildAlarmNotification(context, title, body, fsPi);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) { try { nm.notify(id, notif); } catch (Exception ignored) {} }

        try {
            if (balOpts != null) context.startActivity(activityIntent, balOpts);
            else context.startActivity(activityIntent);
        } catch (Exception ignored) {}
    }

    /**
     * The Android-14 background-activity-start opt-in. Before API 34 there was no
     * such gate, so null (nothing to opt into). An alarm app — holding the exact-
     * alarm appop and firing via setAlarmClock — is allowed this, so a takeover
     * while the phone is in use works rather than staying a mere heads-up.
     */
    static Bundle balOptions() {
        if (Build.VERSION.SDK_INT < 34) return null;
        android.app.ActivityOptions ao = android.app.ActivityOptions.makeBasic();
        try {
            ao.setPendingIntentBackgroundActivityStartMode(
                android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED);
        } catch (Throwable ignored) {}
        return ao.toBundle();
    }

    /** The alarm's full-screen notification — the fallback/heads-up route. */
    static Notification buildAlarmNotification(Context context, String title, String body, PendingIntent fsPi) {
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(context, CHANNEL_ID);
        } else {
            b = new Notification.Builder(context);
            b.setPriority(Notification.PRIORITY_MAX);
        }
        b.setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
         .setContentTitle(title)
         .setContentText(body)
         .setCategory(Notification.CATEGORY_ALARM)
         .setOngoing(true)
         .setAutoCancel(false)
         .setContentIntent(fsPi)
         .setFullScreenIntent(fsPi, true);
        return b.build();
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID, "Full-screen alarms", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Alarms that take over the screen when a task is due.");
        try { ch.setBypassDnd(true); } catch (Exception ignored) {}
        ch.enableLights(true);
        // The alarm ACTIVITY owns the sound and vibration (it loops them until
        // you answer), so the channel itself stays silent — no double sound.
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    /** Copy the alarm's payload from one intent to another (fire ↔ activity). */
    static void copyExtras(Intent from, Intent to) {
        to.putExtra(EXTRA_ID, from.getIntExtra(EXTRA_ID, 0));
        to.putExtra(EXTRA_TITLE, from.getStringExtra(EXTRA_TITLE));
        to.putExtra(EXTRA_BODY, from.getStringExtra(EXTRA_BODY));
        to.putExtra(EXTRA_WHEN, from.getLongExtra(EXTRA_WHEN, 0L));
        to.putExtra(EXTRA_SOUND, from.getBooleanExtra(EXTRA_SOUND, true));
        to.putExtra(EXTRA_VIBRATE, from.getBooleanExtra(EXTRA_VIBRATE, true));
        to.putExtra(EXTRA_MODULE, from.getStringExtra(EXTRA_MODULE));
        to.putExtra(EXTRA_ROUTE_ID, from.getStringExtra(EXTRA_ROUTE_ID));
        to.putExtra(EXTRA_IMAGE, from.getStringExtra(EXTRA_IMAGE));
        to.putExtra(EXTRA_MODE, from.getStringExtra(EXTRA_MODE));
        to.putExtra(EXTRA_CHECKLIST, from.getStringExtra(EXTRA_CHECKLIST));
        to.putExtra(EXTRA_VIBRATION, from.getStringExtra(EXTRA_VIBRATION));
    }

    static int piFlags() {
        int f = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) f |= PendingIntent.FLAG_IMMUTABLE;
        return f;
    }
}
