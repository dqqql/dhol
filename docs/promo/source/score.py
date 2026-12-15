"""Original 'Signal / 灯语' score & foley. No samples or other sound files."""

from math import pi

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, sosfilt

SR, SECONDS = 48000, 32
TAU = 2 * pi
rng = np.random.default_rng(120321)
music = np.zeros((SR * SECONDS, 2))
dry = np.zeros_like(music)


def time(length):
    return np.arange(round(length * SR)) / SR


def smooth(x, d):
    return np.sin(np.clip(x / d, 0, 1) * pi / 2) ** 2


def send(data, when, level, pan=0, bus=music):
    k = int(when * SR)
    end = min(len(bus) - k, len(data))
    if end <= 0:
        return
    data = data[:end] * level
    bus[k : k + end, 0] += data * np.sqrt(0.5 - 0.5 * pan)
    bus[k : k + end, 1] += data * np.sqrt(0.5 + 0.5 * pan)


def eq(src, lo, hi):
    return sosfilt(butter(2, [lo, hi], fs=SR, btype="band", output="sos"), src, axis=0)


def air(t, lo, hi):
    noise = eq(rng.normal(size=len(t)), lo, hi)
    return noise / (np.std(noise) + 1e-6)


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def mallet(when, note, amp, d=0.42, pan=0, glassy=0.35):
    t = time(d * 3.8)
    phase = TAU * hz(note) * t
    excite = np.exp(-48 * t)
    # Wooden body + struck glass. The second and higher partials fall away first.
    env = np.exp(-t / d) * smooth(t, 0.004) * smooth(t[-1] - t, 0.075)
    v = np.sin(phase + 0.34 * excite * np.sin(2.00 * phase))
    v += 0.19 * np.sin(2.001 * phase) * np.exp(-7 * t)
    v += glassy * np.sin(3.991 * phase) * np.exp(-13 * t) + 0.17 * excite * np.sin(5.48 * phase)
    v += 0.081 * air(t, 1400, 5500) * excite
    send(env * v, when, amp, pan)


def bass(when, note, length, amp=0.33):
    t = time(length)
    phase = TAU * hz(note) * (t + 0.00031 * (1 - np.exp(-90 * t)))
    v = (
        np.sin(phase)
        + 0.34 * np.sin(2 * phase)
        + 0.14 * np.sin(3 * phase)
        + 0.21 * np.sin(4 * phase) * np.exp(-21 * t)
    )
    send(v * np.exp(-1.7 * t) * smooth(t, 0.017) * smooth(t[-1] - t, 0.094), when, amp)


def pad(when, notes, length, amp):
    t = time(length)
    for j, note in enumerate(notes):
        f = hz(note)
        v = np.zeros_like(t)
        for h, w in [(1, 0.74), (2, 0.19), (3, 0.10), (4, 0.05), (5, 0.027)]:
            phase = TAU * f * h * t + 0.042 * h * np.sin(TAU * 4.9 * t + j)
            v += w * (
                np.sin(phase * 0.998 + rng.random() * TAU) + np.sin(phase * 1.0027 + rng.random() * TAU)
            )
        v *= smooth(t, 0.41) * smooth(t[-1] - t, 0.67)
        send(v, when + j * 0.009, amp * (1 - 0.09 * j), (-0.63, 0.53, -0.27, 0.77, -0.4)[j])


def kick(when, amp):
    t = time(0.37)
    tone = np.sin(TAU * (53 * t + 2.4 * (1 - np.exp(-49 * t))))
    v = tone * np.exp(-12 * t) + 0.13 * air(t, 900, 4200) * np.exp(-210 * t)
    send(v * smooth(t, 0.0024) * smooth(t[-1] - t, 0.045), when, amp, 0, dry)


def clave(when, note, amp, pan=0, hard=1):
    t = time(0.146)
    f = hz(note) * TAU * t
    v = np.sin(f) + 0.55 * np.sin(2.23 * f) * np.exp(-65 * t) + 0.65 * np.sin(3.13 * f) * np.exp(-55 * t)
    v += 0.42 * air(t, 1900, 5100) * np.exp(-72 * t)
    send(v * smooth(t, 0.0009) * np.exp(-42 * t * hard), when, amp, pan)


def sweep(when, length, amp, pan=0, direction=1):
    t = time(length)
    u = t / length
    n1 = air(t, 170, 820)
    n2 = air(t, 1100, 5400)
    a = u if direction > 0 else 1 - u
    v = (n1 * (1 - a) + n2 * a * 0.29) * np.sin(u * pi) ** 2
    send(v, when, amp, pan, dry)


