package ch.novusopus.cadence;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewAnimationUtils;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/**
 * The full-screen alarm's look and its one gesture: a handle in the middle you
 * drag toward one of two minimalist marks — left to snooze (a "z"), right to
 * clear (a check). Past the threshold the whole screen collapses into that mark
 * (a circular reveal) to show what's behind; the snooze path shows its timer
 * first (handled by the activity) and reveals only after you confirm.
 *
 * Black with a faint gold edge-glow and white text — Cadence's palette. Drawn by
 * hand so the alarm carries no layout or theme resources of its own.
 */
public class CadenceAlarmView extends FrameLayout {

    public interface Listener {
        void onCommitRight(float cx, float cy); // "I'm on it" — cx,cy = reveal centre
        void onCommitLeft(float cx, float cy);  // snooze requested
        void onOpenApp();                        // day review: jump straight into the app
    }

    private static final int GOLD = 0xE0A458;
    private static final int GOLD_FULL = 0xFFE0A458; // opaque, for text/marks
    private static final int INK = 0xFFF4F1EA;      // near-white text
    private static final int MUTED = 0xFF8A8694;

    private Listener listener;
    private List<Item> reviewItems;                 // day-review mode: the checklist
    private boolean allDone;                         // review mode: everything ticked
    private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bmpPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final RectF dst = new RectF();
    private Bitmap bg;          // the alarm's own (blurred) wallpaper, or null

    private View handle;
    private IconMark leftIcon, rightIcon;
    private FrameLayout track;

    private float downX, startTx, maxTx;

    public CadenceAlarmView(Context c, String title, String body) {
        super(c);
        setWillNotDraw(false);
        setBackgroundColor(Color.BLACK);
        build(title, body);
    }

    // Day-review mode: the whole screen is the day's checklist in a glass panel,
    // with the same swipe track below. `allDone` turns it into a celebration.
    public CadenceAlarmView(Context c, String title, String body, List<Item> items, boolean allDone) {
        super(c);
        setWillNotDraw(false);
        setBackgroundColor(Color.BLACK);
        this.reviewItems = items;
        this.allDone = allDone;
        buildReview(title, body);
        if (allDone) startConfetti();
    }

    public void setListener(Listener l) { this.listener = l; }

    /** One checklist row for day-review mode. */
    public static class Item {
        public final String title;
        public final boolean done;
        public Item(String title, boolean done) { this.title = title; this.done = done; }
    }

    /** The alarm's own wallpaper (already small/soft); null keeps the gold look. */
    public void setBackgroundBitmap(Bitmap b) { bg = b; invalidate(); }

    @Override
    protected void onDraw(Canvas canvas) {
        int w = getWidth(), h = getHeight();
        if (w == 0 || h == 0) { super.onDraw(canvas); return; }
        if (bg != null && !bg.isRecycled()) {
            // Cover: scale the (small, soft) wallpaper to fill, centre-cropped —
            // stretched up it reads as frosted glass; a scrim keeps text legible.
            float bw = bg.getWidth(), bh = bg.getHeight();
            float scale = Math.max(w / bw, h / bh);
            float dw = bw * scale, dh = bh * scale;
            float left = (w - dw) / 2f, top = (h - dh) / 2f;
            dst.set(left, top, left + dw, top + dh);
            canvas.drawBitmap(bg, null, dst, bmpPaint);
            canvas.drawColor(0x73000000);
        } else {
            // transparent centre → a faint gold wash at the very edge
            float r = Math.max(w, h) * 0.72f;
            bgPaint.setShader(new RadialGradient(w / 2f, h / 2f, r,
                new int[]{ 0x00000000, 0x00000000, (0x33 << 24) | GOLD },
                new float[]{ 0f, 0.82f, 1f }, Shader.TileMode.CLAMP));
            canvas.drawRect(0, 0, w, h, bgPaint);
        }
        super.onDraw(canvas);
    }

    private GradientDrawable frostedPanel() {
        GradientDrawable g = new GradientDrawable();
        g.setColor(0x24FFFFFF);                 // translucent white — milk glass
        g.setCornerRadius(dp(24));
        g.setStroke(Math.max(1, dp(1) / 2), 0x3DFFFFFF);
        return g;
    }

    private void build(String title, String body) {
        LinearLayout col = new LinearLayout(getContext());
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);

        TextView clock = new TextView(getContext());
        clock.setText(new SimpleDateFormat("h:mm a", Locale.getDefault()).format(new Date()));
        clock.setTextColor(INK); clock.setTextSize(52); clock.setGravity(Gravity.CENTER);
        col.addView(clock);

        TextView t = new TextView(getContext());
        t.setText(title); t.setTextColor(INK); t.setTextSize(24); t.setGravity(Gravity.CENTER);
        t.setPadding(dp(24), dp(14), dp(24), 0);
        col.addView(t);

