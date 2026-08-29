#!/usr/bin/env python3
"""Generate the home-screen widget preview image (for the launcher's widget
picker on pre-Android-12 hosts; newer ones render previewLayout instead).

Draws the widget as it looks with a real plan on it: the charcoal card,
the eyebrow header, five rows in both states. Same supersampling trick as
icon.py. Output: android/.../res/drawable-nodpi/cadence_widget_preview.png
"""
import os

from PIL import Image, ImageDraw, ImageFont

BG = (22, 21, 26)        # #16151a  the card
LINE = (50, 47, 59)      # #322f3b  hairline border
INK = (236, 232, 225)    # #ece8e1  titles
MUTED = (154, 148, 163)  # #9a94a3  header / done rows
BRASS = (224, 164, 88)   # #e0a458  count + badges

W, H = 640, 400          # 2x of a ~320x200dp widget
SS = 4                   # supersample factor

ROWS = [
    ("Write the quarterly report", True, "1"),
    ("Call the bank about the card", True, "2"),
    ("Clear the support inbox", False, "3"),
    ("Sketch the landing page", False, "4"),
    ("Book the dentist", False, "5"),
]


def font(path, size, fallback_paths=()):
    for p in (path, *fallback_paths):
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main():
    S = SS
    img = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    mono = font("/System/Library/Fonts/Menlo.ttc", 22 * S,
                ("/System/Library/Fonts/Monaco.ttf",))
    mono_small = font("/System/Library/Fonts/Menlo.ttc", 20 * S,
                      ("/System/Library/Fonts/Monaco.ttf",))
    sans = font("/System/Library/Fonts/Helvetica.ttc", 26 * S,
                ("/System/Library/Fonts/HelveticaNeue.ttc",))

    # The card.
    d.rounded_rectangle([0, 0, W * S - 1, H * S - 1], radius=32 * S,
                        fill=BG, outline=LINE, width=2 * S)

    pad = 32 * S

    # Header: tracked mono eyebrow + brass count.
    def tracked(draw, xy, text, f, fill, tracking):
        x, y = xy
        for ch in text:
            draw.text((x, y), ch, font=f, fill=fill)
            x += draw.textlength(ch, font=f) + tracking
        return x

    tracked(d, (pad, 26 * S), "FRI 29 AUG", mono, MUTED, 3 * S)
    count = "2 / 5"
    cw = d.textlength(count, font=mono)
    d.text((W * S - pad - cw, 26 * S), count, font=mono, fill=BRASS)

    # Rows.
    top = 92 * S
    row_h = 58 * S
    tick_r = 12 * S
    for i, (title, done, badge) in enumerate(ROWS):
        cy = top + i * row_h + row_h // 2
        cx = pad + tick_r
        if done:
            d.ellipse([cx - tick_r, cy - tick_r, cx + tick_r, cy + tick_r], fill=BRASS)
            d.line([(cx - 6 * S, cy), (cx - 1 * S, cy + 5 * S), (cx + 7 * S, cy - 5 * S)],
                   fill=BG, width=3 * S, joint="curve")
        else:
            d.ellipse([cx - tick_r, cy - tick_r, cx + tick_r, cy + tick_r],
                      outline=MUTED, width=2 * S)

        tx = cx + tick_r + 14 * S
        colour = MUTED if done else INK
        d.text((tx, cy), title, font=sans, fill=colour, anchor="lm")
        if done:  # strike-through
            tw = d.textlength(title, font=sans)
            d.line([(tx, cy), (tx + tw, cy)], fill=MUTED, width=2 * S)

        bw = d.textlength(badge, font=mono_small)
        d.text((W * S - pad - bw, cy), badge, font=mono_small,
               fill=MUTED if done else BRASS, anchor="lm")

    img = img.resize((W, H), Image.LANCZOS)
    out = os.path.join(os.path.dirname(__file__), "..", "android", "app", "src",
                       "main", "res", "drawable-nodpi", "cadence_widget_preview.png")
    out = os.path.normpath(out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    img.save(out)
    print("wrote", out)


if __name__ == "__main__":
    main()
