package ch.novusopus.cadence;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

/**
 * CadenceAlarmService — the foreground service that makes a full-screen alarm
 * actually work even while the phone is unlocked and in use.
 *
 * The hard truth: on Android 14 — and strictly on GrapheneOS — a background
 * activity start is refused while another app is in the foreground, so the
 * alarm screen (CadenceAlarmActivity) can't always take over on the spot. If
 * the sound lived only in that activity, an in-use alarm would be SILENT. So
 * the sound and vibration live HERE: the service rings regardless, and the
 * notification carries Dismiss/Snooze actions so the alarm is answerable from
 * the shade when the screen can't be taken over. The full-screen intent still
 * takes over the moment the phone is locked or the screen goes off.
 *
 * Coordination with the activity: when the activity DOES manage to show (locked
 * / screen-off), it sends ACTION_STOP here on creation — it owns the sound and
 * the UI from then on — so this service never double-rings. To avoid a flash of
 * double sound in that case, the service's own ring is armed on a short delay;
 * if the activity takes over first, the delayed ring is cancelled before it
 * ever starts.
 */
public class CadenceAlarmService extends Service {

    static final String ACTION_STOP = "ch.novusopus.cadence.alarm.STOP";
    static final String ACTION_SNOOZE = "ch.novusopus.cadence.alarm.SNOOZE";
    static final String EXTRA_SNOOZE_MIN = "cadence.alarm.snoozeMin";

    // Give the activity a moment to take over (locked case) before the service
    // starts ringing itself, so the two never overlap.
    private static final long RING_DELAY_MS = 900L;

    // The silent gap between repeats for gentle (notification-tone) classes.
    private static final long GAP_MS = 1000L;

    private MediaPlayer player;
    private Vibrator vibrator;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable ringRunnable;
    private Runnable gapRunnable;      // pending "play again after the gap" for gentle classes
    private boolean gapLoop;           // this alarm rings with a gap between repeats, not a seamless loop
    private int currentId = 0;
    // The sound to loop, read from this alarm's class channel (so the user's
    // per-class choice in Android settings wins). Null means they set the class
    // to silent — the ring respects that.
    private Uri soundUri;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        if (ACTION_STOP.equals(action)) { stopEverything(); return START_NOT_STICKY; }
        if (ACTION_SNOOZE.equals(action)) {
            int minutes = intent.getIntExtra(EXTRA_SNOOZE_MIN, 10);
            reschedule(intent, minutes <= 0 ? 10 : minutes);
            stopEverything();
            return START_NOT_STICKY;
        }
        // The day-review notification's "Öffnen" action no longer routes through
        // the service: it launches MainActivity directly (see buildNotification),
        // because a service-started activity triggered by a notification tap is
        // blocked on Android 12+. MainActivity then sends ACTION_STOP here.
        if (intent == null) { stopEverything(); return START_NOT_STICKY; }