def clap(when, amp):
    for j in range(3):
        t = time(0.18)
        v = air(t, 780, 7400) * np.exp((-37 if j == 2 else -158) * t)
        send(v * smooth(t, 0.0011), when + 0.011 * j, amp, (-1 + j) * 0.31, dry)
    clave(when, 72, amp * 1.5, 0.17)


def shaker(when, amp, pan=0):
    t = time(0.14)
    v = air(t, 6600, 12800) * np.exp(-38 * t)
    send(v * smooth(t, 0.004), when, amp, pan, dry)


# The repeating lighthouse call is A-C-D-G / A-C-G. Bars 11–12 leave space for dice.
harmony = [
    (38, [50, 57, 60, 64]),
    (34, [50, 53, 57, 62]),
    (41, [53, 57, 60, 67]),
    (36, [52, 55, 60, 62]),
    (38, [53, 57, 60, 64]),
    (34, [53, 57, 62, 65]),
    (41, [53, 57, 60, 67]),
    (36, [52, 55, 60, 62]),
    (31, [50, 53, 58, 62]),
    (33, [49, 52, 57, 64]),
    (38, [50, 57, 60, 64]),
    (36, [48, 55, 62, 64]),
    (34, [50, 53, 57, 60]),
    (36, [48, 55, 60, 62]),
    (41, [53, 57, 60, 67]),
    (29, [53, 57, 60, 65]),
]
melody = [
    [(0, 69), (0.25, 72), (0.75, 74), (1.5, 79)],
    [(0, 77), (0.75, 72), (1, 74), (1.5, 69)],
    [(0, 69), (0.25, 72), (0.75, 74), (1, 79), (1.75, 77)],
    [(0, 76), (0.75, 72), (1.25, 67)],
    [(0, 69), (0.25, 72), (0.75, 74), (1.5, 81)],
    [(0, 77), (0.75, 74), (1, 70), (1.5, 69)],
    [(0, 69), (0.25, 72), (0.75, 74), (1, 79), (1.5, 77)],
    [(0, 76), (0.5, 72), (1, 67), (1.75, 64)],
    [(0, 67), (0.25, 70), (0.75, 74), (1.5, 77)],
    [(0, 76), (0.25, 73), (0.75, 69), (1.25, 73), (1.5, 76)],
    [(0, 74)],
    [(0.5, 67), (0.75, 72), (1, 76), (1.5, 79)],
    [(0, 77), (0.25, 79), (0.75, 81), (1.5, 84)],
    [(0, 79), (0.5, 76), (1, 72), (1.5, 67)],
    [(0, 69), (0.25, 72), (0.75, 74), (1.5, 79)],
    [(0, 77)],
]

for bar, ((root, notes), call) in enumerate(zip(harmony, melody)):
    s = 2 * bar
    pad(s, notes, 2.67, 0.039 if bar != 10 else 0.029)
    bass(s + 0.035, root, 0.69 if bar < 15 else 1.62, 0.32 if bar < 15 else 0.26)
    if bar not in (10, 11, 15):
        bass(s + 0.81, root + 7, 0.24, 0.20)
        bass(s + 1.04, root, 0.47, 0.31)
        bass(s + 1.693, root + 12, 0.245, 0.18)
    for j, (offset, note) in enumerate(call):
        mallet(
            s + offset,
            note,
            0.175 if not j else 0.148,
            0.41 if len(call) > 1 else 0.82,
            (-1) ** bar * 0.23,
            0.17,
        )
        if j == 0 or (j == 3 and bar != 12):
            mallet(s + offset + 0.014, note - 12, 0.102, 0.31, -0.34, 0.14)
    if bar not in (10, 11, 15):
        for j in (1, 3, 5, 6, 7):
            mallet(
                s + j * 0.25 + 0.016,
                notes[(j + bar) % 4] + 12,
                0.055 if j != 3 else 0.079,
                0.17,
                (-1) ** j * 0.52,
                0.20,
            )
    if bar in (10, 11):
        kick(s, 0.61)
        continue
    kick(s, 0.61 if bar != 15 else 0.41)
    if bar == 15:
        continue
    kick(s + 1, 0.54)
    if 1 < bar < 14:
        kick(s + 0.75, 0.32)
        if bar % 2 == 0:
            kick(s + 1.75, 0.23)
    for j in range(2):
        clap(s + 0.505 + j, 0.058 if bar >= 2 else 0.029)
    for j in range(8):
        shaker(
            s + 0.25 * j + 0.013 * (j % 2),
            (0.017, 0.034, 0.014, 0.028)[j % 4] * (1 if bar >= 2 else 0.67),
            (-1) ** j * 0.31,
        )
        if j % 4 == 3 and 3 <= bar <= 12:
            shaker(s + 0.25 * j + 0.127, 0.014, -0.48)

