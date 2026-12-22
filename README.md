# Laser Shooter: Holo-Scope Strike Runs

A short shooting game for **Meta Ray-Ban Display** glasses. Every launch opens on a 10-second first-person intro: you walk the gantry at night, duck through the hatch into a cramped cockpit full of working instruments, launch into orbit, and the scope powers on inside the window's central ring. From there the holographic sniper scope sits in front of whatever you're looking at, and solid, sunlit asteroids tumble through it against a drifting starfield. Hit one and it cracks open and bursts into chunks. Lead your shots, chain hits, don't overheat, and beat your best in 60-second runs.

**Launch URL:** https://lundnm.github.io/laser-shooter/

## How to play

| Input | What it does |
|---|---|
| Pinch / select | Skip the intro · start a run · fire one bolt · resume |
| Swipe (during a run) | Fire a **Burst** if you have one: clears every asteroid on screen |
| Back | Leave the app |

- **Lead the target:** bolts take about half a second to reach the crosshair, so pinch a beat before an asteroid crosses it. A hit scores **10 × combo**; a miss scores nothing and resets the combo.
- **Combos** build with consecutive hits up to **x10** (OVERDRIVE).
- **Burst:** every 10 hits in a row earns a Burst charge (up to 3, shown as diamonds right of the scope). Swipe to fire one: every asteroid on screen shatters and scores. Works even while venting; charges reset each run.
- **Heat:** the 10-segment ring is your barrel heat. A steady rhythm stays cool; mash and it hits the red, shows **VENT** and locks for 2 s.
- **Runs** last 60 s (the thin outer ring drains). At the end you see your score, **NEW BEST** or how far off you were, and the XP you earned.
- **Ranks:** XP from every point fills a bar: Cadet → Pilot (Nova impacts) → Ace (Gold scope) → Legend (Comet bolts). Unlocks apply automatically. Nothing to buy.
- **Lifetime total** still grows with every point, with no reset.

> The glasses don't let web apps use the camera, so the asteroids are projected; they don't know about your room.

## Battery, sound and offline

- Frames only run during the intro, during a run, and while effects finish. Hiding the display pauses a run.
- A small red arrow at the edge warns where the next asteroid will come in. Asteroids ease off a little from 40 s to 53 s, then speed up again for the finale.
- The intro has a short instrumental soundtrack that fades out slowly. During a run, each shot has a soft laser sound, each asteroid hit a small explosion, and a Burst one bigger boom. If the glasses block audio, everything plays silently.
- A service worker caches the app (including the intro and its sound), so it works offline after one online launch.

## Data

Saved on the device only (`localStorage`): lifetime total (`laser-shooter:score`), best run (`:best`), XP (`:xp`), and the status line's last temperature. The status line asks for your location to look up the outside temperature (Open-Meteo, coordinates rounded); nothing else is sent anywhere.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css`, `app.js` | The game: scope, drones, bolts, heat, runs, ranks |
| `intro.js`, `intro.ogg` | The launch intro and the starfield (canvas), and the intro's soundtrack |
| `art/` | The intro's pictures: cockpit light layers, hull, gantry, tower, vapour and Earth |
| `rocks.js` | The 3D asteroids and chunks: a small software renderer, no library |
| `sfx-laser.ogg`, `sfx-hit.ogg`, `sfx-burst.ogg` | Gameplay sounds (laser, asteroid hit, Burst) |
| `status-line.js`, `status-line.css` | Time and temperature line |
| `holo-font.woff2` | Numerals (Orbitron, SIL Open Font License, see `holo-font-OFL.txt`) |
| `sw.js` | Service worker for offline use |
| `icon.svg`, `icon.png`, `favicon.png` | Icons |
| `.well-known/meta-wearables-manifest.json` | Web App manifest for the glasses |

Plain HTML, CSS and JS with no build step, rendered on a 600×600 additive display, where black is see-through.
