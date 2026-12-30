# SAR Command — Architecture & Codebase Reference

> **Build:** `v0.5.2` (Pre-Phase 5) | **Save Schema:** `SAVE_VERSION = 7` | **Storage Key:** `sar_command_save_v1` | **Stack:** Vanilla ES Modules (zero build step) + Tailwind CDN + HTML5 2D Canvas

---

## 1. Project Overview & Boot Flow

- **GitHub Pages Root Redirect:** [../index.html](../index.html) (`11` lines) immediately redirects visitors via `<meta http-equiv="refresh" content="0; url=./SAR%20Command/" />` into `SAR Command/`.
- **App Entry Point:** [index.html](./index.html) loads:
  1. Tailwind CSS CDN + Google Fonts (`Inter`, `JetBrains Mono`)
  2. Inline SVG mountain favicon
  3. [css/styles.css](./css/styles.css) (portrait `max-width: 430px` phone shell, tactical buttons, VHF radio LCD styling, standing scale, Night Ops path colors)
  4. `<script type="module" src="./js/main.js"></script>`
- **Boot Sequence (`js/main.js`):**
  1. Registers `showToast` callback into `state.js` via `setToastNotifier(showToast)` to keep `state.js` decoupled from `ui.js`.
  2. Attaches all startup DOM event listeners (including single-owner delegated listeners for `#search-grid`, `#search-volunteer-bar`, `#radio-alert-actions`, `#world-map-pins`, etc.).
  3. Calls `initDevTools()` only when `DEV_MODE === true` (in `js/config.js`).
  4. On `DOMContentLoaded`, runs the short splash progress animation, refreshes the Start Screen (`Load Game` availability), and reveals `#screen-start`.

### Strict Acyclic ES Module Dependency Graph
```text
narrativePools.js  (pure static narrative text — zero imports)
  └── config.js    (constants, balance tables, helpers + re-exports narrativePools.js)
        └── state.js
              ├── mapEngine.js
              ├── playtestReport.js
              ├── renderers/hqCanvas.js
              ├── renderers/searchMapCanvas.js
              ├── renderers/worldMapCanvas.js
              └── ui/shared.js  (Layer 0 UI leaf: showScreen, showToast — NEVER imports engine)
                    ├── ui/hubScreens.js        (Layer 1: Start, HQ, Roster, Upgrades, Agencies)
                    │     ├── ui/dispatchView.js  (Layer 2: World Map & Dispatch overlay)
                    │     └── ui/searchHud.js     (Layer 2: Active Search HUD, Grid, Crew Bar, Radio Log)
                    ├── ui/modalsAndEndings.js  (Layer 1: Debrief, Victory, Game Over, Radio Alert, Settings)
                    └── ui.js  (thin barrel re-exporting all 36 public UI functions)
                          └── engine/shared.js  (Layer 0 engine leaf helpers)
                                ├── engine/debrief.js      (Layer 1)
                                ├── engine/orders.js       (Layer 1)
                                └── engine/radioAlerts.js  (Layer 2: imports shared, orders, debrief)
                                      └── engine/simulation.js  (Layer 3: imports shared, orders, radioAlerts, debrief)
                                            └── engine.js  (thin barrel re-exporting public engine API)
                                                  └── devTools.js  (optional; initialized only if DEV_MODE === true)
                                                        └── main.js  (composition root & DOM event wiring)
```
**Key Architectural Rule:** `ui.js` MUST NEVER import `engine.js`. All interactive callbacks from UI buttons are wired at the composition root (`main.js`).

---

## 2. File Map (`SAR Command/`)

