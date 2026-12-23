# DUSTWAKE

**A top-down desert survival game.** One life. Three signal parts. One way out.

Scavenge the Salt Flats, keep your body running, slip past Raiders and Nets, recover three signal parts, and call extraction from The Spire. Ammo is rare. Every round is a small, loud miracle.

**Play in your browser:** https://thumbertraymond-jpg.github.io/dustwake/

![DUSTWAKE title screen](docs/screenshots/menu.png)

## Run it locally

You need a recent Node.js LTS release.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

To make a production build:

```bash
npm run build
npm run preview
```

`npm run build` runs the TypeScript check and writes a static site to `dist/`. The base path is relative, so `dist/` works on GitHub Pages, in a sub-folder, or on any static host.

The game runs fully in the browser. There is no backend, no account, and no save file.

## How to play

You wake up in a dead desert with one revolver round, one canteen, one ration, and no medkits. The sand does not care.

1. **Scavenge the wastes.** Walk into a named site and hold `E` to search its caches. Each cache takes about two seconds and makes a little noise. Caches do not refill.
2. **Keep the body running.** Health, hunger, and water sit in the top-left HUD. Hunger and water fall over time, faster on the move and faster still while sprinting. If either reaches zero, health starts to fall.
3. **Stay unseen.** Raiders and Nets look in front of them. A sight cone and an awareness meter show when a guard is noticing you. When the meter fills, the guard shouts and nearby allies rush in.
4. **Recover three signal parts.** One part is hidden at each marked site: **Cinder Camp**, **Convoy 13**, and **Relay Tower 7**. These sites are guarded, and the part can sit in any cache there, so search until it turns up.
5. **Signal The Spire.** With all three parts, stand still at The Spire and hold `E` for about five seconds. The signal pulses noise that pulls in hunters. Moving interrupts the progress, and leaving lets it decay.
6. **Get out.** Hold until the signal reaches 100%. If you die first, the run is over.

### Sites

| Site | What it usually holds | Notes |
| --- | --- | --- |
| The Dry Well | Water | No guards, no ammo |
| Dustline Diner | Food | No guards, no ammo |
| St. Jude Clinic | Medkits | Near a Net pack |
| Bus Graveyard | Mixed supplies | Small chance of ammo |
| Bleached Hollow | Mixed supplies | Small chance of ammo |
| Sunken Market | Mixed supplies | Small chance of ammo |
| Cinder Camp | **Signal part** + ammo | Guarded by Raiders |
| Convoy 13 | **Signal part** + ammo | Guarded by Raiders; may hold extra rounds |
| Relay Tower 7 | **Signal part**, supplies | Guarded by Nets; small chance of ammo |
| The Spire | Extraction point | Silent until you carry all three parts |

The three signal sites have gold markers on the minimap. Other markers appear over sites in the world.

### Vitals and supplies

| Need | Supply key | Restored | Notes |
| --- | --- | --- | --- |
| Health | `3` Medkit | +48 | Raider melee does 13. Net melee does 8. A weighted net does 5. |
| Hunger | `2` Rations | +38 | Falls slowly. At zero, health drains. |
| Water | `1` Canteen | +40 | Falls faster than hunger. At zero, health drains faster. |

You start with 1 canteen, 1 ration, and 0 medkits. You can carry up to 9 of each. Supplies are never used automatically; press the key or click the quick slot when you need it.

### Enemies and stealth

| Enemy | Health | Sight range | Attack |
| --- | --- | --- | --- |
| Raider | 100 | 425 | Melee, 13 damage |
| Net | 55 | 460 | Weighted net (5 damage, slows you to a crawl for about 3 seconds) and melee, 8 damage |

