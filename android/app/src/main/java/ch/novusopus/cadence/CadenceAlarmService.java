package ch.novusopus.cadence;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;

/**
 * CadenceAlarmService — a short-lived foreground service that actually gets the
 * full-screen alarm screen in front of the user.
 *
 * Why a service and not just the receiver: on Android 14 a background activity
 * start (and a full-screen-intent takeover) from a plain BroadcastReceiver is
 * easily refused — more so under Battery Saver or a hardened ROM — so an alarm
 * fired while the phone is unlocked and in use could stay a mere heads-up until
 * tapped. An exact alarm (setAlarmClock) is allowed to start a foreground
 * service from the background, and a RUNNING foreground service holds a stronger,
 * longer-lived claim to launch an activity than the receiver's brief window. So
 * CadenceAlarmReceiver hands off to this: it goes foreground with the alarm's
 * full-screen notification (the fallback route) and then launches
 * CadenceAlarmActivity (the takeover route) from its own privileged context.
 *
 * It lives only as long as the alarm is on screen: the activity sends ACTION_STOP
 * when answered or snoozed, and the service clears its notification and stops.
 */
public class CadenceAlarmService extends Service {

    static final String ACTION_STOP = "ch.novusopus.cadence.alarm.STOP";

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopEverything();
            return START_NOT_STICKY;
        }
        if (intent == null) { stopEverything(); return START_NOT_STICKY; }

        int id = intent.getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0);
        String title = intent.getStringExtra(CadenceAlarmReceiver.EXTRA_TITLE);
        String body = intent.getStringExtra(CadenceAlarmReceiver.EXTRA_BODY);
        if (title == null) title = "Cadence";
        if (body == null) body = "";

        CadenceAlarmReceiver.ensureChannel(this);

        // The activity to take over with, and a PendingIntent to it carrying the
        // Android-14 background-activity-start opt-in.
        Intent activityIntent = new Intent(this, CadenceAlarmActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TASK
                    | Intent.FLAG_ACTIVITY_NO_USER_ACTION
                    | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS);
        CadenceAlarmReceiver.copyExtras(intent, activityIntent);

        Bundle balOpts = CadenceAlarmReceiver.balOptions();
        PendingIntent fsPi = (balOpts != null)
            ? PendingIntent.getActivity(this, id, activityIntent, CadenceAlarmReceiver.piFlags(), balOpts)
            : PendingIntent.getActivity(this, id, activityIntent, CadenceAlarmReceiver.piFlags());

        Notification notif = CadenceAlarmReceiver.buildAlarmNotification(this, title, body, fsPi);

        // Go foreground with the alarm notification (also the heads-up / full-screen
        // fallback). specialUse: this is a sideloaded alarm app, no Play review.
        boolean foreground = false;
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(id, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(id, notif);
            }
            foreground = true;
        } catch (Throwable t) {
            // Could not go foreground — still show the alarm the plain way so it
            // is never swallowed.
            try {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(id, notif);
            } catch (Throwable ignored) {}
        }

        // The takeover: launch the activity from this privileged context.
        try {
            if (balOpts != null) startActivity(activityIntent, balOpts);
            else startActivity(activityIntent);
        } catch (Throwable ignored) {}

        // If we never managed to go foreground there is nothing to keep alive.
        if (!foreground) stopSelf();
        return START_NOT_STICKY;
    }

    private void stopEverything() {
        try {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(Service.STOP_FOREGROUND_REMOVE);
            else stopForeground(true);
        } catch (Throwable ignored) {}
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
