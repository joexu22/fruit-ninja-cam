# Browser soundtrack and throw timing

The music button on the menu or pause screen controls the mix. **M** toggles music independently of the effects. A throw **launches** on a beat; there is no accuracy window for slicing. Practice keeps its stationary targets and sound effects.

## Measured grids

Run `python scripts/measure_beats.py` from the repository with NumPy and FFmpeg available. No analysis runs in the browser. Measurements refer to decoded PCM, not MP3 packet timestamps or the embedded artwork.

FFmpeg decoded each supplied track to mono at 16 kHz. I used positive changes in log spectral magnitude (40 ms Hann window, 5 ms hop, 10 ms difference) across four normalized bands. Autocorrelation of that onset signal and its frequency spectrum revealed several related pulses. The strong subdivisions at 220 and 200 pulses/minute also support a half-speed reading. Folding attacks around candidate beat grids and checking the opening accents supported the following playable pulse choices. Meter and musical downbeats are interpretations, not metadata.

- **Dojo Chop** (`dojo-chop.mp3`, SHA-256 prefix `972467ef4df3`): **110 BPM**, grid `−0.003 + n × 60/110` seconds. The first detected attack is at 0.005 s; the fitted phase just before zero is equivalent to a first positive grid beat at 0.54245 s. High timing confidence: 253/256 grid points within 25 ms of a prominent onset; 95th percentile absolute timing error 9 ms.
- **Blade Rhythm** (`blade-rhythm.mp3`, SHA-256 prefix `04c8d218333d`): **100 BPM**, grid `0.735 + n × 0.600` seconds. First strong attack at 0.750 s; the first eight beats run about 20 ms late relative to the main groove. High timing confidence in the main section: 224/224 grid points within 25 ms including the intro; 95th percentile absolute error 15 ms.
- **Bamboo Slice** (`bamboo-slice.mp3`, SHA-256 prefix `5c5f31a8c470`): **180 BPM**, grid `0.041 + n × 60/180` seconds. The onset spectrum peaks at 359.985 and 179.993 pulses/min; the 90 BPM half-time feel is also plausible. Fitting attacks over beats 0–351 gave 179.999 BPM and phase +40.9 ms. 348/352 within 25 ms; p95 error 9.3 ms.
- **Ninja Dojo** (`ninja-dojo.mp3`, SHA-256 prefix `e21f28c4bd54`): **140 BPM**, grid `0.043 + n × 60/140` seconds. Peaks at 280.014 and 139.984 pulses/min; a 70 BPM half-time reading is possible. The fit over beats 0–359 gave 139.999 BPM and phase +43.2 ms. This phase is an extrapolation, **not** a claim that the song starts with a hit. The first strong attack is at 3.475 s. Only 336/360 within 25 ms, p95 214.9 ms, including missing intro attacks and syncopated passages. The campaign uses a much more consistent section.

Coverage counts the nearest local spectral-flux maximum above 0.45 within ±25 ms, not a probability of a musically correct beat. For Dojo Chop and Blade Rhythm, linear fits to early (beats 16–47), middle (96–127) and late (last 32) sections measured **110.018 / 109.999 / 109.994** and **99.986 / 99.991 / 100.001 BPM** respectively. Blade Rhythm's quieter beats 128–143 shifted by a median +10 ms, then returned to phase. No accumulating drift warranted a variable beat map. The decaying tails after beats 255 and 223 were excluded, not counted as strong beats.

## Campaign loops

Level cues are beat indices, not seconds. Levels 1–4 keep Dojo Chop and 5–8 keep Blade Rhythm, each at 32, 48, 64 and 80. Later levels use these measured sections:

- **9–12 · Bamboo Slice** — cues 232, 248, 272, 288. Loop beats `[224, 320)` (74.647667–106.647667 s including the pre-attack offset). High confidence: 96/96 within 25 ms, p95 9.7 ms. First, middle and last 24-beat fits: 179.942 / 179.924 / 179.914 BPM, each with median error −1.0 ms.
- **13–16 · Ninja Dojo** — cues 264, 272, 288, 296. Loop `[256, 336)` (109.697286–143.983000 s). High confidence here: 80/80 within 25 ms, p95 3.7 ms. Section fits 140.027 / 140.018 / 139.971 BPM; median errors −0.9 / −0.1 / +0.6 ms. The late cues lead into a brighter, denser passage. Intensity comes from the arrangement and two-beat throws, not from increasing BPM or playback speed.

The analysis fits only attacks within 65 ms of the candidate grid but counts every beat for coverage. Neither selected loop showed accumulating drift that called for a beat map. I compared candidate splice points using the surrounding PCM and onset patterns. The three seconds starting at the two loop boundaries have onset-envelope correlations of 0.893 and 0.736 respectively. These are rhythm-similarity checks, not guarantees of an inaudible edit. As with the original tracks, boundaries are 60 ms before the beat with a 5 ms taper.

## Endless stages and playback

The [16-level campaign](campaign.md) uses the same grids and playback engine with its own cues, wave patterns and minimum gaps.

Stage 1 opens on Dojo Chop at beat 32. Stages 2–5 use Blade Rhythm at beat 32; stages 6–7 revisit Dojo Chop at beat 96. Stage 8 onward uses Blade Rhythm at beat 96, whose 600 ms beat matches the fastest target. This gives both songs time to develop without changing on every small difficulty increase.

The loop regions run from beat 16 to beat 240 (Dojo) or 208 (Blade), offset 60 ms before both boundaries to preserve attacks. They skip the intros and tails. The decoded buffer gets a 5 ms taper on each side to suppress clicks without overlapping sources. Whole-beat loop lengths preserve phase, not necessarily a seamless musical splice.

Pairs unlock at four slices, bombs at eight. The initial target interval is 1.4 s. Starting at 14 slices and every six thereafter, take the next weight `F` from `1, 2, 3, 5, 8, 13, 21, 34`. The target becomes `max(0.6, 1.4 − 0.8 × √(F/34))` seconds. The square root softens the late jumps. Stage 11 holds the final value from 56 slices onward. Bomb odds, physics and pair frequency do not multiply with the weights.

The clock accumulates fractional beat targets, then rounds absolute targets to whole beats. Individual gaps vary; the target is an average. Slow multiplies the target interval by 4/3, keeping audio at native pitch. Bomb warnings and recovery can extend a gap. If four or more objects are still flying, a throw is skipped. A stage change preserves the planned launch across the track switch, with lead time for late hits.

Web Audio follows active play time. No music starts before a gesture or during practice. Slow decoding joins the current position; muted, blocked or unavailable playback cannot gate play. Pause and lost tracking stop the source and freeze the clock. A device clock discrepancy of 75 ms or more triggers a seek by replacing the source. Browser rendering, decoder behavior, output buffering and Bluetooth latency can still affect perceived sync.
