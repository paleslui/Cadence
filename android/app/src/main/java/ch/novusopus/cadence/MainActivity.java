package ch.novusopus.cadence;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // Set by the day-review notification's "Öffnen" action (CadenceAlarmService).
    // That action launches this activity DIRECTLY — the notification-trampoline
    // restriction (Android 12+) blocks the old route of starting the app from the
    // service — and carries the alarm's id so we can stand the alarm down here,
    // the way the full-screen screen's own "In der App öffnen" button does.
    public static final String EXTRA_STOP_ALARM_ID = "cadence.alarm.stopId";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Custom plugins must be registered before the bridge starts.
        registerPlugin(WidgetBridgePlugin.class);
        registerPlugin(AlarmBridgePlugin.class);
        super.onCreate(savedInstanceState);
        ensureEndingChannel();
        // Create / migrate the per-class alarm channels on launch too, not only
        // when an alarm fires — so a fresh build's channel changes (e.g. a class
        // switching to notification tones) take effect as soon as the app opens.
        CadenceAlarmReceiver.ensureChannels(this);
        handleAlarmOpen(getIntent());
    }

    // The app was already running: CLEAR_TOP | SINGLE_TOP brings it forward and
    // delivers the open intent here instead of a fresh onCreate.
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAlarmOpen(intent);
    }

    // Opened from the day-review notification's "Öffnen" action: stop the ringing
    // alarm (the foreground service, which clears its ongoing notification) and
    // clear the plain notification for the inline-fallback path. Opening the app
    // is this activity simply being here; the bridge then shows the dashboard.
    private void handleAlarmOpen(Intent intent) {
        if (intent == null || !intent.hasExtra(EXTRA_STOP_ALARM_ID)) return;
        int id = intent.getIntExtra(EXTRA_STOP_ALARM_ID, -1);
        try {
            startService(new Intent(this, CadenceAlarmService.class)
                .setAction(CadenceAlarmService.ACTION_STOP));
        } catch (Throwable ignored) {}
        if (id >= 0) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) { try { nm.cancel(id); } catch (Exception ignored) {} }
        }
    }

    // The "ending soon" channel the calendar's end nudge rides on. Its sound and
    // vibration are set once, HERE (a channel's are fixed at creation), so they
    // are distinct from everything else and the user can retune them in Android
    // settings. A quiet, brief heads-up — not an alarm — so it stays at DEFAULT
    // importance and never bypasses Do-Not-Disturb.
    private void ensureEndingChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel("cadence_ending") != null) return;
        NotificationChannel ch = new NotificationChannel(
            "cadence_ending", "Ending soon", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("A quiet heads-up when a timed event is reaching its end.");
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[]{ 0, 90, 60, 90 });
        try {
            Uri sound = Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.cadence_ending);
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            ch.setSound(sound, attrs);
        } catch (Exception ignored) { /* keep the channel's default sound */ }
        nm.createNotificationChannel(ch);
    }
}