# Harbour water, cuts, copied-link click and three tokens landing.
for s in (0, 27.85):
    for j in range(2):
        t = time(4.19)
        n = air(t, 240, 2500) * 0.012 + air(t, 90, 430) * 0.026
        v = (0.65 + 0.3 * np.cos(t * 3 + 0.72 * j)) * n * smooth(t, 0.19) * smooth(t[-1] - t, 0.87)
        send(v, s, 1, (-1) ** j * 0.83, dry)
for j, cut in enumerate((4, 8, 12, 16, 20, 24, 28)):
    sweep(cut - 0.39, 0.52, 0.092, -0.38)
    sweep(cut - 0.29, 0.53, 0.094, 0.42, -1)
    if j in (0, 2, 4, 6):
        mallet(cut + 0.012, 84, 0.049, 0.46, 0.6)
clave(0.699, 80, 0.137)
clave(5.115, 84, 0.18, 0.32)
clave(5.179, 92, 0.113, 0.19)
for j in range(3):
    clave(5.74 + 0.19 * j, 68 + j * 4, 0.189, (j - 1) * 0.58)
    mallet(5.756 + 0.19 * j, (72, 76, 79)[j], 0.111, 0.32, (j - 1) * 0.53)
sweep(8.13, 0.36, 0.12, 0.44, -1)
clave(8.54, 73, 0.184, 0.42)
for j in range(6):
    clave(8.61 + j * 0.052, 88 + j, 0.049, 0.47, 1.8)
for j in range(12):
    sweep(12.43 + j * 0.133, 0.156, 0.031, -0.48 + 0.075 * j)
clave(14.12, 86, 0.12)
bass(14.49, 30, 0.44, 0.23)
for j in range(4):
    s = 16.75 + j * 0.39
    sweep(s - 0.23, 0.27, 0.098, -0.33)
    clave(s, 69 + 3 * j, 0.182, -0.26)
    clave(s + 0.023, 74 + 3 * j, 0.117, -0.37)
clave(19.33, 84, 0.198, 0.34)
# Two tumbling dice fall out of phase, then settle on the next syncopation.
for j in range(2):
    for i, s in enumerate((0.11, 0.47, 0.821, 1.094, 1.29, 1.457, 1.64, 1.768, 1.85, 1.909, 2.087)):
        d = 19.995 + s + 0.088 * j
        v = 0.12 * (1 - 0.044 * i) + 0.082 * (i == 10)
        clave(d, 74 + 2 * j + rng.integers(-7, 5), v, (-1) ** (j + 1) * 0.48)
        clave(d + 0.017, 79 + rng.integers(0, 7), 0.65 * v, (-1) ** (j + 1) * 0.31, 1.6)
        if i % 3 == 0:
            sweep(d - 0.052, 0.116, 0.067, (-1) ** (j + 1) * 0.44)
mallet(22.54, 84, 0.101, 0.47, 0.12)
sweep(24.07, 0.82, 0.198, 0.2)
sweep(24.46, 0.51, 0.168, 0.39, -1)
kick(24.69, 0.72)
clap(24.69, 0.072)
for j, n in enumerate((74, 77, 81, 84, 86)):
    mallet(24.71 + 0.052 * j, n, 0.108, 0.43, 0.5 - j * 0.13, 0.43)
sweep(26.04, 0.53, 0.126, 0.08)
for j, n in enumerate((65, 69, 72, 77, 81)):
    mallet(30 + 0.035 * j, n, 0.13 if j < 3 else 0.067, 0.57, -0.4 + 0.2 * j, 0.26)

# Short, asymmetric early reflections and a smooth damped stereo tail.
wet = np.zeros_like(music)
for j, ms in enumerate((27, 44, 67, 113, 143, 218, 296, 381)):
    delay = round(ms * SR / 1000)
    wet[delay:] += np.roll(music[:-delay], j % 2, axis=1) * (0.076 if j < 5 else 0.039)
for j in range(2):
    t = time(1.39)
    impulse = air(t, 320, 5900) * np.exp(-5.28 * t) * smooth(t, 0.037)
    impulse = impulse / np.sqrt(np.sum(impulse**2))
    wet[:, j] += 0.13 * fftconvolve(music[:, j], impulse)[: len(music)]
master = music + eq(wet, 90, 7200) + dry
master = sosfilt(butter(2, 32, fs=SR, btype="high", output="sos"), master, axis=0)
master = 0.92 * np.tanh(1.46 * master)
t = time(SECONDS)
master *= smooth(t, 0.005)[:, None] * smooth(t[-1] - t, 0.78)[:, None]
wavfile.write("signal.wav", SR, (32767 * master).astype(np.int16))
