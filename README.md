# Laser Shooter: Holo-Scope

A fidget toy for **Meta Ray-Ban Display** glasses. A holographic sniper scope powers on in front of whatever you're looking at. Pinch, and red plasma bolts streak in from the lower corners, shrink into the distance and detonate on the crosshair. Your score climbs.

**Launch URL:** https://lundnm.github.io/laser-shooter/

## How to use it

| Input | What it does |
|---|---|
| Pinch / select | Fire one bolt |
| Swipe | Nothing (so you can't misfire) |
| Back | Leave the app |

- **Aim by turning your head:** the scope is fixed at the center of your view.
- **Bolts alternate:** right, left, right. Pinch quickly and 3–4 bolts chase each other in.
- **Points land when a bolt hits** the crosshair (about half a second after the pinch): a white-hot flash, a shockwave ring and sparks.
- **Combos:** pinches less than about 1 s apart build an **xN** combo, up to x10. Each hit scores its combo number. The **heat ring** around the scope lights one segment per step and drains while you wait, so you can see how long you have. At x10 the scope goes into **OVERDRIVE**.
- **Recoil:** the scope's brackets kick on every pinch.
- **Milestones:** crossing 1K, 10K, 100K, 1M… sets off a big shockwave.
- **Lifetime score:** one running total that only grows. There's no reset and nothing to buy.

> The glasses don't let web apps use the camera, so the app can't see what you're aiming at. The bolts only *look* like they hit what you're viewing, and points come from firing.

## Battery and offline

- Nothing animates while you're not shooting, and nothing draws while the display is off. If the display turns off mid-shot, those shots still score.
- A service worker caches the app, so it works offline after one online launch.

## Data

Only your lifetime score is saved (`localStorage`, key `laser-shooter:score`). Nothing is sent anywhere.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css`, `app.js` | The app: scope, bolts, impacts, heat ring, milestones and score |
| `holo-font.woff2` | Score numerals (Orbitron, SIL Open Font License, see `holo-font-OFL.txt`) |
| `sw.js` | Service worker for offline use |
| `icon.svg`, `icon.png`, `favicon.png` | Icons |
| `.well-known/meta-wearables-manifest.json` | Web App manifest for the glasses |
| `.nojekyll` | Keeps GitHub Pages from dropping `.well-known/` |

Plain HTML, CSS and JS with no build step, rendered on a 600×600 additive display, where black is see-through.