        if (body != null && !body.isEmpty()) {
            TextView bd = new TextView(getContext());
            bd.setText(body); bd.setTextColor(MUTED); bd.setTextSize(15); bd.setGravity(Gravity.CENTER);
            bd.setPadding(dp(24), dp(10), dp(24), 0);
            col.addView(bd);
        }

        col.setBackground(frostedPanel());
        col.setPadding(dp(26), dp(22), dp(26), dp(24));
        LayoutParams colLp = new LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        colLp.gravity = Gravity.CENTER_HORIZONTAL;
        colLp.topMargin = dp(120);
        colLp.leftMargin = dp(28); colLp.rightMargin = dp(28);
        addView(col, colLp);

        LinearLayout bottom = buildBottom();
        LayoutParams bottomLp = new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bottomLp.gravity = Gravity.BOTTOM;
        bottomLp.bottomMargin = dp(40); bottomLp.leftMargin = dp(20); bottomLp.rightMargin = dp(20);
        addView(bottom, bottomLp);
    }

    // The day-review layout: the day's checklist in one glass panel (scrollable),
    // the swipe track beneath it. The background and swipe are the same alarm.
    private void buildReview(String title, String body) {
        LinearLayout root = new LinearLayout(getContext());
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(22), dp(64), dp(22), dp(34));

        ScrollView scroll = new ScrollView(getContext());

        LinearLayout panel = new LinearLayout(getContext());
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackground(frostedPanel());
        panel.setPadding(dp(22), dp(20), dp(22), dp(18));

        TextView t = new TextView(getContext());
        t.setText(title); t.setTextColor(INK); t.setTextSize(26);
        panel.addView(t);

        if (body != null && !body.isEmpty()) {
            TextView bd = new TextView(getContext());
            bd.setText(body); bd.setTextColor(allDone ? GOLD_FULL : MUTED); bd.setTextSize(15);
            bd.setPadding(0, dp(6), 0, dp(14));
            panel.addView(bd);
        }

        if (reviewItems != null) {
            for (Item it : reviewItems) {
                LinearLayout row = new LinearLayout(getContext());
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setGravity(Gravity.CENTER_VERTICAL);
                row.setPadding(0, dp(7), 0, dp(7));

                TextView mark = new TextView(getContext());
                mark.setText(it.done ? "✓" : "○");   // ✓ or ○
                mark.setTextColor(it.done ? GOLD_FULL : MUTED);
                mark.setTextSize(18);
                mark.setWidth(dp(30));
                row.addView(mark);

                TextView label = new TextView(getContext());
                label.setText(it.title == null ? "" : it.title);
                label.setTextColor(it.done ? MUTED : INK);
                label.setTextSize(16);
                if (it.done) label.setPaintFlags(label.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
                row.addView(label, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

                panel.addView(row);
            }
        }

        scroll.addView(panel);
        root.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // A way straight into the app from the day's checklist — tap to open
        // Cadence and work the list, instead of only swiping the alarm away.
        TextView openBtn = new TextView(getContext());
        openBtn.setText("In der App öffnen");
        openBtn.setTextColor(GOLD_FULL);
        openBtn.setTextSize(15);
        openBtn.setGravity(Gravity.CENTER);
        openBtn.setPadding(dp(16), dp(13), dp(16), dp(13));
        GradientDrawable openBg = new GradientDrawable();
        openBg.setColor(0x14E0A458);
        openBg.setStroke(dp(1), 0x59E0A458);
        openBg.setCornerRadius(dp(12));
        openBtn.setBackground(openBg);
        openBtn.setOnClickListener(v -> { if (listener != null) listener.onOpenApp(); });
        LinearLayout.LayoutParams openLp =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        openLp.topMargin = dp(14);
        root.addView(openBtn, openLp);

        LinearLayout bottom = buildBottom();
        LinearLayout.LayoutParams bottomLp =
            new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bottomLp.topMargin = dp(14);
        root.addView(bottom, bottomLp);

        addView(root, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    // The bottom frosted panel: the track (icons + handle) and the hint. Shared
    // by the ordinary alarm and the day review, so the gesture is identical.
    private LinearLayout buildBottom() {
        LinearLayout bottom = new LinearLayout(getContext());
        bottom.setOrientation(LinearLayout.VERTICAL);
        bottom.setGravity(Gravity.CENTER_HORIZONTAL);
        bottom.setBackground(frostedPanel());
        bottom.setPadding(dp(18), dp(18), dp(18), dp(16));

        track = new FrameLayout(getContext());
        bottom.addView(track, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(84)));

        leftIcon = new IconMark(getContext(), IconMark.SNOOZE);
        FrameLayout.LayoutParams liLp = new FrameLayout.LayoutParams(dp(54), dp(54));
        liLp.gravity = Gravity.LEFT | Gravity.CENTER_VERTICAL;
        track.addView(leftIcon, liLp);

        rightIcon = new IconMark(getContext(), IconMark.CHECK);
        FrameLayout.LayoutParams riLp = new FrameLayout.LayoutParams(dp(54), dp(54));
        riLp.gravity = Gravity.RIGHT | Gravity.CENTER_VERTICAL;
        track.addView(rightIcon, riLp);

        handle = new HandleView(getContext());
        FrameLayout.LayoutParams hLp = new FrameLayout.LayoutParams(dp(70), dp(70));
        hLp.gravity = Gravity.CENTER;
        track.addView(handle, hLp);

        TextView hint = new TextView(getContext());
        hint.setText("drag ← snooze   ·   clear →");
        hint.setTextColor(MUTED); hint.setTextSize(12); hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, dp(10), 0, 0);
        bottom.addView(hint, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        handle.setOnTouchListener((v, ev) -> {
            boolean r = onHandleTouch(ev);
            if (ev.getActionMasked() == MotionEvent.ACTION_UP) v.performClick();
            return r;
        });
        return bottom;
    }

    // A one-shot confetti fall over the top of everything, for the all-done
    // review. Non-interactive, so the swipe handle underneath still works.
    private void startConfetti() {
        addView(new ConfettiView(getContext()),
            new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private boolean onHandleTouch(MotionEvent ev) {
        switch (ev.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = ev.getRawX();
                startTx = handle.getTranslationX();
                maxTx = (track.getWidth() - handle.getWidth()) / 2f - dp(4);
                return true;
            case MotionEvent.ACTION_MOVE: {
                float tx = startTx + (ev.getRawX() - downX);
                if (tx > maxTx) tx = maxTx;
                if (tx < -maxTx) tx = -maxTx;
                handle.setTranslationX(tx);
                float p = maxTx > 0 ? Math.abs(tx) / maxTx : 0;
                (tx >= 0 ? rightIcon : leftIcon).setGlow(p);
                (tx >= 0 ? leftIcon : rightIcon).setGlow(0);
                return true;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL: {
                float tx = handle.getTranslationX();
                if (maxTx > 0 && tx >= maxTx * 0.82f) commit(true);
                else if (maxTx > 0 && tx <= -maxTx * 0.82f) commit(false);
                else resetHandle();
                return true;
            }
        }
        return false;
    }

    private void commit(boolean right) {
        handle.animate().translationX(right ? maxTx : -maxTx).setDuration(110).start();
        float[] c = centerInSelf(right ? rightIcon : leftIcon);
        if (listener == null) return;
        if (right) listener.onCommitRight(c[0], c[1]);
        else listener.onCommitLeft(c[0], c[1]);
    }

    public float[] leftIconCenter() { return centerInSelf(leftIcon); }

    private float[] centerInSelf(View v) {
        int[] vl = new int[2]; v.getLocationInWindow(vl);
        int[] sl = new int[2]; getLocationInWindow(sl);
        return new float[]{ vl[0] - sl[0] + v.getWidth() / 2f, vl[1] - sl[1] + v.getHeight() / 2f };
    }

    public void resetHandle() {
        handle.animate().translationX(0).setDuration(160).start();
        leftIcon.setGlow(0);
        rightIcon.setGlow(0);
    }

    /** Collapse the whole screen into (cx,cy), revealing what's behind, then run `after`. */
    public void revealDismiss(float cx, float cy, Runnable after) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            try {
                float start = (float) Math.hypot(getWidth(), getHeight());
                Animator a = ViewAnimationUtils.createCircularReveal(this, (int) cx, (int) cy, start, 0f);
                a.setDuration(440);
                a.addListener(new AnimatorListenerAdapter() {
                    @Override public void onAnimationEnd(Animator an) {
                        setVisibility(INVISIBLE);
                        if (after != null) after.run();
                    }
                });
                a.start();
                return;
            } catch (Exception ignored) {}
        }
        if (after != null) after.run();
    }

    private int dp(int v) { return (int) (v * getResources().getDisplayMetrics().density); }

    // --- the two minimalist marks ---

    static class IconMark extends View {
        static final int SNOOZE = 0, CHECK = 1;
        private final int type;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float glow = 0f;

        IconMark(Context c, int type) {
            super(c);
            this.type = type;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeJoin(Paint.Join.ROUND);
        }

        void setGlow(float g) { glow = Math.max(0, Math.min(1, g)); invalidate(); }

        @Override protected void onDraw(Canvas c) {
            int w = getWidth(), h = getHeight();
            p.setColor(blend(0xFF8A8694, 0xFFF4F1EA, glow));
            p.setStrokeWidth(dpf(2.6f));
            float cx = w / 2f, cy = h / 2f, r = Math.min(w, h) * 0.24f;
            Path path = new Path();
            if (type == CHECK) {
                path.moveTo(cx - r, cy + r * 0.15f);
                path.lineTo(cx - r * 0.2f, cy + r * 0.85f);
                path.lineTo(cx + r * 1.05f, cy - r * 0.8f);
            } else {
                float s = r;
                path.moveTo(cx - s, cy - s);
                path.lineTo(cx + s, cy - s);
                path.lineTo(cx - s, cy + s);
                path.lineTo(cx + s, cy + s);
            }
            c.drawPath(path, p);
        }

        private int blend(int a, int b, float t) {
            int ar = (a >> 16) & 0xff, ag = (a >> 8) & 0xff, ab = a & 0xff;
            int br = (b >> 16) & 0xff, bg = (b >> 8) & 0xff, bb = b & 0xff;
            return 0xFF000000
                | ((int) (ar + (br - ar) * t) << 16)
                | ((int) (ag + (bg - ag) * t) << 8)
                | (int) (ab + (bb - ab) * t);
        }

        private float dpf(float v) { return v * getResources().getDisplayMetrics().density; }
    }

    // --- the draggable handle ---

    static class HandleView extends View {
        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint chev = new Paint(Paint.ANTI_ALIAS_FLAG);

        HandleView(Context c) {
            super(c);
            fill.setStyle(Paint.Style.FILL); fill.setColor(0x14FFFFFF);
            ring.setStyle(Paint.Style.STROKE); ring.setColor(0x66E0A458); ring.setStrokeWidth(dpf(1.5f));
            chev.setStyle(Paint.Style.STROKE); chev.setColor(0xCCF4F1EA); chev.setStrokeWidth(dpf(2f));
            chev.setStrokeCap(Paint.Cap.ROUND); chev.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override public boolean performClick() { super.performClick(); return true; }

        @Override protected void onDraw(Canvas c) {
            float w = getWidth(), h = getHeight(), cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2f - dpf(3);
            c.drawCircle(cx, cy, r, fill);
            c.drawCircle(cx, cy, r, ring);
            float s = dpf(5), off = dpf(11);
            c.drawLine(cx - off + s, cy - s, cx - off, cy, chev);
            c.drawLine(cx - off, cy, cx - off + s, cy + s, chev);
            c.drawLine(cx + off - s, cy - s, cx + off, cy, chev);
            c.drawLine(cx + off, cy, cx + off - s, cy + s, chev);
        }

        private float dpf(float v) { return v * getResources().getDisplayMetrics().density; }
    }

    // --- confetti (the all-done celebration) ---

    static class ConfettiView extends View {
        private static final int N = 90;
        private final int[] palette = { 0xFFE0A458, 0xFFF4F1EA, 0xFFE07B39, 0xFF7E9B6A, 0xFF5B84B1 };
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Random rnd = new Random();
        private final float[] x = new float[N], y = new float[N], vy = new float[N], vx = new float[N];
        private final float[] rot = new float[N], vr = new float[N], size = new float[N];
        private final int[] col = new int[N];
        private long last;

        ConfettiView(Context c) {
            super(c);
            for (int i = 0; i < N; i++) reset(i, true);
        }

        private void reset(int i, boolean initial) {
            x[i] = rnd.nextFloat();
            y[i] = initial ? -rnd.nextFloat() * 0.7f : -0.05f - rnd.nextFloat() * 0.2f;
            vy[i] = 0.12f + rnd.nextFloat() * 0.24f;   // fraction of height per second
            vx[i] = (rnd.nextFloat() - 0.5f) * 0.08f;
            rot[i] = rnd.nextFloat() * 360f;
            vr[i] = (rnd.nextFloat() - 0.5f) * 360f;
            size[i] = dpf(6) + rnd.nextFloat() * dpf(6);
            col[i] = palette[rnd.nextInt(palette.length)];
        }

        @Override protected void onDraw(Canvas canvas) {
            int w = getWidth(), h = getHeight();
            long now = System.nanoTime();
            float dt = last == 0 ? 0 : Math.min(0.05f, (now - last) / 1e9f);
            last = now;
            for (int i = 0; i < N; i++) {
                y[i] += vy[i] * dt;
                x[i] += vx[i] * dt;
                rot[i] += vr[i] * dt;
                if (y[i] > 1.12f) reset(i, false);
                float px = x[i] * w, py = y[i] * h;
                p.setColor(col[i]);
                canvas.save();
                canvas.rotate(rot[i], px, py);
                canvas.drawRect(px - size[i] / 2, py - size[i] / 4, px + size[i] / 2, py + size[i] / 4, p);
                canvas.restore();
            }
            postInvalidateOnAnimation();
        }

        private float dpf(float v) { return v * getResources().getDisplayMetrics().density; }
    }
}
