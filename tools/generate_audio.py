#!/usr/bin/env python3
"""Procedural audio generator for PROJECT HORIZON - THE LOST WORLD.

Synthesizes all game audio as 16-bit mono WAV files (original assets, no licensing).
Run: python3 tools/generate_audio.py
"""
import math
import os
import random
import struct
import wave

SR = 22050
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "audio")

def write_wav(name, samples):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    peak = max(1e-9, max(abs(s) for s in samples))
    norm = 0.92 / peak if peak > 0.92 else 1.0
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(
            struct.pack("<h", int(max(-1.0, min(1.0, s * norm)) * 32767))
            for s in samples))
    return path

def silence(dur):
    return [0.0] * int(SR * dur)

def mix(*layers):
    n = max(len(l) for l in layers)
    out = [0.0] * n
    for l in layers:
        for i, s in enumerate(l):
            out[i] += s
    return out

def loopable(samples, fade=0.25):
    n = int(SR * fade)
    if n * 2 >= len(samples):
        return samples
    for i in range(n):
        t = i / n
        samples[i] *= t
        samples[-1 - i] *= t
    return samples

def fade_in_out(samples, fin=0.02, fout=0.02):
    n = int(SR * fin)
    m = int(SR * fout)
    for i in range(min(n, len(samples))):
        samples[i] *= i / n
    for i in range(min(m, len(samples))):
        samples[-1 - i] *= i / m
    return samples

class Rng:
    def __init__(self, seed):
        self.r = random.Random(seed)
    def noise(self):
        return self.r.uniform(-1, 1)

# ---------------- wind ----------------
def gen_wind(seed=1, dur=6.0):
    r = Rng(seed)
    n = int(SR * dur)
    raw = [r.noise() for _ in range(n)]
    out = []
    lp = 0.0
    lfo_p = 0.0
    for i in range(n):
        t = i / SR
        lfo = 0.55 + 0.45 * math.sin(2 * math.pi * 0.13 * t) * math.sin(2 * math.pi * 0.031 * t + 1.3)
        lp += 0.02 * (raw[i] - lp)
        lfo_p += 0.02 * (math.sin(2 * math.pi * 0.07 * t) * 0.5 + 0.5 - lfo_p)
        out.append(lp * (0.6 + 0.8 * lfo_p) * 2.4)
    return loopable(out)

# ---------------- ocean waves ----------------
def gen_waves(seed=2, dur=8.0):
    r = Rng(seed)
    n = int(SR * dur)
    raw = [r.noise() for _ in range(n)]
    out = []
    lp = 0.0
    for i in range(n):
        t = i / SR
        swell = max(0.0, math.sin(2 * math.pi * t / dur * 2))
        crash = max(0.0, math.sin(2 * math.pi * (t / dur * 2 + 0.18))) ** 3
        lp += 0.006 * (raw[i] - lp)
        hp = raw[i] - lp
        out.append((lp * 3.0 * swell + hp * 1.4 * crash) * 0.9)
    return loopable(out, 0.4)

# ---------------- rain ----------------
def gen_rain(seed=3, dur=5.0, drops_per_s=900, heavy=False):
    r = Rng(seed)
    n = int(SR * dur)
    out = [0.0] * n
    for _ in range(int(drops_per_s * dur)):
        p = r.r.randrange(n - 220)
        amp = r.r.uniform(0.02, 0.09) * (1.6 if heavy else 1.0)
        for k in range(220):
            out[p + k] += amp * (1 - k / 220) * r.noise()
    lp = 0.0
    for i in range(n):
        lp += (0.25 if heavy else 0.12) * (out[i] - lp)
        out[i] = lp
    return loopable(out, 0.3)

# ---------------- thunder ----------------
def gen_thunder(seed=4, dur=3.2):
    r = Rng(seed)
    n = int(SR * dur)
    out = []
    lp = lp2 = 0.0
    for i in range(n):
        t = i / SR
        env = math.exp(-2.2 * t) * (0.6 + 0.4 * math.sin(2 * math.pi * 3.1 * t) * math.exp(-1.5 * t))
        crack = math.exp(-14 * t)
        lp += 0.015 * (r.noise() - lp)
        lp2 += 0.18 * (r.noise() - lp2)
        out.append((lp * 3.2 + lp2 * 0.8 + crack * r.noise() * 0.7) * env * 1.6)
    return fade_in_out(out, 0.005, 0.4)

