package ch.novusopus.cadence;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.File;

/**
 * The full-screen alarm. Shows over the lock screen, turns the screen on, and
 * rings/vibrates until the user answers — drag the handle (CadenceAlarmView):
 *
 *   RIGHT, to the check  → "I'm on it": the screen collapses into the mark,
 *                          revealing what's behind, and the alarm is cleared.
 *   LEFT, to the "z"      → snooze: the sound stops and a small timer appears;
 *                          pick hours/minutes, and only then does the screen
 *                          collapse into the mark and the alarm is set again.
 *
 * Look lives in CadenceAlarmView; this owns the sound/vibration, the snooze
 * timer, and the (re)scheduling.
 */
public class CadenceAlarmActivity extends Activity implements CadenceAlarmView.Listener {

    private static final int GOLD = 0xFFE0A458;
    private static final int INK = 0xFFF4F1EA;
    private static final int MUTED = 0xFF8A8694;

    private static final long GAP_MS = 1000L;   // silent gap between repeats for gentle classes

    private MediaPlayer player;
    private Vibrator vibrator;
    private CadenceAlarmView view;
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private Runnable gapRunnable;       // pending "play again after the gap" for gentle classes
    private boolean gapLoop;            // this alarm rings with a gap between repeats, not a seamless loop
    private boolean soundOn = true, vibrateOn = true;
    private long[] vibPattern = null;   // per-alarm vibration waveform (null = default)
    private android.net.Uri soundUri;   // this alarm's class-channel sound (null = silenced)
    private boolean reviewAllDone = false;   // day review, everything ticked → celebrate
    private View overlay;
    private int snoozeH = 0, snoozeM = 10;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        showOverLockScreen();

        Intent it = getIntent();
        String title = orDefault(it.getStringExtra(CadenceAlarmReceiver.EXTRA_TITLE), "Cadence");
        String body = orDefault(it.getStringExtra(CadenceAlarmReceiver.EXTRA_BODY), "");
        soundOn = it.getBooleanExtra(CadenceAlarmReceiver.EXTRA_SOUND, true);
        vibrateOn = it.getBooleanExtra(CadenceAlarmReceiver.EXTRA_VIBRATE, true);
        vibPattern = parsePattern(it.getStringExtra(CadenceAlarmReceiver.EXTRA_VIBRATION));
        soundUri = CadenceAlarmReceiver.soundUriFor(this, it);   // this class's chosen sound
        gapLoop = CadenceAlarmReceiver.gapRing(it);              // gentle classes pause between repeats

        boolean review = "review".equals(it.getStringExtra(CadenceAlarmReceiver.EXTRA_MODE));
        if (review) {
            java.util.List<CadenceAlarmView.Item> items = parseChecklist(it.getStringExtra(CadenceAlarmReceiver.EXTRA_CHECKLIST));
            boolean done = !items.isEmpty();
            for (CadenceAlarmView.Item x : items) if (!x.done) { done = false; break; }
            reviewAllDone = done;
            view = new CadenceAlarmView(this, title, body, items, done);
        } else {
            view = new CadenceAlarmView(this, title, body);
        }
        view.setListener(this);
        setContentView(view);

        String image = it.getStringExtra(CadenceAlarmReceiver.EXTRA_IMAGE);
        if (image != null && !image.isEmpty()) loadWallpaper(image);

        // The screen was taken over, so stand the foreground service's safety-net
        // ring down before it starts — this activity owns the sound and the UI
        // from here. (In use, where this activity can't show, the service rings
        // instead.) Harmless no-op if no service is running.
        try {
            startService(new Intent(this, CadenceAlarmService.class).setAction(CadenceAlarmService.ACTION_STOP));
        } catch (Throwable ignored) {}

