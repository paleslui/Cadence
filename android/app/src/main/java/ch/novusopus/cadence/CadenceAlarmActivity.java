package ch.novusopus.cadence;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.NumberPicker;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * The full-screen alarm. Shows over the lock screen, turns the screen on, and
 * rings/vibrates until the user answers:
 *
 *   swipe RIGHT  → "I'm on it / done": clear the alarm (stop, dismiss).
 *   swipe LEFT   → snooze: a small dialog to enter hours/minutes, then the
 *                  alarm is set again that far ahead and comes back.
 *
 * Buttons mirror the two gestures as a fallback. The look is deliberately plain
 * for now — logic first, polish later.
 */
public class CadenceAlarmActivity extends Activity {

    private MediaPlayer player;
    private Vibrator vibrator;
    private GestureDetector gestures;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        showOverLockScreen();

        Intent it = getIntent();
        String title = it.getStringExtra(CadenceAlarmReceiver.EXTRA_TITLE);
        String body = it.getStringExtra(CadenceAlarmReceiver.EXTRA_BODY);
        if (title == null) title = "Cadence";
        if (body == null) body = "";

        setContentView(buildUi(title, body));

        if (it.getBooleanExtra(CadenceAlarmReceiver.EXTRA_SOUND, true)) startSound();
        if (it.getBooleanExtra(CadenceAlarmReceiver.EXTRA_VIBRATE, true)) startVibration();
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

    private View buildUi(String title, String body) {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#1b1b2f"));
        int pad = dp(24);
        root.setPadding(pad, pad, pad, pad);

        TextView clock = new TextView(this);
        clock.setText(new SimpleDateFormat("h:mm a", Locale.getDefault()).format(new Date()));
        clock.setTextColor(Color.WHITE);
        clock.setTextSize(44);
        clock.setGravity(Gravity.CENTER);
        root.addView(clock);

        TextView t = new TextView(this);
        t.setText(title);
        t.setTextColor(Color.WHITE);
        t.setTextSize(24);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, dp(16), 0, 0);
        root.addView(t);

        if (!body.isEmpty()) {
            TextView bd = new TextView(this);
            bd.setText(body);
            bd.setTextColor(Color.parseColor("#c9c9e0"));
            bd.setTextSize(16);
            bd.setGravity(Gravity.CENTER);
            bd.setPadding(0, dp(8), 0, 0);
            root.addView(bd);
        }

        TextView hint = new TextView(this);
        hint.setText("Swipe right: I'm on it   ·   Swipe left: snooze");
        hint.setTextColor(Color.parseColor("#9a94a3"));
        hint.setTextSize(13);
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, dp(40), 0, dp(24));
        root.addView(hint);

        LinearLayout btns = new LinearLayout(this);
        btns.setOrientation(LinearLayout.HORIZONTAL);
        btns.setGravity(Gravity.CENTER);

        Button clear = new Button(this);
        clear.setText("I'm on it");
        clear.setOnClickListener(v -> clearAlarm());
        btns.addView(clear);

        Button snooze = new Button(this);
        snooze.setText("Snooze");
        snooze.setOnClickListener(v -> askSnooze());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.leftMargin = dp(16);
        btns.addView(snooze, lp);

        root.addView(btns);

        gestures = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onFling(MotionEvent e1, MotionEvent e2, float vx, float vy) {
                if (e1 == null || e2 == null) return false;
                float dx = e2.getX() - e1.getX();
                if (Math.abs(dx) > dp(80) && Math.abs(dx) > Math.abs(e2.getY() - e1.getY())) {
                    if (dx > 0) clearAlarm(); else askSnooze();
                    return true;
                }
                return false;
            }
        });
        root.setOnTouchListener((v, ev) -> gestures.onTouchEvent(ev));
        return root;
    }

    private void askSnooze() {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);
        int pad = dp(16);
        row.setPadding(pad, pad, pad, pad);

        NumberPicker hours = new NumberPicker(this);
        hours.setMinValue(0);
        hours.setMaxValue(23);
        NumberPicker mins = new NumberPicker(this);
        mins.setMinValue(0);
        mins.setMaxValue(59);
        mins.setValue(10);

        TextView h = new TextView(this);
        h.setText("h");
        h.setPadding(dp(8), 0, dp(16), 0);
        TextView m = new TextView(this);
        m.setText("min");
        m.setPadding(dp(8), 0, 0, 0);

        row.addView(hours);
        row.addView(h);
        row.addView(mins);
        row.addView(m);

        new AlertDialog.Builder(this)
            .setTitle("Snooze for")
            .setView(row)
            .setPositiveButton("Snooze", (d, w) -> {
                int total = hours.getValue() * 60 + mins.getValue();
                if (total <= 0) total = 1;
                snooze(total);
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    private void snooze(int minutes) {
        stopSoundAndVibration();
        Intent it = getIntent();
        int id = it.getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0);
        long at = System.currentTimeMillis() + (long) minutes * 60_000L;

        Intent fire = new Intent(this, CadenceAlarmReceiver.class)
            .setAction(CadenceAlarmReceiver.ACTION_FIRE);
        CadenceAlarmReceiver.copyExtras(it, fire);
        PendingIntent pi = PendingIntent.getBroadcast(this, id, fire, CadenceAlarmReceiver.piFlags());

        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am != null) {
            try {
                PendingIntent show = PendingIntent.getActivity(this, id,
                    new Intent(this, MainActivity.class), CadenceAlarmReceiver.piFlags());
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), pi);
            } catch (Exception e) {
                try { am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi); } catch (Exception ignored) {}
            }
        }
        dismissNotification(id);
        finish();
    }

    private void clearAlarm() {
        stopSoundAndVibration();
        dismissNotification(getIntent().getIntExtra(CadenceAlarmReceiver.EXTRA_ID, 0));
        finish();
    }

    private void dismissNotification(int id) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) { try { nm.cancel(id); } catch (Exception ignored) {} }
    }

    private void startSound() {
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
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
            player.setLooping(true);
            player.prepare();
            player.start();
        } catch (Exception ignored) {
            player = null;
        }
    }

    private void startVibration() {
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator == null || !vibrator.hasVibrator()) return;
        long[] pattern = {0, 700, 700};
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
            } else {
                vibrator.vibrate(pattern, 0);
            }
        } catch (Exception ignored) {}
    }

    private void stopSoundAndVibration() {
        if (player != null) {
            try { player.stop(); player.release(); } catch (Exception ignored) {}
            player = null;
        }
        if (vibrator != null) {
            try { vibrator.cancel(); } catch (Exception ignored) {}
        }
    }

    @Override
    protected void onDestroy() {
        stopSoundAndVibration();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        // Back must not silently dismiss an alarm — ignore it. Answer by
        // swiping (or the buttons).
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }
}
