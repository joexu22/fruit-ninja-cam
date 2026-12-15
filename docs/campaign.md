# The 16-level grove

Open **Campaign** to select an unlocked level, then choose the webcam or mouse/touch. **Endless** keeps the original continuous run. The optional tutorial leads into the selected mode without spending lives.

Slice the displayed number of fruit with three lives. Each fruit counts once. A quota gives every input the same finish line without requiring combo timing. Points and combos still reward fast sweeps. There's no time limit; misses cost one heart per fruit, and cutting a bomb ends the attempt. A retry starts the same pattern with a fresh score and three hearts.

On a clear, play stops and the result shows the route, score and next objective. Choose **Next level**, replay, or return to the menu. Level 16 ends the campaign. Returning to Campaign after a reload selects the highest unlocked level. Unlocks are shared across inputs and speeds; best scores are separate by level and speed. **Campaign → Reset progress → Erase campaign** resets only `fnc-campaign-v1` in local storage. Without writable storage, progress lasts for the page session.

## Level cards

Each line gives the quota, Fibonacci tier and repeating wave order from `web/campaign.mjs`. `C` is a center single, `L/R` drift inward. `P` is a parallel pair, `F` fans out, `A/B` are pairs from the left/right. `X` is a bomb alone; `<` puts the bomb on the left and fruit on the right, `>` reverses them.

**Dojo Chop · learn the lanes**

1. First Pick — 5 fruit, tier 0, `CCLCR`
2. Side Step — 7, tier 0, `LRLRCC`
3. Double Dip — 9, tier 1, `CLPRCP`
4. Fan Dance — 11, tier 1, `LFRP`

**Blade Rhythm · learn when to stop**

5. Hold Fire — 11, tier 2, `LRCXCP`
6. Twin Peaks — 13, tier 2, `CABXRC`
7. Switchback — 14, tier 3, `RAXLBF`
8. Firebreak — 15, tier 3, `PFCXABX`

**Bamboo Slice · choose a side**

9. Keep Right — 16, tier 4, `CR<BL?`
10. Keep Left — 17, tier 4, `CL>AR?`
11. Split Decision — 18, tier 5, `AL<BR?CL>`
12. Crosswinds — 19, tier 5, `RF>LP?BR<`

**Ninja Dojo · mix all patterns**

13. Quickstep — 20, tier 6, `LRXCB?AR>`
14. Wild Harvest — 21, tier 6, `FL<RA?CL>`
15. Last Lantern — 23, tier 7, `AL>RC?PLXLR<`
16. Grove Master — 25, tier 8, `LR<AP?CB>CFX`

`?` is an optional solo bomb, not a replacement for fruit. Each slot gets one roll before the warning, starting at 15% on level 9 and rising five percentage points per level to 50% on level 16. Skipped beats never reroll it. Every pair of bombs has at least two fruit-only waves between them, including across pattern repeats.

With no misses, levels 5–7 have two bombs, level 8 has three, levels 9–12 have three to five, 13–14 have four to six, and 15–16 have five to seven. Misses can extend the pattern. The last required fruit never triggers another warning.

## Timing and fairness

Tier 0 targets 1.4 seconds. Tiers 1–8 use the same [bounded Fibonacci curve](music.md) as Endless. Every gap rounds to whole beats, with a safety floor of 600 ms. Bamboo Slice uses mostly three-beat throws. A single Ninja Dojo beat would be only 429 ms, so levels 15–16 cap at two beats (857 ms) and use the tougher patterns and quotas for the final challenge. Slow stretches target intervals by 4/3 without changing pitch.

Each chapter has four [measured music cues](music.md#campaign-loops). An attempt starts with a fresh clock and at least a second of lead-in: two beats on the original tracks, three on Bamboo Slice and Ninja Dojo. Pause and tracking loss freeze that clock. The soundtrack follows it, even when rejoining after mute.

Every pattern opens with at least two safe throws. Hazard waves get at least 1.25 game seconds of warning and the field to themselves. Stale swipes are discarded at bomb launch. Busy beats are skipped, never caught up. At most four objects fly together, and the last pair becomes a single if only one more fruit is needed.
