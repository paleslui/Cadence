#!/usr/bin/env python3
# Generates Cadence's two short alarm sounds into android/.../res/raw.
#   cadence_ending.wav  — a gentle two-note "ding-dong" for the end nudge.
#   cadence_victory.wav — a short major arpeggio + sparkle for "all done".
# Pure stdlib (wave + math + struct), 44.1 kHz / 16-bit mono. Deterministic.
import wave, struct, math, os

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'android', 'app', 'src', 'main', 'res', 'raw')

def env(t, dur, attack=0.008, release=0.2):
    if t < attack: return t / attack
    if t > dur - release: return max(0.0, (dur - t) / release)
    return 1.0

def note_into(buf, freq, start, dur, amp=0.5):
    n0 = int(start * SR)
    n = int(dur * SR)
    while len(buf) < n0 + n:
        buf.append(0.0)
    for i in range(n):
        t = i / SR
        s = (math.sin(2 * math.pi * freq * t)
             + 0.25 * math.sin(4 * math.pi * freq * t)
             + 0.10 * math.sin(6 * math.pi * freq * t))
        buf[n0 + i] += s * amp * env(t, dur)

def write_wav(name, buf):
    peak = max(1e-6, max(abs(s) for s in buf))
    scale = 0.9 / peak
    path = os.path.join(OUT, name)
    with wave.open(path, 'w') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b''.join(
            struct.pack('<h', int(max(-1.0, min(1.0, s * scale)) * 32767)) for s in buf))
    print('wrote', path, '(%.2fs)' % (len(buf) / SR))

# notes (Hz)
C5, E5, G5, C6, E6 = 523.25, 659.25, 783.99, 1046.50, 1318.51

# ending: a soft ding-dong
ending = []
note_into(ending, G5, 0.00, 0.34, 0.5)
note_into(ending, C5, 0.17, 0.52, 0.5)
write_wav('cadence_ending.wav', ending)

# victory: C-E-G-C major arpeggio, let-ring, with a high sparkle at the top
victory = []
note_into(victory, C5, 0.00, 0.65, 0.42)
note_into(victory, E5, 0.11, 0.62, 0.42)
note_into(victory, G5, 0.22, 0.60, 0.42)
note_into(victory, C6, 0.33, 0.80, 0.50)
note_into(victory, E6, 0.45, 0.70, 0.30)
note_into(victory, C6, 0.60, 0.75, 0.30)
write_wav('cadence_victory.wav', victory)