| File | Lines | Responsibility |
| :--- | ---: | :--- |
| [index.html](./index.html) | 1,673 | All 11 screens (`#screen-*`), all modals (`#modal-*`, including `#modal-game-settings`, `#modal-mission-menu`, `#modal-radio-alert`, `#modal-dev-tools`), portrait shell markup, zero inline `on*=` handlers. |
| [css/styles.css](./css/styles.css) | 338 | Portrait phone frame (`max-width: 430px`), custom scrollbars, `.btn-primary`/`.btn-secondary`, `.quad-tile` states, Day (cyan) vs. Night Ops (yellow) pathing CSS, VHF radio bezel, world-map pin pulse, Standing scale. |
| [js/narrativePools.js](./js/narrativePools.js) | 519 | Static radio, weather, clue (`RADIO_CLUE_STORIES` / `RADIO_CLUE_EXTRA_FOUND`), pull-out (Standard + Mature), IC response, Trailhead Duty, arrival, sector-cleared, and Agency Administrator debrief text pools (zero imports). |
| [js/config.js](./js/config.js) | 794 | Core constants & balance tables (`DEV_MODE`, `PLAYTEST_VERSION`, `MATURE_CONTENT_CHANCE`, `CONFIG`, `HQ_TIERS`, `EQUIPMENT_CATALOG` with `icon`/`shortLabel`, `WEATHER_TYPES`, `COUNTY_AGENCIES`, `CARRY_TIERS`, `EVENT_TEMPLATES`, `TH_INTEL_ODDS_BY_CAP`, `TH_ENTRY_RISK_BY_CAP`), formatting/stat helpers, and barrel re-exports of `js/narrativePools.js`. |
| [js/state.js](./js/state.js) | 756 | Owns shared mutable `state` singleton (`commanderState`, `missionState`, `dispatchReports`, UI selections), settings getters/defaults, procedural crew & incident generation, world-map pin placement, and `localStorage` save/load/backfill (`sar_command_save_v1`). |
| [js/mapEngine.js](./js/mapEngine.js) | 1,104 | Terrain map generation, Dijkstra shortest-path routing (search, Return-to-TH, extraction), travel/search/stamina/risk math, Night Ops & equipment modifiers (`isFireMission`), Assumed Quadrant calculation, and Assignment/Extraction preview builders. |
| [js/engine.js](./js/engine.js) | 54 | Thin barrel re-exporting all public mission engine symbols from `js/engine/*` so `main.js` and `devTools.js` import paths stay stable. |
| [js/engine/shared.js](./js/engine/shared.js) | 293 | Acyclic Layer-0 engine leaf helpers: `[HH:MM]` radio log stamping (`appendMissionRadioLog`), radio alert queue, extraction ETA/retarget helpers, Assumed Quadrant recalculation, TH Duty eligibility, idle-crew guards, and clock stop/resume hook. |
| [js/engine/orders.js](./js/engine/orders.js) | 597 | Crew card selection (`handleCrewCardClick` with 220ms ghost-tap guard), assignment confirm/cancel, Standby, Return to TH / TH Duty, Rest, Extraction & Litter Team Assist (`countedAssists` deduplication). |
| [js/engine/radioAlerts.js](./js/engine/radioAlerts.js) | 1,032 | Anti-repeat selector (`pickNoRepeat`), `MATURE_CONTENT_CHANCE` gate, all incoming VHF/NOAA alert builders (clue, injury, pull-out, Trailhead, weather, arrival, patient located), and `#modal-radio-alert` choice resolver. |
| [js/engine/simulation.js](./js/engine/simulation.js) | 1,383 | Mission lifecycle (`startMission`, `deployAgencySupport`, `handleTileTap`, `resolveOneMinute`), execution clock loop (`1x/2x` Mission Pace), and idle-crew execution guard. |
| [js/engine/debrief.js](./js/engine/debrief.js) | 486 | After-action resolution (`endMission`): payouts, Night Ops scaling, SAR Agency Standing (`0–15`), Strike/Grace penalties, crew walkouts, Victory trigger, and Playtest mission snapshot. |
| [js/ui.js](./js/ui.js) | 56 | Thin barrel re-exporting all 36 public UI functions from `js/ui/*` so `main.js`, `js/engine/*`, and `devTools.js` import paths stay stable. |
| [js/ui/shared.js](./js/ui/shared.js) | 47 | Acyclic Layer-0 UI leaf helpers (`showScreen`, `showToast`). |
| [js/ui/hubScreens.js](./js/ui/hubScreens.js) | 951 | Start/Intro screens, Operations HQ Hub (`renderLoadoutStrip` reading `EQUIPMENT_CATALOG`), Crew Roster + hiring/dismissal, Upgrades + purchases, County Agencies + Support modal. |
| [js/ui/dispatchView.js](./js/ui/dispatchView.js) | 347 | Dispatch Regional World Map pins, incident report inspection overlay, and `$50` cycle refresh button. |
| [js/ui/searchHud.js](./js/ui/searchHud.js) | 1,153 | Active Search HUD & Grid (`renderSearchScreen`), directional pathing SVG, Sector Info Inspector, Crew Bar, Field Radio Transcript modal (`#modal-radio`), and Playtest Report copy/download controls. |
| [js/ui/modalsAndEndings.js](./js/ui/modalsAndEndings.js) | 894 | After-Action Debrief (with `#debrief-ic-notes` reset), Campaign Victory, Game Over, Incoming Radio Alert modal (`#modal-radio-alert`), and Game Settings modal (`#modal-game-settings`). |
| [js/main.js](./js/main.js) | 590 | Composition root: binds all startup & delegated DOM event listeners, connects UI controls to `engine.js`/`ui.js`/`state.js`, and runs boot initialization. |
| [js/playtestReport.js](./js/playtestReport.js) | 288 | Builds structured plain-text Playtest Reports (`v0.5.2`) with telemetry, IC Commander Notes, and `[HH:MM]` radio logs; handles clipboard copy (with mobile `<textarea>` fallback) and `.txt` file download. |
| [js/devTools.js](./js/devTools.js) | 622 | Isolated playtest/sandbox drawer (`#modal-dev-tools`, `Shift+D`) with 1-click career presets, resource/standing/dispatch manipulators, and in-mission debug triggers (uses shared `appendMissionRadioLog` & `formatMoney`; inactive when `DEV_MODE = false`). |
| [js/renderers/hqCanvas.js](./js/renderers/hqCanvas.js) | 844 | 16-bit pixel-art Exterior Operations HQ Compound renderer (4 visual upgrade tiers + animation loop) and Active Search HQ Staging Area strip renderer. |
| [js/renderers/searchMapCanvas.js](./js/renderers/searchMapCanvas.js) | 601 | 16-bit pixel-art Active Search terrain canvas, Night Ops darkness & moving headlamp light pools overlay, Patient Extraction emerald route & medical cross overlay, and Trailhead canvas. |
| [js/renderers/worldMapCanvas.js](./js/renderers/worldMapCanvas.js) | 272 | 16-bit stylized Regional World Map canvas for `#screen-dispatch` (alpine peaks, timber, river gorge, town HQ marker, shimmer/radar animation loop). |