        startAlarmFeedback();
    }

    // The alarm's own wallpaper (reminders module), from the app's data dir.
    // Decoded small on a background thread — a soft, frosted backdrop (the view
    // stretches it) rather than a sharp photo, and cheap on memory.
    private void loadWallpaper(String name) {
        new Thread(() -> {
            final Bitmap b = decodeSoft(name);
            if (b != null) runOnUiThread(() -> { if (view != null) view.setBackgroundBitmap(b); });
        }).start();
    }

    private Bitmap decodeSoft(String name) {
        try {
            File f = new File(getFilesDir(), name);
            if (!f.exists()) return null;
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getAbsolutePath(), bounds);
            int min = Math.min(bounds.outWidth, bounds.outHeight);
            if (min <= 0) return null;
            int sample = 1;
            while (min / (sample * 2) >= 220) sample *= 2;   // downscale → soft
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            return BitmapFactory.decodeFile(f.getAbsolutePath(), opts);
        } catch (Throwable e) {
            return null;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    private void showOverLockScreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
    }

    // --- CadenceAlarmView.Listener ---

    @Override
    public void onCommitRight(float cx, float cy) {
        stopAlarmFeedback();
        int id = getIntent().getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0);
        view.revealDismiss(cx, cy, () -> { dismissNotification(id); finishAndRemoveTask(); });
    }

    @Override
    public void onCommitLeft(float cx, float cy) {
        // Engaged with snooze — stop the noise while choosing; resume on cancel.
        stopAlarmFeedback();
        showSnoozeOverlay();
    }

    @Override
    public void onOpenApp() {
        // Day review: clear the alarm and open Cadence so the user can work the
        // checklist. Behind the keyguard it waits until they unlock, as expected.
        stopAlarmFeedback();
        int id = getIntent().getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0);
        dismissNotification(id);
        try {
            Intent i = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
        } catch (Throwable ignored) {}
        finishAndRemoveTask();
    }

    // --- the snooze timer, shown in place before the reveal ---

    private void showSnoozeOverlay() {
        FrameLayout wrap = new FrameLayout(this);
        wrap.setBackgroundColor(0xCC000000);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setBackgroundColor(0xFF201E26);
        int pad = dp(22);
        card.setPadding(pad, pad, pad, pad);

        TextView head = new TextView(this);
        head.setText("Snooze for"); head.setTextColor(INK); head.setTextSize(18);
        head.setGravity(Gravity.CENTER); head.setPadding(0, 0, 0, dp(16));
        card.addView(head);

        LinearLayout steppers = new LinearLayout(this);
        steppers.setOrientation(LinearLayout.HORIZONTAL);
        steppers.setGravity(Gravity.CENTER);
        steppers.addView(buildStepper("h", snoozeH, 0, 23, true));
        TextView gap = new TextView(this); gap.setWidth(dp(24)); steppers.addView(gap);
        steppers.addView(buildStepper("min", snoozeM, 0, 59, false));
        card.addView(steppers);

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER);
        actions.setPadding(0, dp(22), 0, 0);
        TextView cancel = textButton("Cancel", MUTED);
        cancel.setOnClickListener(v -> { removeOverlay(); startAlarmFeedback(); view.resetHandle(); });
        TextView ok = textButton("Snooze", GOLD);
        ok.setOnClickListener(v -> doSnooze());
        actions.addView(cancel);
        TextView gap2 = new TextView(this); gap2.setWidth(dp(20)); actions.addView(gap2);
        actions.addView(ok);
        card.addView(actions);

        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cardLp.gravity = Gravity.CENTER;
        wrap.addView(card, cardLp);

        overlay = wrap;
        addContentView(wrap, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        wrap.setAlpha(0f);
        wrap.animate().alpha(1f).setDuration(160).start();
    }

    private void doSnooze() {
        int minutes = snoozeH * 60 + snoozeM;
        if (minutes <= 0) minutes = 1;
        final int m = minutes;
        removeOverlay();
        int id = getIntent().getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0);
        float[] c = view.leftIconCenter();
        view.revealDismiss(c[0], c[1], () -> { reschedule(m); dismissNotification(id); finishAndRemoveTask(); });
    }

    private void removeOverlay() {
        if (overlay != null) {
            ViewGroup parent = (ViewGroup) overlay.getParent();
            if (parent != null) parent.removeView(overlay);
            overlay = null;
        }
    }

    private void reschedule(int minutes) {
        Intent it = getIntent();
        int id = it.getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0);
        long at = System.currentTimeMillis() + (long) minutes * 60_000L;

        Intent fire = new Intent(this, CadenceAlarmReceiver.class).setAction(CadenceAlarmReceiver.ACTION_FIRE);
        CadenceAlarmReceiver.copyExtras(it, fire);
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

    // --- a plain +/- stepper that matches the alarm's look ---

    private View buildStepper(String label, int initial, int min, int max, boolean isHours) {
        LinearLayout colv = new LinearLayout(this);
        colv.setOrientation(LinearLayout.VERTICAL);
        colv.setGravity(Gravity.CENTER);

        final int[] val = { initial };
        if (isHours) snoozeH = initial; else snoozeM = initial;

        TextView up = chevron("+");
        TextView num = new TextView(this);
        num.setText(String.valueOf(val[0])); num.setTextColor(INK); num.setTextSize(42);
        num.setGravity(Gravity.CENTER); num.setPadding(dp(18), dp(2), dp(18), dp(2));
        TextView down = chevron("−");
        TextView lbl = new TextView(this);
        lbl.setText(label); lbl.setTextColor(MUTED); lbl.setTextSize(13); lbl.setGravity(Gravity.CENTER);

        up.setOnClickListener(v -> {
            if (val[0] < max) { val[0]++; num.setText(String.valueOf(val[0])); if (isHours) snoozeH = val[0]; else snoozeM = val[0]; }
        });
        down.setOnClickListener(v -> {
            if (val[0] > min) { val[0]--; num.setText(String.valueOf(val[0])); if (isHours) snoozeH = val[0]; else snoozeM = val[0]; }
        });

        colv.addView(up);
        colv.addView(num);
        colv.addView(down);
        colv.addView(lbl);
        return colv;
    }

    private TextView chevron(String s) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextColor(GOLD); t.setTextSize(28); t.setGravity(Gravity.CENTER);
        t.setPadding(dp(18), dp(2), dp(18), dp(2));
        return t;
    }

    private TextView textButton(String s, int color) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextColor(color); t.setTextSize(16); t.setGravity(Gravity.CENTER);
        t.setPadding(dp(18), dp(10), dp(18), dp(10));
        return t;
    }

    // --- sound + vibration, looping until answered ---

    private void startAlarmFeedback() {
        // The all-done day review celebrates instead of nagging: a single victory
        // chime and a short cheer of a buzz, not the looping alarm.
        if (reviewAllDone) {
            if (soundOn) playVictory();
            if (vibrateOn) vibrateOnce();
            return;
        }
        if (soundOn) startSound();
        if (vibrateOn) startVibration();
    }

    // A one-shot victory chime (res/raw/cadence_victory). Falls back to the
    // ordinary alarm sound if the asset is somehow missing.
    private void playVictory() {
        try {
            player = MediaPlayer.create(this, R.raw.cadence_victory);
            if (player == null) { startSound(); return; }
            player.setLooping(false);
            player.start();
        } catch (Exception e) {
            player = null;
            startSound();
        }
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

    // review mode: JSON [{t,d}] → the checklist rows.
    private java.util.List<CadenceAlarmView.Item> parseChecklist(String json) {
        java.util.List<CadenceAlarmView.Item> out = new java.util.ArrayList<>();
        if (json == null || json.isEmpty()) return out;
        try {
            org.json.JSONArray arr = new org.json.JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                out.add(new CadenceAlarmView.Item(o.optString("t", ""), o.optBoolean("d", false)));
            }
        } catch (Exception ignored) { /* a malformed list shows as just the title */ }
        return out;
    }

    private void startSound() {
        try {
            // The class channel's sound (soundUri). Null means this class is set
            // to silent in Android settings — then no ring.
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
        } catch (Exception ignored) {
            player = null;
        }
    }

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

    // A comma-separated waveform (ms, off-first) from the alarm → a long[].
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

    private void startVibration() {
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

    private void stopAlarmFeedback() {
        cancelGap();
        if (player != null) {
            try { player.stop(); player.release(); } catch (Exception ignored) {}
            player = null;
        }
        if (vibrator != null) {
            try { vibrator.cancel(); } catch (Exception ignored) {}
        }
    }

    private void dismissNotification(int id) {
        // Stop the foreground alarm service, which clears its ongoing
        // notification (a foreground notification can't be dismissed with
        // nm.cancel while the service holds it).
        try {
            Intent stop = new Intent(this, CadenceAlarmService.class).setAction(CadenceAlarmService.ACTION_STOP);
            startService(stop);
        } catch (Throwable ignored) {}
        // And cancel the plain notification too, for the inline-fallback path
        // where no service ever ran.
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) { try { nm.cancel(id); } catch (Exception ignored) {} }
    }

    @Override
    protected void onDestroy() {
        stopAlarmFeedback();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        // Back must not silently dismiss an alarm — answer with the handle.
    }

    private static String orDefault(String s, String d) { return s == null ? d : s; }

    private int dp(int v) { return (int) (v * getResources().getDisplayMetrics().density); }
}