        // FIRE.
        final int id = intent.getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0);
        currentId = id;
        soundUri = CadenceAlarmReceiver.soundUriFor(this, intent);   // this class's chosen sound
        gapLoop = CadenceAlarmReceiver.gapRing(intent);              // gentle classes pause between repeats
        String title = intent.getStringExtra(CadenceAlarmReceiver.EXTRA_TITLE);
        String body = intent.getStringExtra(CadenceAlarmReceiver.EXTRA_BODY);
        if (title == null) title = "Cadence";
        if (body == null) body = "";

        final boolean soundOn = intent.getBooleanExtra(CadenceAlarmReceiver.EXTRA_SOUND, true);
        final boolean vibrateOn = intent.getBooleanExtra(CadenceAlarmReceiver.EXTRA_VIBRATE, true);
        final long[] vibPattern = parsePattern(intent.getStringExtra(CadenceAlarmReceiver.EXTRA_VIBRATION));
        final boolean reviewAllDone = isReviewAllDone(intent);

        CadenceAlarmReceiver.ensureChannels(this);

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

        Notification notif = buildNotification(intent, id, title, body, fsPi);

        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(id, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(id, notif);
            }
        } catch (Throwable t) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(id, notif);
            } catch (Throwable ignored) {}
        }

        // The takeover is launched by CadenceAlarmReceiver, in the exact alarm's
        // background-activity-start window (reliable when the screen is off); the
        // notification's full-screen intent (fsPi) is the system's own route to
        // the same screen. The service's job is the ring and the notification.

        // Arm the ring. If the activity takes over, it sends ACTION_STOP and this
        // never fires; if it can't (in use), the alarm still rings loudly here.
        cancelRing();
        ringRunnable = () -> ring(soundOn, vibrateOn, vibPattern, reviewAllDone);
        handler.postDelayed(ringRunnable, RING_DELAY_MS);

        return START_NOT_STICKY;
    }

    // --- the notification, with Dismiss / Snooze actions ---

    private Notification buildNotification(Intent src, int id, String title, String body, PendingIntent fsPi) {
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(this, CadenceAlarmReceiver.channelFor(src));
            // Silence the channel's own one-shot on post (we loop its sound
            // ourselves) — the group with GROUP_ALERT_SUMMARY and no summary.
            b.setGroup(CadenceAlarmReceiver.ALARM_GROUP);
            b.setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY);
        } else {
            b = new Notification.Builder(this);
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

        PendingIntent dismissPi = PendingIntent.getService(this, id * 4 + 1,
            new Intent(this, CadenceAlarmService.class).setAction(ACTION_STOP),
            CadenceAlarmReceiver.piFlags());

        Intent snoozeIntent = new Intent(this, CadenceAlarmService.class).setAction(ACTION_SNOOZE);
        CadenceAlarmReceiver.copyExtras(src, snoozeIntent);
        snoozeIntent.putExtra(EXTRA_SNOOZE_MIN, 10);
        PendingIntent snoozePi = PendingIntent.getService(this, id * 4 + 2, snoozeIntent,
            CadenceAlarmReceiver.piFlags());

        b.addAction(0, "Dismiss", dismissPi);
        // The day review (checklist) also offers a jump into the app, between
        // Dismiss and Snooze — the same action the full-screen screen carries.
        //
        // This launches MainActivity DIRECTLY (getActivity), not via the service:
        // on Android 12+ an activity started from a service/receiver that a
        // notification tap triggered is blocked (the notification-trampoline
        // restriction), which is exactly why routing "Öffnen" through the
        // service's ACTION_OPEN opened nothing. A notification action that
        // targets an activity is the sanctioned path and runs it reliably.
        // MainActivity reads EXTRA_STOP_ALARM_ID and stands the alarm down.
        if ("review".equals(src.getStringExtra(CadenceAlarmReceiver.EXTRA_MODE))) {
            Intent openIntent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(MainActivity.EXTRA_STOP_ALARM_ID, id);
            PendingIntent openPi = PendingIntent.getActivity(this, id * 4 + 3, openIntent,
                CadenceAlarmReceiver.piFlags());
            b.addAction(0, "Öffnen", openPi);
        }
        b.addAction(0, "Snooze 10 min", snoozePi);
        return b.build();
    }

    // --- sound + vibration (owned here so an in-use alarm still rings) ---

    private void ring(boolean soundOn, boolean vibrateOn, long[] vibPattern, boolean reviewAllDone) {
        // The all-done day review celebrates once instead of nagging.
        if (reviewAllDone) {
            if (soundOn) playVictory();
            if (vibrateOn) vibrateOnce();
            return;
        }
        if (soundOn) startSound();
        if (vibrateOn) startVibration(vibPattern);
    }

    private void startSound() {
        try {
            // The class channel's sound (soundUri) wins. Null means the user set
            // this class to silent in Android settings — then don't ring.
            Uri uri = soundUri;
            if (uri == null) return;
            player = new MediaPlayer();
            player.setDataSource(this, uri);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            } else {
                player.setAudioStreamType(AudioManager.STREAM_ALARM);
            }
            if (gapLoop) {
                // Gentle classes: play once, then (on completion) wait GAP_MS of
                // silence and play again — a softer cadence than a seamless loop.
                player.setLooping(false);
                player.setOnCompletionListener(mp -> scheduleGapReplay());
            } else {
                player.setLooping(true);
            }
            player.prepare();
            player.start();
        } catch (Exception ignored) { player = null; }
    }

    // After a gentle class's sound finishes, wait the silent gap, then replay it
    // from the start. Cancelled by cancelGap() when the alarm is answered.
    private void scheduleGapReplay() {
        cancelGap();
        gapRunnable = () -> {
            try {
                if (player != null) { player.seekTo(0); player.start(); }
            } catch (Exception ignored) {}
        };
        handler.postDelayed(gapRunnable, GAP_MS);
    }

    private void cancelGap() {
        if (gapRunnable != null) { handler.removeCallbacks(gapRunnable); gapRunnable = null; }
    }

    private void playVictory() {
        try {
            player = MediaPlayer.create(this, R.raw.cadence_victory);
            if (player == null) { startSound(); return; }
            player.setLooping(false);
            player.start();
        } catch (Exception e) { player = null; startSound(); }
    }

    private void startVibration(long[] vibPattern) {
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator == null || !vibrator.hasVibrator()) return;
        long[] pattern = (vibPattern != null && vibPattern.length >= 2) ? vibPattern : new long[]{ 0, 700, 700 };
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
            } else {
                vibrator.vibrate(pattern, 0);
            }
        } catch (Exception ignored) {}
    }

    private void vibrateOnce() {
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator == null || !vibrator.hasVibrator()) return;
        long[] pattern = { 0, 110, 70, 110, 70, 220 };
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
            } else {
                vibrator.vibrate(pattern, -1);
            }
        } catch (Exception ignored) {}
    }

    private long[] parsePattern(String csv) {
        if (csv == null || csv.isEmpty()) return null;
        try {
            String[] parts = csv.split(",");
            long[] out = new long[parts.length];
            for (int i = 0; i < parts.length; i++) {
                long v = Long.parseLong(parts[i].trim());
                out[i] = Math.max(0, Math.min(v, 5000));
            }
            return out.length >= 2 ? out : null;
        } catch (Exception e) { return null; }
    }

    private boolean isReviewAllDone(Intent intent) {
        if (!"review".equals(intent.getStringExtra(CadenceAlarmReceiver.EXTRA_MODE))) return false;
        String json = intent.getStringExtra(CadenceAlarmReceiver.EXTRA_CHECKLIST);
        if (json == null || json.isEmpty()) return false;
        try {
            org.json.JSONArray arr = new org.json.JSONArray(json);
            if (arr.length() == 0) return false;
            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject o = arr.optJSONObject(i);
                if (o != null && !o.optBoolean("d", false)) return false;
            }
            return true;
        } catch (Exception e) { return false; }
    }

    // --- snooze: re-arm the same alarm a few minutes out ---

    private void reschedule(Intent src, int minutes) {
        int id = src.getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0);
        long at = System.currentTimeMillis() + (long) minutes * 60_000L;

        Intent fire = new Intent(this, CadenceAlarmReceiver.class).setAction(CadenceAlarmReceiver.ACTION_FIRE);
        CadenceAlarmReceiver.copyExtras(src, fire);
        PendingIntent pi = PendingIntent.getBroadcast(this, id, fire, CadenceAlarmReceiver.piFlags());

        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            PendingIntent show = PendingIntent.getActivity(this, id,
                new Intent(this, MainActivity.class), CadenceAlarmReceiver.piFlags());
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), pi);
        } catch (Exception e) {
            try { am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi); } catch (Exception ignored) {}
        }
    }

    // --- teardown ---

    private void cancelRing() {
        if (ringRunnable != null) { handler.removeCallbacks(ringRunnable); ringRunnable = null; }
    }

    private void stopFeedback() {
        cancelRing();
        cancelGap();
        if (player != null) { try { player.stop(); player.release(); } catch (Exception ignored) {} player = null; }
        if (vibrator != null) { try { vibrator.cancel(); } catch (Exception ignored) {} }
    }

    private void stopEverything() {
        stopFeedback();
        try {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(Service.STOP_FOREGROUND_REMOVE);
            else stopForeground(true);
        } catch (Throwable ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        stopFeedback();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