---

## 3. State & Persistence Ownership

| Concept | Owner Module | Readers | Mutators |
| :--- | :--- | :--- | :--- |
| **`state.commanderState`** (career funds, Influence, Standing `0–15`, Strikes `0–4`, HQ tier, equipment, roster, `standingOrders`) | `js/state.js` | All runtime modules | `state.js` (creation/load), `ui.js` (hiring, dismissals, upgrades, settings), `engine.js` (mission rewards, fines, walkouts, Influence overrides, in-mission crew status), `devTools.js` (when `DEV_MODE = true`) |
| **`state.commanderState.settings`** (`missionPace: 1\|2`, `weatherAlerts: bool`, `defaultOperationMode: 'check_in'\|'auto_search'`, `matureContent: bool`) | `js/state.js` (`createDefaultSettings`, getters, `loadSavedGame` backfill) | `engine.js`, `ui.js` | `ui.js` (`set*Setting` auto-saves immediately via `saveGame(false)`) |
| **`state.missionState`** (ephemeral active mission: tiles, patients, timers, intel, weather, radio logs, telemetry, `recentNarrativeMap`) | `js/state.js` (slot) / `js/engine.js` (lifecycle) | `engine.js`, `mapEngine.js`, `ui.js`, `renderers/searchMapCanvas.js`, `renderers/hqCanvas.js`, `playtestReport.js` | `engine.js` (sole normal mutator), `devTools.js` (debug triggers only) |
| **`state.dispatchReports`** | `js/state.js` (`populateDispatchBoard`, `topUpDispatchBoard`) | `ui.js`, `worldMapCanvas.js`, `engine.js` | `state.js`, `ui.js` (refresh/upgrade top-up), `engine.js` (post-mission replenishment), `devTools.js` |
| **`localStorage` Save Key** (`sar_command_save_v1`) | `js/config.js` (`CONFIG.STORAGE_KEY`, `CONFIG.SAVE_VERSION = 7`) & `js/state.js` (`saveGame`, `loadSavedGame`, `clearSavedGame`) | `ui.js`, `main.js` | `state.js` only |
| **`PLAYTEST_VERSION`** (`'v0.5.2'`) | `js/config.js` | `playtestReport.js` | Config constant only |

