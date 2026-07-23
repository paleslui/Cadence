#!/usr/bin/env python3
"""Generate the Cadence icon set from one vector definition.

Android adaptive icons are two layers on a 108x108 grid: the launcher masks them
to whatever shape it likes (circle, squircle, teardrop) and may parallax them, so
only the middle 72x72 is guaranteed visible. Everything meaningful stays inside
that safe zone; the background is a flat colour the mask can crop freely.

Design: the dashboard's day-spine — a thread with a filled brass "now" and two
hollow beats below it, each with its bar. Same idea the home screen opens with.
"""
from PIL import Image, ImageDraw

BG     = (22, 21, 26)      # #16151a  warm charcoal
BRASS  = (224, 164, 88)    # #e0a458
MUTED  = (122, 116, 132)   # readable against the charcoal at small sizes
SS     = 8                 # supersample factor, then downsample for clean edges


def draw_art(d, S, inset=0.0):
    """Draw the spine into an SxS box. `inset` shrinks it toward the centre,
    which is how the adaptive foreground keeps clear of the mask."""
    def p(x, y):
        # 108-unit design space -> pixels, with optional inset toward centre
        cx, cy = 54, 54
        x = cx + (x - cx) * (1 - inset)
        y = cy + (y - cy) * (1 - inset)
        return (x / 108 * S, y / 108 * S)

    def line(x1, y1, x2, y2, colour, w):
        d.line([p(x1, y1), p(x2, y2)], fill=colour, width=int(w / 108 * S))

    def dot(x, y, r, colour, fill=True):
        r_px = r / 108 * S * (1 - inset)
        cx, cy = p(x, y)
        box = [cx - r_px, cy - r_px, cx + r_px, cy + r_px]
        if fill:
            d.ellipse(box, fill=colour)
        else:
            d.ellipse(box, outline=colour, width=int(2.6 / 108 * S))

    def bar(x1, x2, y, colour, w):
        w_px = int(w / 108 * S)
        (ax, ay), (bx, by) = p(x1, y), p(x2, y)
        d.rounded_rectangle([ax, ay - w_px / 2, bx, by + w_px / 2],
                            radius=w_px / 2, fill=colour)

    # the thread, then beats top to bottom
    line(40, 36, 40, 78, MUTED, 2.6)
    dot(40, 34, 8.5, BRASS)
    bar(56, 80, 34, BRASS, 7.5)
    dot(40, 57, 5.2, MUTED, fill=False)
    bar(52, 74, 57, MUTED, 7.0)
    dot(40, 76, 5.2, MUTED, fill=False)
    bar(52, 68, 76, MUTED, 7.0)


def legacy(size, rounded=True, circle=False):
    """Pre-Android-8 launcher icon: art and background baked into one shape."""
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if circle:
        d.ellipse([0, 0, S - 1, S - 1], fill=BG)
    elif rounded:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=BG)
    else:
        d.rectangle([0, 0, S - 1, S - 1], fill=BG)
    draw_art(d, S, inset=0.10)
    return img.resize((size, size), Image.LANCZOS)


def foreground(size):
    """Adaptive foreground: transparent, art pulled well inside the safe zone."""
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_art(ImageDraw.Draw(img), S, inset=0.26)
    return img.resize((size, size), Image.LANCZOS)


def web(size, transparent_bg=False):
    """Favicon / PWA icon."""
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if not transparent_bg:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.20), fill=BG)
    draw_art(d, S, inset=0.08)
    return img.resize((size, size), Image.LANCZOS)
