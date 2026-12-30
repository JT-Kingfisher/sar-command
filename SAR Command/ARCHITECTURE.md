# SAR Command — Architecture & Codebase Reference

> **Build:** `v0.5.4` (Pre-Phase 5.0 Checkpoint) | **Save Schema:** `SAVE_VERSION = 8` | **Storage Key:** `sar_command_save_v1` | **Stack:** Vanilla ES Modules (zero build step) + Tailwind CDN + HTML5 2D Canvas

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
  2. Attaches all startup & delegated DOM event listeners (`#search-grid`, `#search-volunteer-bar`, `#radio-alert-actions`, `#world-map-pins`, `#agencies-list`, `#agency-support-list`, `#debrief-back-to-back-box`, `#modal-tutorial`, etc.).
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
                    ├── ui/hubScreens.js        (Layer 1: Start, HQ, Roster, Upgrades, 2-step County Agencies)
                    │     ├── ui/dispatchView.js  (Layer 2: World Map & Dispatch overlay)
                    │     └── ui/searchHud.js     (Layer 2: Active Search HUD, Grid, Crew Bar, Radio Log)
                    ├── ui/modalsAndEndings.js  (Layer 1: Debrief, Back-to-Back, Victory, Game Over, Radio Alert, Tutorial, Settings)
                    └── ui.js  (thin barrel re-exporting all 43 public UI functions)
                          └── engine/shared.js  (Layer 0 engine leaf helpers)
                                ├── engine/debrief.js      (Layer 1: endMission, denyBackToBackCall)
                                ├── engine/orders.js       (Layer 1: crew orders, rest, TH duty, extraction)
                                └── engine/radioAlerts.js  (Layer 2: imports shared, orders, debrief)
                                      └── engine/simulation.js  (Layer 3: imports shared, orders, radioAlerts, debrief)
                                            └── engine.js  (thin barrel re-exporting all 39 public engine functions)
                                                  └── devTools.js  (optional; initialized only if DEV_MODE === true)
                                                        └── main.js  (composition root & DOM event wiring)