# ---------------- birds ----------------
def gen_birds(seed=5, dur=7.0):
    r = Rng(seed)
    n = int(SR * dur)
    out = [0.0] * n
    for _ in range(9):
        start = r.r.randrange(int(n * 0.7))
        f0 = r.r.uniform(2200, 3600)
        sweep = r.r.uniform(0.7, 1.35)
        chirp_dur = r.r.uniform(0.10, 0.22)
        chirps = r.r.randint(2, 4)
        for c in range(chirps):
            base = start + int(SR * chirp_dur * 1.7 * c)
            if base + int(SR * chirp_dur) >= n:
                break
            f = f0 * (sweep ** c)
            for i in range(int(SR * chirp_dur)):
                t = i / SR
                env = math.sin(math.pi * i / (SR * chirp_dur)) ** 2
                vibr = 1 + 0.04 * math.sin(2 * math.pi * 38 * t)
                out[base + i] += 0.16 * env * math.sin(2 * math.pi * f * vibr * t)
    return loopable(out, 0.5)

# ---------------- footsteps ----------------
def gen_footstep(seed=10, dur=0.16, soft=True):
    r = Rng(seed)
    n = int(SR * dur)
    out = []
    lp = 0.0
    for i in range(n):
        t = i / SR
        env = math.exp(-28 * t)
        lp += (0.5 if soft else 0.75) * (r.noise() - lp)
        thump = 0.8 * math.exp(-40 * t) * math.sin(2 * math.pi * (72 if soft else 95) * t)
        out.append((lp * 1.8 + thump) * env * 0.9)
    return fade_in_out(out, 0.002, 0.03)

# ---------------- vehicle engine loop ----------------
def gen_engine(seed=11, dur=1.0, base_hz=48):
    r = Rng(seed)
    n = int(SR * dur)
    out = []
    ph = 0.0
    lp = 0.0
    for i in range(n):
        t = i / SR
        rpm = 1.0 + 0.12 * math.sin(2 * math.pi * 0.9 * t)
        f = base_hz * rpm
        ph += f / SR
        if ph >= 1.0:
            ph -= 1.0
        cyc = ph
        pulse = math.exp(-6 * cyc) * math.sin(2 * math.pi * cyc)
        lp += 0.3 * (r.noise() - lp)
        out.append((pulse * 2.2 + lp * 0.5) * 0.7)
    return loopable(out, 0.05)

# ---------------- UI / pickups ----------------
def gen_click(seed=20, dur=0.09, f0=900):
    n = int(SR * dur)
    out = []
    for i in range(n):
        t = i / SR
        f = f0 * (1 + 0.6 * math.exp(-60 * t))
        env = math.exp(-38 * t)
        out.append(env * math.sin(2 * math.pi * f * t) * 0.8)
    return fade_in_out(out, 0.001, 0.02)

def gen_hover(seed=21, dur=0.06, f0=1400):
    return [0.4 * math.exp(-50 * (i / SR)) * math.sin(2 * math.pi * f0 * (i / SR)) for i in range(int(SR * dur))]

def gen_pickup(seed=22, dur=0.5):
    n = int(SR * dur)
    out = []
    for i in range(n):
        t = i / SR
        env = math.exp(-6 * t) * min(1, t * 60)
        f = 620 + 520 * min(1.0, t / 0.28)
        out.append(env * (math.sin(2 * math.pi * f * t) + 0.5 * math.sin(2 * math.pi * f * 2 * t)) * 0.5)
    return fade_in_out(out, 0.005, 0.08)

def gen_complete(seed=23, dur=1.4):
    notes = [(523.25, 0.0), (659.25, 0.14), (783.99, 0.28), (1046.5, 0.42)]
    n = int(SR * dur)
    out = [0.0] * n
    for f, st in notes:
        s0 = int(SR * st)
        for i in range(s0, min(n, s0 + int(SR * 1.0))):
            t = (i - s0) / SR
            env = math.exp(-3.2 * t)
            out[i] += env * (math.sin(2 * math.pi * f * t) + 0.4 * math.sin(2 * math.pi * f * 2 * t)) * 0.22
    return fade_in_out(out, 0.01, 0.3)

def gen_fail(seed=24, dur=0.9):
    n = int(SR * dur)
    out = []
    for i in range(n):
        t = i / SR
        env = math.exp(-4 * t)
        f = 320 * (1 - 0.4 * min(1, t / dur))
        out.append(env * math.sin(2 * math.pi * f * t) * 0.5)
    return fade_in_out(out, 0.005, 0.2)

