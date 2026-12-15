"""Offline soundtrack check: Python + project NumPy + ffmpeg on PATH.

Print candidate periodicities before checking the chosen musical pulse.
Not a runtime dependency. Times are relative to the decoded PCM.
"""

from pathlib import Path
import subprocess

import numpy as np


WEB = Path(__file__).resolve().parents[1] / "web"
RATE = 200  # 5 ms between analysis frames


def onsets(path: Path) -> np.ndarray:
    data = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ar", "16000",
        "-ac", "1", "-f", "f32le", "-",
    ])
    samples = np.frombuffer(data, "<f4")
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(samples, 320), 640)[::80]
    # Center the 10 ms difference in time; each FFT bin spans 25 Hz.
    spectrum = np.log1p(3 * np.abs(np.fft.rfft(frames * np.hanning(640))))
    flux = np.maximum(0, spectrum[2:] - spectrum[:-2])
    bands = [flux[:, a:b].sum(axis=1) for a, b in [(1, 7), (7, 40), (40, 120), (120, 310)]]
    bands = np.pad(bands, ((0, 0), (1, 1)))
    bands /= np.percentile(bands, 95, axis=1)[:, None]
    return bands.mean(axis=0)


def maxima(a: np.ndarray) -> np.ndarray:
    return np.flatnonzero((a[1:-1] > a[:-2]) & (a[1:-1] >= a[2:])) + 1


def check(file: str, bpm: float, phase: float, count: int, loop: tuple[int, int]) -> None:
    a = onsets(WEB / file)
    ac = np.fft.irfft(abs(np.fft.rfft(a - a.mean(), n=2 * len(a))) ** 2)
    lags = sorted((i for i in maxima(ac[:400]) if i >= 30), key=lambda i: -ac[i])
    print(file, "autocorrelation peaks (BPM):", np.round(60 * RATE / np.array(lags[:6]), 1))
    bins = 262144
    power = abs(np.fft.rfft(a - a.mean(), n=bins))
    pulses = np.fft.rfftfreq(bins, 1 / RATE) * 60
    candidates = sorted((i for i in maxima(power) if 60 < pulses[i] < 365), key=lambda i: -power[i])
    print("  onset spectrum peaks (BPM):", np.round(pulses[candidates[:6]], 3))
    peaks = np.array([i for i in maxima(a) if a[i] > .45 and a[i] >= a[max(i-12, 0):i+13].max()]) / RATE
    grid = phase + np.arange(count) * 60 / bpm
    error = np.array([peaks[np.argmin(abs(peaks - t))] - t for t in grid])
    left, right = loop
    seam = phase + np.array(loop) * 60 / bpm - .06
    windows = [a[i:i + 3 * RATE] for i in np.rint(seam * RATE).astype(int)]
    print(f"  loop {left}:{right} ({seam[0]:.6f}–{seam[1]:.6f} s),"
          f" 3 s onset correlation {np.corrcoef(windows)[0, 1]:.3f}")
    sections = [(0, count), (0, 8), (16, 48), (96, 128), (128, 144), (count-32, count), loop]
    sections.extend((i, i + 24) for i in (left, (left + right)//2 - 12, right - 24))
    for start, end in sections:
        residuals = error[start:end]
        close = abs(residuals) < .065
        # Reject missing attacks only for the line fit, never for coverage.
        fit = "too few attacks for fit"
        if close.sum() >= 3:
            slope, intercept = np.polyfit(np.arange(start, end)[close], (grid[start:end] + residuals)[close], 1)
            fit = f"fit {60/slope:.3f} BPM, phase {intercept:.4f} s"
        hits = np.count_nonzero(abs(residuals) <= .025 + 1e-9)
        print(f"  {start}:{end}  {fit};"
              f" median {np.median(residuals)*1000:+.1f} ms,"
              f" |error| p95 {np.percentile(abs(residuals), 95)*1000:.1f} ms,"
              f" within 25 ms {hits}/{end-start}")


if __name__ == "__main__":
    check("dojo-chop.mp3", 110, -.003, 256, (16, 240))
    check("blade-rhythm.mp3", 100, .735, 224, (16, 208))
    check("bamboo-slice.mp3", 180, .041, 352, (224, 320))
    check("ninja-dojo.mp3", 140, .043, 360, (256, 336))