---

## 4. Core Boundaries & Invariants

1. **Master Feature & Balance Flags (`js/config.js`):**
   - `DEV_MODE` (`js/config.js`) — when `false`, `#btn-dev-pill`, `#btn-menu-dev`, `#modal-dev-tools`, and `Shift+D` are completely disabled; toggle to `true` only during active playtest debugging.
   - `MATURE_CONTENT_CHANCE = 0.17` (~1 in 6 eligible events) — single centralized probability constant read by `shouldUseMatureVariant()` in `js/engine/radioAlerts.js`. Always `0%` when `commanderState.settings.matureContent === false`.
   - `CONFIG.TICK_INTERVAL_MS = 44` — `2x` runs at `44ms`/sim-min; `1x` (default) runs at `88ms`/sim-min via `getMissionTickIntervalMs()`.
   - `CONFIG.SAVE_VERSION = 7` — 5-tier HQ ladder starts at Level 0 (`Canvas Command Tent`); Level 1 (`Small Operations Shack`) unlocks Medium & High local calls; Level 2+ unlocks Night Ops; Level 4 is `MAX`. New `commanderState.settings` fields must backfill safely in `loadSavedGame()`.
2. **Strict `#modal-radio-alert` Footer Contract:**
   - **Left Button (Grey, `btn-secondary`, `resume: false`):** MUST always close the alert and **keep the mission clock paused**.
   - **Right Button (Orange, `btn-primary`, `resume: true`):** MUST always close the alert and **resume the mission clock** (subject to idle-crew protection and dropped-patient stabilization safety).
   - Influence override buttons (`Stay in Field` / `Push Through`) sit above the 2-button row and never replace or invert the grey/orange pause/resume buttons.
3. **No Native Browser Dialogs or Inline Event Attributes:**
   - Zero `window.alert` or `window.confirm` calls anywhere in the project; all confirmations use custom tactical modals (`#modal-abort`, `#modal-dismiss`, `#modal-roster-refresh`).
   - Zero inline `on*=` attributes in `index.html` or JS template strings; all events use `addEventListener` (with single-owner delegation on dynamic containers like `#search-volunteer-bar`).
4. **Mid-Mission Menu vs. HQ Menu Isolation:**
   - `#modal-menu` (HQ / Dispatch) contains `Save Game`, `Game Settings`, `How to Play`, and `Return to Title Screen` — NEVER `Abort Mission`.
   - `#modal-mission-menu` (Active Search `#btn-search-menu`) pauses the mission clock, provides `Game Settings`, `How to Play`, `Back to Mission`, and isolates the red `Abort Mission` pill at the bottom.
5. **Target Boundary for Phase 5 (Hex Grid Migration):**
   - **Game Logic (`js/engine.js`):** Operates on tile IDs, patient states, crew statuses, and tick loops — stays geometry-agnostic.
   - **Grid Geometry & Pathfinding (`js/mapEngine.js`):** Owns tile coordinates, adjacency/neighbor graph, distance/direction math, and shortest-path routing.
   - **Canvas Rendering (`js/renderers/searchMapCanvas.js`):** Owns pixel terrain, Night Ops light masks, and extraction route strokes.
   - **Known Pre-Phase 5 Square-Grid Seams to Abstract Before Hex:** `js/ui/searchHud.js` currently lays out `#search-grid` with CSS `repeat(gridSize, ...)` and computes 4-way `n/s/e/w` `ARM_POINTS` from `tile.row`/`tile.col`, `#search-map-wrapper` / `#trailhead-quad-wrapper` assume square tiles (`index.html`), and `config.js`/`js/ui/dispatchView.js`/`playtestReport.js` label maps as `${gridSize}x${gridSize}`.