```
**Key Architectural Rule:** `js/ui/*` MUST NEVER import `js/engine/*`. All interactive callbacks from UI buttons (`Accept Call`, `Deny Call`, `Deploy`, tutorial clock pauses, etc.) are wired at the composition root (`js/main.js`).

---

## 2. File Map (`SAR Command/`)

| File | Lines | Responsibility |
| :--- | ---: | :--- |
| [index.html](./index.html) | 1,823 | All 11 screens (`#screen-*`), all modals (`#modal-help`, `#modal-menu`, `#modal-mission-menu`, `#modal-game-settings`, `#modal-abort`, `#modal-dismiss`, `#modal-roster-refresh`, `#modal-radio`, `#modal-agency-support`, `#modal-tutorial`, `#modal-radio-alert`, `#modal-back-to-back`, `#modal-dev-tools`), portrait shell markup, zero inline `on*=` handlers. |
| [css/styles.css](./css/styles.css) | 338 | Portrait phone frame (`max-width: 430px`), custom scrollbars, `.btn-primary`/`.btn-secondary`, `.quad-tile` states, Day (cyan) vs. Night Ops (yellow) pathing CSS, VHF radio bezel, world-map pin pulse, Standing scale. |
| [js/narrativePools.js](./js/narrativePools.js) | 544 | Static radio, weather, clue (`RADIO_CLUE_STORIES` / `RADIO_CLUE_EXTRA_FOUND`), pull-out (Standard + Mature), IC response, Trailhead Duty, arrival, sector-cleared, Agency Administrator debrief, and Back-to-Back callout/refusal text pools (zero imports). |
| [js/config.js](./js/config.js) | 1,198 | Core constants & balance tables (`DEV_MODE`, `PLAYTEST_VERSION = 'v0.5.4'`, `MATURE_CONTENT_CHANCE`, `BACK_TO_BACK_*`, `CONFIG`, `HQ_TIERS` Lv.0–4, `COMMANDER_RANKS`, `HQ_DIFFICULTY_WEIGHTS`, 4-level `EQUIPMENT_CATALOG`, `WEATHER_TYPES`, 3-tier `COUNTY_AGENCIES`, `CARRY_TIERS`, `EVENT_TEMPLATES`, `TUTORIAL_TIPS`, `TH_INTEL_ODDS_BY_CAP`, `TH_ENTRY_RISK_BY_CAP`), pure lookup/stat helpers, and barrel re-exports of `js/narrativePools.js`. |
| [js/state.js](./js/state.js) | 923 | Owns shared mutable `state` singleton (`commanderState`, `missionState`, `dispatchReports`, UI/modal view state), `settings` & `tutorial` defaults/getters/backfill, `peakInfluence` sync, procedural crew & HQ-weighted incident generation, world-map pin placement, and `localStorage` save/load (`sar_command_save_v1`, `SAVE_VERSION = 8`). |
| [js/mapEngine.js](./js/mapEngine.js) | 1,234 | Terrain map generation, Dijkstra shortest-path routing (search, Return-to-TH, extraction), travel/search/stamina/risk math, 4-level Field Gear + 3-tier County Services + Night Ops modifiers (`isFireMission`), structured Extraction Window (`Base + Modifiers = Total`), Assumed Quadrant calculation, and Assignment/Extraction preview builders. |
| [js/engine.js](./js/engine.js) | 57 | Thin barrel re-exporting all 39 public mission engine functions from `js/engine/*` so `main.js` and `devTools.js` import paths stay stable. |
| [js/engine/shared.js](./js/engine/shared.js) | 293 | Acyclic Layer-0 engine leaf helpers: `[HH:MM]` radio log stamping (`appendMissionRadioLog`), radio alert queue, extraction ETA/retarget helpers, Assumed Quadrant recalculation, TH Duty eligibility, idle-crew guards, and clock stop/resume hook. |
| [js/engine/orders.js](./js/engine/orders.js) | 597 | Crew card selection (`handleCrewCardClick` with 220ms ghost-tap guard), assignment confirm/cancel, Standby, Return to TH / TH Duty, Rest, Extraction & Litter Team Assist (`countedAssists` deduplication). |
| [js/engine/radioAlerts.js](./js/engine/radioAlerts.js) | 1,047 | Anti-repeat selector (`pickNoRepeat`), `MATURE_CONTENT_CHANCE` gate, all incoming VHF/NOAA alert builders (clue, injury, pull-out, Trailhead, weather, arrival, patient located with `extractionBreakdown`), and `#modal-radio-alert` choice resolver. |
| [js/engine/simulation.js](./js/engine/simulation.js) | 1,721 | Mission lifecycle (`startMission` with Back-to-Back carry-over & `buildWeatherSchedule` 0–2 shifts, `acceptBackToBackCall`, `createDefaultSupportEffects`, 3-tier 1-callout `deployAgencySupport`, `handleTileTap`, `resolveOneMinute`), execution clock loop (`1x/2x` Mission Pace), and idle-crew execution guard. |
| [js/engine/debrief.js](./js/engine/debrief.js) | 657 | After-action resolution (`endMission`, `denyBackToBackCall`): payouts, Night Ops & Back-to-Back stakes, SAR Agency Standing (`0–15`), Strike/Grace penalties, crew walkouts, `peakInfluence` sync, HQ Level 4 Back-to-Back eligibility & carry-over snapshot, Victory trigger, and Playtest mission snapshot. |
| [js/ui.js](./js/ui.js) | 63 | Thin barrel re-exporting all 43 public UI functions from `js/ui/*` so `main.js`, `js/engine/*`, and `devTools.js` import paths stay stable. |
| [js/ui/shared.js](./js/ui/shared.js) | 47 | Acyclic Layer-0 UI leaf helpers (`showScreen`, `showToast`). |
| [js/ui/hubScreens.js](./js/ui/hubScreens.js) | 1,346 | Start/Intro screens, Operations HQ Hub (`renderLoadoutStrip`), Crew Roster (with HQ Level 2+ Paid Specialists lock + `$100` refresh), Upgrades & Equipment (Current → `↓` → Next → `MAX` HQ ladder + 4-level Field Gear `0/4 → MAX`), and 2-step County Services (`#screen-agencies` & `#modal-agency-support`). |
| [js/ui/dispatchView.js](./js/ui/dispatchView.js) | 352 | Dispatch Regional World Map pulsing `!` pins, Mission Report overlay (`EASY`/`MEDIUM`/`HARD` badges, Search Limit, Night Ops stakes), and `$50` cycle refresh button. |
| [js/ui/searchHud.js](./js/ui/searchHud.js) | 1,180 | Active Search HUD & Grid (`renderSearchScreen`, `BACK-TO-BACK`/`NIGHT OPS` badges, `Support ✓` state), directional pathing SVG, Sector Info Inspector, inverted 2-line Radio bar & `#modal-radio` transcript (newest on top, `Holding Steady` forecast), Crew Bar, and Playtest Report copy/download controls. |
| [js/ui/modalsAndEndings.js](./js/ui/modalsAndEndings.js) | 1,407 | After-Action Debrief (with `#debrief-ic-notes`, Back-to-Back alert & anti-dodge guard), `#modal-back-to-back`, Campaign Victory, Game Over, Incoming Radio Alert modal (`#modal-radio-alert` with `Base + Modifiers = Total` breakdown), Game Settings modal (`#modal-game-settings`), and unified `AGENCY ADMINISTRATOR // COMMAND BRIEFING` tutorial modal (`#modal-tutorial`). |
| [js/main.js](./js/main.js) | 736 | Composition root: binds all startup & delegated DOM listeners, wires tutorial Welcome + 9 contextual briefing triggers (clock-safe, zero lost clicks), connects UI controls to `engine.js`/`ui.js`/`state.js`, and runs boot initialization. |
| [js/playtestReport.js](./js/playtestReport.js) | 307 | Builds structured plain-text Playtest Reports (`v0.5.4`) with `Back-to-Back Callout`, full `weatherHistory` progression (`(Steady)` or `A → B → C`), tiered `Agencies Called`, `Lv.X` gear list, IC Commander Notes, and chronological `[HH:MM]` radio logs; handles clipboard copy + `.txt` download. |
| [js/devTools.js](./js/devTools.js) | 715 | Isolated playtest/sandbox drawer (`#modal-dev-tools`, `Shift+D`) with 1-click career presets (syncing `peakInfluence`), resource/standing/dispatch manipulators, `Reset Tutorial Tips & Welcome`, and in-mission shortcuts (`Reset Mission Support`, `Force Back-to-Back`, `Instant Locate`, dynamic weather shift); inactive when `DEV_MODE = false`. |
| [js/renderers/hqCanvas.js](./js/renderers/hqCanvas.js) | 1,045 | 16-bit pixel-art Exterior Operations HQ Compound renderer across 5 visual tiers (Level 0 Canvas Command Tent w/ bicycle, camp chairs & plywood SAR sign → Level 4 Regional Command Center) + Active Search HQ Staging Area strip renderer. |
| [js/renderers/searchMapCanvas.js](./js/renderers/searchMapCanvas.js) | 605 | 16-bit pixel-art Active Search terrain canvas, Night Ops darkness & level-scaled headlamp light pools (`Lv.0–4`), Patient Extraction emerald route & medical cross overlay, and Trailhead canvas. |
| [js/renderers/worldMapCanvas.js](./js/renderers/worldMapCanvas.js) | 272 | 16-bit stylized Regional World Map canvas for `#screen-dispatch` (alpine peaks, timber, river gorge, town HQ marker, shimmer/radar animation loop). |

---

## 3. State & Persistence Ownership

| Concept | Owner Module | Readers | Mutators |
| :--- | :--- | :--- | :--- |
| **`state.commanderState`** (funds/debt, `influence`, `peakInfluence`, Standing `0–15`, Strikes `0–4`, HQ tier `0–4`, `equipment.gearLevels`, vehicles, roster, `standingOrders`) | `js/state.js` | All runtime modules | `state.js` (creation/load/peak sync), `ui/hubScreens.js` (hiring, dismissals, upgrades), `engine/*` (mission rewards, fines, walkouts, Influence spend/overrides), `devTools.js` (when `DEV_MODE = true`) |
| **`state.commanderState.settings`** (`missionPace: 1\|2`, `weatherAlerts: bool`, `defaultOperationMode: 'check_in'\|'auto_search'`, `matureContent: bool`) | `js/state.js` (`createDefaultSettings`, getters, `loadSavedGame` backfill) | `engine/*`, `ui/*` | `ui/modalsAndEndings.js` (`set*Setting` auto-saves immediately via `saveGame(false)`) |
| **`state.commanderState.tutorial`** (`enabled`, `welcomeShown`, `seen: {}`) | `js/state.js` (`createDefaultTutorialState`, helpers, silent `{ enabled: false, welcomeShown: true }` backfill on legacy v8 saves) | `ui/modalsAndEndings.js`, `main.js` | `state.js` (`markTutorialTipSeen`, `setTutorialEnabled`, `resetTutorialTips`), `ui/modalsAndEndings.js` (`completeWelcomeBrief`) |
| **`state.missionState`** (ephemeral active mission: tiles, patients, timers, intel, `weatherSchedule`/`weatherShiftIndex`/`weatherHistory`, `agencySupportUsed`/`activeSupportEffects`, `isChainedMission`, radio logs, telemetry, `recentNarrativeMap`) | `js/state.js` (slot) / `js/engine/*` (lifecycle) | `engine/*`, `mapEngine.js`, `ui/*`, `renderers/searchMapCanvas.js`, `renderers/hqCanvas.js`, `playtestReport.js` | `engine/*` (sole normal mutator), `devTools.js` (debug triggers only) |
| **`state.pendingBackToBack`** (`status: 'pending'\|'denied'`, `report`, `crewCarryover`, `adminPrompt`, `refusalOutcome`) & UI view selectors (`selectedHqAgencyId`, `selectedSupportAgencyId`, `selectedReportId`, `inspectedTileId`, `devForceBackToBack`) | `js/state.js` | `ui/*`, `engine/*`, `main.js`, `devTools.js` | `engine/debrief.js`, `engine/simulation.js`, `main.js`, `devTools.js` |
| **`state.dispatchReports`** | `js/state.js` (`populateDispatchBoard`, `topUpDispatchBoard`, `generateIncidentReport`) | `ui/dispatchView.js`, `worldMapCanvas.js`, `engine/debrief.js` | `state.js`, `ui/dispatchView.js`, `ui/hubScreens.js`, `engine/debrief.js`, `devTools.js` |
| **`localStorage` Save Key** (`sar_command_save_v1`) | `js/config.js` (`CONFIG.STORAGE_KEY`, `CONFIG.SAVE_VERSION = 8`) & `js/state.js` (`saveGame`, `loadSavedGame`, `clearSavedGame`) | `ui/*`, `main.js` | `state.js` only |
| **`PLAYTEST_VERSION`** (`'v0.5.4'`) | `js/config.js` | `playtestReport.js` | Config constant only |

---

## 4. Core Systems, Progression Gates & Invariants

1. **Master Feature & Balance Flags (`js/config.js`):**
   - `DEV_MODE = true` — when `false`, `#btn-dev-pill`, `#btn-menu-dev`, `#modal-dev-tools`, and `Shift+D` are completely disabled.
   - `MATURE_CONTENT_CHANCE = 0.17` (~1 in 6 eligible events; always `0%` when `settings.matureContent === false`).
   - `CONFIG.TICK_INTERVAL_MS = 44` — `2x` runs at `44ms`/sim-min; `1x` (default) runs at `88ms`/sim-min via `getMissionTickIntervalMs()`.
   - `CONFIG.SAVE_VERSION = 8` — new optional fields (`peakInfluence`, `tutorial`, `settings.*`) must backfill safely inside `loadSavedGame()`.
2. **HQ Level 0–4 Ladder, Ranks & Weighted Difficulty:**
   - **5 Tiers (`HQ_TIERS`):** Level 0 (`Canvas Command Tent`, 16-bit tent/bicycle/camp chairs/plywood SAR sign art) → Level 1 (`Small Operations Shack`) → Level 2 (`Reinforced Operations Cabin`) → Level 3 (`County SAR Outpost`) → Level 4 (`Regional Incident Command Center`, `MAX`).
   - **Fixed HQ Hotspot Labels:** `HQ Upgrades`, `Crew Roster`, `Dispatch Board`, `County Services` stay fixed across all 5 levels; `#screen-upgrades` displays a focused Current → `↓` → Next Tier (`MAX` at Lv.4) view.
   - **Commander Ranks:** Strictly mapped to `station.level` (`0`: Volunteer Lead → `4`: Regional Director) via `getCommanderRank(getStationLevel())`.
   - **Mission Difficulty Weights (`HQ_DIFFICULTY_WEIGHTS`):** Governs post-tutorial dispatch generation cleanly from Level 0 (`90% Easy / 9% Medium / 1% Hard`) through Level 4 (`5% Easy / 35% Medium / 60% Hard`); Easy Mode Mission 1 at Level 0 still serves `TUTORIAL_EVENT_TEMPLATES`.
3. **Progression Gates:**
   - **Paid Employees / Specialists:** Locked below HQ Level 2 (`CONFIG.PAID_EMPLOYEES_UNLOCK_HQ_LEVEL = 2`); Local Volunteers stay open at Levels `0–4`.
   - **Night Operations:** Unlocks at HQ Level 2+ (`CONFIG.NIGHT_UNLOCK_HQ_LEVEL = 2`).
   - **Regional Multi-Casualty Missions:** Strictly gated to HQ Level 3+ (`CONFIG.REGIONAL_UNLOCK_HQ_LEVEL = 3`) plus template `minInfluence` (Dev Tools `"Spawn 6x6 Multi"` remains available on demand).
   - **Back-to-Back Priority Callouts:** Unlocks at HQ Level 4 (`BACK_TO_BACK_CALLOUT_CHANCE = 0.45`, hard cap of **1 chain per mission**, pass or fail, requiring ≥1 field-capable post-walkout crew member). Carries over exact crew stamina, in-field injuries, and RTB statuses; opens `#modal-back-to-back` (`Accept Call` / `Deny Call` with anti-dodge guard on Debrief); grants 1 fresh County Support callout and scaled `+50%` success / `-50%` fail pay, `±1` Standing, `+1` win Inf, and `+50%` fail fines (`Deny Call` applies `-1` Standing and 40% `$350` fine).
4. **4-Level Field Gear (`0/4 → MAX`):**
   - `vhf_radios`, `trauma_med_kits`, `headlamps`, and `climbing_rig` scale linearly across Levels `1–4` with 2× escalating costs (`commanderState.equipment.gearLevels`). Vehicles (`trail_atv`, `thermal_drone`, `command_truck`) remain single-tier Vehicle-Bay items.
   - `computeExtractionWindowMinutes()` returns a structured `{ baseMinutes, modifiers, totalMinutes }` breakdown rendered on `PATIENT LOCATED` and matched verbatim on `#search-hours-left` (`HH:MM`).
   - Night Ops headlamp canvas beams (`renderNightLightingOverlay`) scale progressively across `Lv.0–4`.
5. **3-Tier County Services (`police`, `fire`, `ems`, `guard`):**
   - Permanent unlocks are driven monotonically by `commanderState.peakInfluence` (spending Influence in-mission never re-locks unlocked tiers).
   - Both `#screen-agencies` and `#modal-agency-support` use a 2-step clickable agency overview → focused 3-tier detail view (`← All Agencies`).
   - Hard limit of **1 agency support callout total per mission** across all 4 agencies (`missionState.agencySupportUsed` + `activeSupportEffects`).
6. **Dynamic Weather Shifts & Inverted Field Radio Log:**
   - `buildWeatherSchedule()` rolls `0` (15%), `1` (50%, `15%–85%` of search window), or `2` (35%, Shift 1 in `15%–50%`, Shift 2 in `55%–88%`, `≥120m` apart) non-repeating shifts. `#modal-radio` shows `Expected Later` (no exact ETA spoiler) or `Holding Steady` when `forecastWeather === null`.
   - `missionState.fullRadioLog` & `radioLog` stay chronological (`[00:00]` → latest) for `playtestReport.js` (which prints full `weatherHistory`), while in-game `#radio-log-lines` and `#modal-radio` (`scrollTop = 0`) render non-mutating reversed views with the newest entry at the top.
7. **Agency Administrator Tutorial (`#modal-tutorial`, `z-[54]`):**
   - Welcome & Initial Setup Brief (Mission Pace + Weather Alerts + `Skip Tutorial` / `Begin Command (Tutorial ON)`) fires once on New Game HQ arrival; 9 once-per-career contextual briefings (4 HQ stations + 5 in-mission controls, including `TH Duty` & 4-stat key) pause the clock when in-mission and never drop clicks. Toggleable anytime in `#modal-game-settings`.
8. **Sacred UI & Dialog Guardrails:**
   - **Modal Z-Index Stack:** Standard modals (`#modal-menu`, `#modal-mission-menu`, `#modal-game-settings`, `#modal-radio`, `#modal-agency-support`, `#modal-abort`, `#modal-dismiss`, `#modal-roster-refresh`, `#modal-help`) = `z-50` < `#modal-tutorial` = `z-[54]` < `#modal-radio-alert` = `z-[55]` < `#modal-back-to-back` / `#modal-dev-tools` = `z-[58]`.
   - **`#modal-radio-alert` Footer Contract:** Left Grey (`btn-secondary`, `resume: false`) ALWAYS closes & keeps mission clock paused; Right Orange (`btn-primary`, `resume: true`) ALWAYS closes & resumes clock (subject to idle-crew & dropped-patient safety).
   - **Mid-Mission Menu Isolation:** `#modal-menu` (HQ/Dispatch) NEVER contains `Abort Mission`; `#modal-mission-menu` (`#btn-search-menu`) pauses the clock and isolates the red `Abort Mission` pill at the bottom.
   - Zero `window.alert`/`window.confirm` calls and zero inline `on*=` attributes anywhere in HTML or JS.

---

## 5. Target Boundary for Phase 5.0 (2D Hexagon Grid Migration)

The simulation engine (`js/engine/*`) operates almost exclusively on opaque tile IDs, patient states, crew statuses, and minute ticks — keeping core gameplay logic geometry-agnostic. Before Phase 5.0a begins, the verified square-grid seams across the codebase are:

| File | Current Square-Grid Seams to Abstract / Replace |
| :--- | :--- |
| [js/mapEngine.js](./js/mapEngine.js) | `generateTerrainMap()` (`ROW_LETTERS[r]` + `c+1`, 4-way `n/s/e/w` `trailDirs`/`riverDirs`, 4-neighbor ridge/cave loops); `findShortestPath()` & `findShortestExtractionPath()` (4-way `dr/dc` neighbors, bottom-row `thEntryIds` using `size % 2`); `computeAssumedQuadrant()` (Manhattan distance `Math.abs(t.row - targetTile.row) + Math.abs(t.col - targetTile.col)`); `getDirectionAndProximity()` (`dr`/`dc` delta). |
| [js/renderers/searchMapCanvas.js](./js/renderers/searchMapCanvas.js) | `renderSearchMapCanvas()`, `renderNightLightingOverlay()`, `renderExtractionOverlay()`, and `renderTrailheadCanvas()` project tiles via square `cell = W / size` (`tile.col * cell`, `(t.col + 0.5) * cell`). |
| [js/ui/searchHud.js](./js/ui/searchHud.js) | CSS Grid `repeat(gridSize, minmax(0, 1fr))` on `#search-grid`; `#trailhead-quad-wrapper` width `100 / gridSize`; 4-way `ARM_POINTS` (`n/s/e/w`) directional `"x"` trail SVG computed from `tile.row`/`tile.col`; `isFive`/`isSix` font sizing based on `gridSize`. |
| [index.html](./index.html) & [css/styles.css](./css/styles.css) | `#search-map-wrapper` (`aspect-square`), `#trailhead-quad-wrapper` (`aspect-square`, `width: 25%`), and `.quad-tile` square border/overlay rules. |
| [js/config.js](./js/config.js) & [js/state.js](./js/state.js) | `ROW_LETTERS`, `EVENT_TEMPLATES` / `TUTORIAL_EVENT_TEMPLATES` (`gridSize: 4 | 5 | 6`), and `report.gridSize`. |
| [js/ui/dispatchView.js](./js/ui/dispatchView.js), [js/ui/modalsAndEndings.js](./js/ui/modalsAndEndings.js), [js/playtestReport.js](./js/playtestReport.js) | Display labels formatting grid dimensions as `${gridSize}x${gridSize}` (`Quads`). |
| [js/engine/simulation.js](./js/engine/simulation.js), [js/engine/debrief.js](./js/engine/debrief.js), [js/devTools.js](./js/devTools.js) | Passes `report.gridSize` onto `missionState.gridSize` / `missionSnapshot.report.gridSize`, and `devTools.js` filters Regional templates via `t.gridSize === 6`. |