- **Vision** needs a clear line of sight. Rocks, wrecks, tents, and buildings block it. Awareness fills only while you stand in a cone with a clear view, and it fills faster at close range.
- **Raiders** are tougher and hit harder. **Nets** have slightly longer sight and throw weighted nets when they go on alert. A net does not stop you from aiming, firing, or swinging; it just makes running away very hard.
- **Alert states** appear at the top of the screen: `UNSEEN`, `THEY'RE WARY`, and `SPOTTED`. An alerted enemy who loses sight of you searches your last known position for a while.
- **Shouting** pulls in other enemies within 440 units. One guard who sees you can turn a whole camp hostile.
- **Crouching** (`C`) slows you down but cuts enemy sight range to 60% and makes your scavenging quieter. You cannot sprint while crouched.
- **Sprinting** (`Shift`) is fast, but it makes noise, extends the range at which enemies can see you, and drains hunger and water faster.
- **Gunshots** are heard up to 1,050 units away. Enemies who hear one come to investigate. Scavenging and machete swings also make noise, but over a much smaller radius.

### Weapons

| Weapon | Input | Power | Noise |
| --- | --- | --- | --- |
| Salvaged Revolver | Left mouse | One round drops any Raider or Net | Very loud, heard up to 1,050 units |
| Machete | Right mouse | 58 damage. One swing drops a Net; two drop a Raider | Quiet, short reach |

The revolver starts with **1 round** and holds at most 6. Cinder Camp and Convoy 13 always hold one round; Relay Tower 7, Bus Graveyard, Bleached Hollow, and Sunken Market have a small chance of one. The Dry Well and Dustline Diner hold no ammo. Every shot counts.

### Controls

| Input | Action |
| --- | --- |
| `W A S D` / arrow keys | Move |
| Mouse | Aim |
| Left mouse | Fire the revolver |
| Right mouse | Swing the machete |
| `E` (hold) | Scavenge a cache or send the signal at The Spire |
| `1` / `2` / `3` | Use Water / Rations / Medkit |
| `Shift` | Sprint |
| `C` | Toggle crouch |
| `M` | Mute or unmute sound |
| `Esc` | Pause or resume |

The pause screen lists the same controls.

## Screenshots

| Spotted | Caught in a net | Sending the signal |
| --- | --- | --- |
| ![Raiders and Nets closing in after the player is spotted](docs/screenshots/spotted.png) | ![Player slowed by a weighted net while a Net closes in](docs/screenshots/netted.png) | ![Signal extraction in progress at The Spire](docs/screenshots/extraction.png) |

![Start of a run near The Spire](docs/screenshots/gameplay.png)

## How it is built

- **Vite** for the dev server and production build.
- **TypeScript** in strict mode for all game logic.
- **Canvas 2D** for the world, characters, effects, and minimap art. There is no game framework.
- **Web Audio** for every sound. Gunshots, nets, footsteps, alerts, and the ambient wind are synthesized at runtime; there are no audio files.
- **Fontsource** for the bundled Barlow Condensed and JetBrains Mono fonts (SIL Open Font License 1.1).

The build is a single static bundle plus fonts. It makes no network requests at runtime.

### Project layout

| Path | Purpose |
| --- | --- |
| `index.html` | Menu, HUD, pause and end screens, and SVG icons |
| `src/main.ts` | Boots fonts, UI, and the game; exposes the live game for debugging |
| `src/game.ts` | Input, run flow, movement, vitals, combat, enemy AI, scavenging, extraction, HUD sync |
| `src/world.ts` | Map layout, sites, loot tables, enemy spawns, terrain and site drawing |
| `src/render.ts` | Player, enemy, pickup, net, and effect drawing |
| `src/ui.ts` | HUD, prompts, toasts, minimap, and overlays |
| `src/audio.ts` | Synthesized sound effects and ambient wind |
| `src/model.ts` | Gameplay state interfaces |
| `src/types.ts`, `src/math.ts` | Shared types and math helpers |
| `src/style.css` | Visual design and responsive layout |

There is no automated test suite. `npm run typecheck` and `npm run build` are the code checks.

## Notes and limits

- Built for desktop keyboard and mouse. There are no touch controls.
- Requires a modern browser with Canvas 2D and Web Audio.
- Each run is one life with no checkpoints or saves. Your mute preference is the only thing stored (in `localStorage`).
- The layout targets 1024×693 and larger. On short screens the title screen scrolls to show the survival brief, but the play button stays visible.
- All runs are self-contained and offline once loaded.

## License

No license file is included yet. The bundled Barlow Condensed and JetBrains Mono fonts remain under the SIL Open Font License 1.1 via Fontsource.
