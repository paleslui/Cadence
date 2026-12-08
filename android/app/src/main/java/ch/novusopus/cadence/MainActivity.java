package ch.novusopus.cadence;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Custom plugins must be registered before the bridge starts.
        registerPlugin(WidgetBridgePlugin.class);
        registerPlugin(AlarmBridgePlugin.class);
        super.onCreate(savedInstanceState);
        ensureEndingChannel();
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