# ---------------- music ----------------
def gen_music(seed=30, dur=24.0, chords=((110, 164.81, 220, 329.63), (98, 146.83, 196, 293.66),
                                           (87.31, 130.81, 174.61, 261.63), (110, 164.81, 220, 261.63)),
              brightness=1.0, pad=0.16):
    n = int(SR * dur)
    out = [0.0] * n
    seg = dur / len(chords)
    r = Rng(seed)
    for ci, ch in enumerate(chords):
        s0 = int(SR * ci * seg)
        for fi, f in enumerate(ch):
            det = 1 + 0.0015 * r.r.uniform(-1, 1)
            for i in range(s0, min(n, s0 + int(SR * seg * 1.06))):
                t = (i - s0) / SR
                env = min(1.0, t / 1.2) * min(1.0, max(0.0, (seg * 1.06 - t) / 1.8))
                v = (math.sin(2 * math.pi * f * det * t)
                     + 0.35 * brightness * math.sin(2 * math.pi * f * 2 * det * t)
                     + 0.12 * math.sin(2 * math.pi * f * 3 * det * t))
                out[i] += pad * env * v / len(ch)
    shimmer = 0.0
    lp = 0.0
    for i in range(n):
        lp += 0.004 * (r.noise() - lp)
        t = i / SR
        sh = 0.05 * brightness * math.sin(2 * math.pi * 880 * t) * (0.5 + 0.5 * math.sin(2 * math.pi * 0.05 * t))
        out[i] += lp * 0.4 + sh
    return loopable(out, 0.8)

def gen_tension(seed=31, dur=12.0):
    n = int(SR * dur)
    out = []
    r = Rng(seed)
    lp = 0.0
    for i in range(n):
        t = i / SR
        pulse = math.sin(2 * math.pi * 1.6 * t) ** 8
        bass = math.sin(2 * math.pi * 55 * t) * (0.5 + 0.5 * pulse)
        lp += 0.02 * (r.noise() - lp)
        tick = 0.0
        if (t % 0.5) < 0.02:
            tick = 0.3 * math.exp(-90 * (t % 0.5))
        out.append((bass * 0.5 + lp * 0.8 + tick) * 0.55)
    return loopable(out, 0.4)

# ---------------- caves ----------------
def gen_cave_amb(seed=40, dur=8.0):
    r = Rng(seed)
    n = int(SR * dur)
    raw = [r.noise() for _ in range(n)]
    out = []
    lp = 0.0
    for i in range(n):
        lp += 0.0012 * (raw[i] - lp)
        t = i / SR
        drip_t = t % 2.7
        drip = 0.0
        if drip_t < 0.09:
            f = 1500 - 6000 * drip_t
            drip = 0.12 * math.exp(-40 * drip_t) * math.sin(2 * math.pi * max(200, f) * drip_t)
        out.append(lp * 5.0 + drip)
    return loopable(out, 0.5)

def main():
    made = []
    made.append(write_wav("amb_wind.wav", gen_wind(1)))
    made.append(write_wav("amb_waves.wav", gen_waves(2)))
    made.append(write_wav("amb_birds.wav", gen_birds(5)))
    made.append(write_wav("amb_cave.wav", gen_cave_amb(40)))
    made.append(write_wav("rain_light.wav", gen_rain(3, 5.0, 500)))
    made.append(write_wav("rain_heavy.wav", gen_rain(13, 5.0, 1600, heavy=True)))
    made.append(write_wav("thunder_01.wav", gen_thunder(4)))
    made.append(write_wav("thunder_02.wav", gen_thunder(14, 2.4)))
    made.append(write_wav("footstep_grass.wav", gen_footstep(10, soft=True)))
    made.append(write_wav("footstep_concrete.wav", gen_footstep(12, soft=False)))
    made.append(write_wav("engine_car.wav", gen_engine(11, base_hz=46)))
    made.append(write_wav("engine_offroad.wav", gen_engine(15, base_hz=38)))
    made.append(write_wav("engine_moto.wav", gen_engine(16, base_hz=80)))
    made.append(write_wav("ui_click.wav", gen_click(20)))
    made.append(write_wav("ui_hover.wav", gen_hover(21)))
    made.append(write_wav("pickup.wav", gen_pickup(22)))
    made.append(write_wav("mission_complete.wav", gen_complete(23)))
    made.append(write_wav("mission_failed.wav", gen_fail(24)))
    made.append(write_wav("music_menu.wav", gen_music(30, brightness=1.0)))
    made.append(write_wav("music_explore.wav", gen_music(32, dur=28.0, brightness=0.7, pad=0.13)))
    made.append(write_wav("music_tension.wav", gen_tension(31)))
    total = sum(os.path.getsize(p) for p in made)
    print(f"Generated {len(made)} audio files, {total/1024:.0f} KiB total")
    for p in made:
        print(" ", os.path.relpath(p, os.path.join(os.path.dirname(__file__), "..")))

if __name__ == "__main__":
    main()
