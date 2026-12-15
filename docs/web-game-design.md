# Browser play: practice, pacing and feedback

## How it should feel — the user's brief

**“One more level.”** Aim for the pleasure of an old Flash game: pick a level, see what it takes to beat it, and watch the finish line get closer with every slice. Give the last fruit a moment of its own. Seeing the next level open should make the player curious enough to press *Next*, while a near miss should make them want another try at that particular pattern.

**A playful, Japanese-inspired ninja dojo.** Picture a bamboo grove, bright fruit tumbling through the air and a fingertip that leaves a clean arc of light. A tiny flick should feel spectacular: the melon splits along the swipe, juice flies and a rising note answers the cut. The joke is getting to show off ninja precision on a piece of fruit.

**Let the music lead.** The player should be able to anticipate the next toss by listening. Start light and bouncy, then bring in a more serious, driving groove as the patterns tighten and bombs demand restraint. Keep a pop hook and a sense of fun right through the finale. A well-timed pause to let a bomb fall should feel as deliberate as sweeping a pair.

## What the browser game implements

- The [16-level campaign](campaign.md) uses visible fruit quotas, distinct wave patterns, a level-clear screen and locally saved unlocks. Score rewards combos without making them a condition of progress. Endless remains a separate choice.
- The illustrated grove, glowing swipe trail, split fruit, juice and pitched combo sounds carry the theme. Reduced motion keeps the cut mark and points while dropping the flying halves and particles.
- The [soundtrack](music.md) moves from Dojo Chop and Blade Rhythm to Bamboo Slice and Ninja Dojo. Launches follow measured beats; players can cut whenever the fruit is in reach. Intensity comes from the arrangement, throw spacing and bomb pressure, not a steady rise in BPM. Muting the game doesn't change the timing.

## What's been checked and what's still a hypothesis

Automated tests cover quotas, unlocks, bomb spacing, beat timing and audio playback state. Local Chromium checks used simulated swipes to exercise progression and verified the level 12 → 13 music change, pause, mute, retry and missing-audio fallback. Tracking checks used a simulated camera.

Those checks establish behavior, not feel. In a hands-on playtest, ask players to predict the next toss, point out how close they are to clearing the level, and describe how the music changes when the bombs get harder. Does the finale still feel playful? Try both a real webcam and pointer controls.

## Source limits
The creative brief above comes from the user. The following are project adaptations of the supplied research notes, not quotations.

- Scolastici & Nolte, *Mobile Game Design Essentials* (2013): **Google Books snippets only**. The EPUB download was incomplete. The notes connect learning during play, clear interface cues, selectable difficulty, player feedback and session statistics.
- [Game Accessibility Guidelines: Include interactive tutorials](https://gameaccessibilityguidelines.com/include-interactive-tutorials/): practice the actual interaction in context.
- [Luke Muscat, Critical Path interview](https://www.youtube.com/watch?v=KuC6Q2uQp9s): a small input can feel satisfying when it produces a strong response.

## Decisions to playtest
- Start with an optional, replayable tutorial on the real playfield. Aim, cut one apple, avoid a bomb while slicing an orange, then sweep a pair. Targets wait indefinitely. Missing the combo window just resets the pair. No lives, round points or records are at stake.
- A missing or off-screen fingertip stops play and clears the blade history. Show a recovery prompt for sustained loss. Camera frames stay local; mouse/touch does not require loading the tracker.
- In Endless, start with singles. At 4 slices introduce parallel pairs; at 8 warn before the first bomb. Keep two fruit throws between bombs. From 14 slices, use a [bounded Fibonacci curve and beat-aligned launches](music.md) instead of the original linear interval ramp. The [campaign](campaign.md) introduces these skills across separate levels. Slow runs at 75% speed, accepts gentler strokes and extends the combo window from 0.6 to 0.8 seconds. Keep separate bests.
- Use the same cut event for points, the blade-aligned glint, split, juice and pitched sound. Keep points visible when sound or motion is reduced.

These thresholds are hypotheses. During observed playtests, compare input and pace, stage reached, ending cause, slices, best combo and bombs dodged. Ask where the player felt surprised. If losses cluster at the first bomb, test more warning before changing the odds. Round statistics stay on the results screen; only preferences, unlocks and bests persist locally.
