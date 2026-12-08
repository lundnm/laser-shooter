# Laser Shooter

A fidget toy for **Meta Ray-Ban Display** glasses. Line something up in the 8-bit sniper sight and pinch. Red blaster bolts fly in from the lower corners, burst on the crosshair, and your score climbs.

**Launch URL:** https://lundnm.github.io/laser-shooter/

## How to use it

| Input | What it does |
|---|---|
| Pinch / select | Fire one bolt |
| Swipe | Nothing (so you can't misfire) |
| Back | Leave the app |

- **Aim by turning your head:** the sight is fixed at the center of your view.
- **Bolts alternate:** right, left, right. Pinch quickly and 3–4 bolts chase each other in.
- **Points land when a bolt hits** the crosshair (about half a second after the pinch), with an impact burst.
- **Combos:** pinches less than about 1 s apart build an **xN** combo, up to x10. Each hit scores its combo number, and bigger combos make bigger bursts. Pause for a second and the combo resets.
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
| `index.html`, `style.css`, `app.js` | The app: sight, bolts, bursts, combo and score |
| `sw.js` | Service worker for offline use |
| `kit/` | Shared 8-bit kit: pixel font, palette (with the laser reds) |
| `icon.svg`, `icon.png`, `favicon.png` | Icons |
| `.well-known/meta-wearables-manifest.json` | Web App manifest for the glasses |
| `.nojekyll` | Keeps GitHub Pages from dropping `.well-known/` |

Plain HTML, CSS and JS with no build step, rendered on a 600×600 additive display, where black is see-through.
