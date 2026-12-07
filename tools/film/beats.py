# loudness per bar of a 168 bpm track, and the beat phase that best lines up with its onsets
import array, subprocess, sys, math
SR = 8000; BPM = 168; BEAT = 60 / BPM
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sys.argv[1], "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True).stdout
x = array.array("h", raw)
hop = 80
env = [math.sqrt(sum(v * v for v in x[i:i + hop]) / hop) for i in range(0, len(x) - hop, hop)]
on = [max(0, env[i] - env[i - 1]) for i in range(1, len(env))]
def score(off): 
    t = off; s = 0
    while t < len(on) * hop / SR:
        i = int(t * SR / hop)
        s += max(on[max(0, i - 2):i + 3] or [0]); t += BEAT
    return s
off = max((i * 0.01 for i in range(int(BEAT * 100) + 1)), key=score)
print("beat offset", round(off, 3), "length", round(len(x) / SR, 2))
t = off; bar = 0
while t + BEAT * 4 <= len(x) / SR:
    rms = []
    for b in range(4):
        seg = x[int((t + b * BEAT) * SR):int((t + (b + 1) * BEAT) * SR)]
        rms.append(round(20 * math.log10(math.sqrt(sum(v * v for v in seg) / len(seg)) / 32768 + 1e-9)))
    print(f"bar {bar:2d} {t:6.2f}s {rms}")
    t += BEAT * 4; bar += 1
