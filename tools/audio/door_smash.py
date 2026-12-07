# The door's crash: a low thump, a cluster of wooden cracks and clattering steel, made from noise and sines.
import math, random, struct, wave
SR = 44100
r = random.Random(12)
n = int(SR * 1.1)
x = [0.0] * n
def burst(at, length, gain, lo, hi, decay):
    i0 = int(at * SR); y1 = y2 = 0.0
    a_lo = math.exp(-2 * math.pi * lo / SR); a_hi = 1 - math.exp(-2 * math.pi * hi / SR)
    for i in range(int(length * SR)):
        if i0 + i >= n: break
        w = r.uniform(-1, 1)
        y1 += a_hi * (w - y1)            # low-pass at hi
        y2 = a_lo * y2 + (1 - a_lo) * y1  # remove below lo
        x[i0 + i] += (y1 - y2) * gain * math.exp(-i / SR / decay) * min(1, i / (SR * 0.001))
def ring(at, f, gain, decay):
    i0 = int(at * SR)
    for i in range(int(decay * 5 * SR)):
        if i0 + i >= n: break
        t = i / SR
        x[i0 + i] += math.sin(2 * math.pi * f * t) * gain * math.exp(-t / decay)
ring(0, 68, 0.9, 0.09); ring(0, 112, 0.5, 0.07)
burst(0, 0.5, 2.2, 120, 2600, 0.07)
for k in range(11):
    burst(0.01 + r.random() ** 1.6 * 0.45, 0.12, r.uniform(0.8, 1.8), 600, r.uniform(2500, 7000), r.uniform(0.008, 0.03))
for k in range(7):
    at = 0.12 + r.random() * 0.6
    ring(at, r.uniform(240, 900), r.uniform(0.08, 0.2), r.uniform(0.03, 0.09))
    burst(at, 0.1, r.uniform(0.35, 0.8), 300, 3500, 0.018)
peak = max(abs(v) for v in x)
with wave.open("public/assets/audio/sfx/door_smash.wav", "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    fade = int(SR * 0.15)
    w.writeframes(b"".join(struct.pack("<h", int(math.tanh(v / peak * 2.2) / math.tanh(2.2) * 29000 * min(1, (n - i) / fade))) for i, v in enumerate(x)))
