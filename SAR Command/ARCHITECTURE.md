# SAR Command — Architecture & Codebase Reference

> **Build:** `v0.5.5` (Phase 4.9.8c — Pre-Phase 5.0 Ready) | **Save Schema:** `SAVE_VERSION = 8` | **Storage Key:** `sar_command_save_v1` | **Stack:** Vanilla ES Modules (zero build step) + Tailwind CDN + HTML5 2D Canvas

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
  2. Attaches all startup & single-delegated DOM event listeners (`#search-grid`, `#search-volunteer-bar`, `#idle-buddy-row`, `#preview-buddy-linkup`, `#sector-info-crew`, `#radio-alert-actions`, `#world-map-pins`, `#modal-dispatch-storm`, `#agencies-list`, `#agency-support-list`, `#debrief-back-to-back-box`, `#modal-tutorial`, etc.).
  3. Calls `initDevTools()` only when `DEV_MODE === true` (in `js/config.js`).
  4. On `DOMContentLoaded`, runs the short splash progress animation, refreshes the Start Screen (`Load Game` availability), and reveals `#screen-start`.

### Strict Acyclic ES Module Dependency Graph
```text
narrativePools.js  (pure static narrative text — zero imports)
  └── config.js    (constants, balance tables, helpers + re-exports narrativePools.js)
        └── state.js
              ├── mapEngine.js        (terrain, pathing, Buddy Team pure getters & math, previews)
              ├── playtestReport.js   (Playtest report builder, real-time formatter, Web Share API & .txt export)
              ├── renderers/hqCanvas.js
              ├── renderers/searchMapCanvas.js
              ├── renderers/worldMapCanvas.js
              └── ui/shared.js  (Layer 0 UI leaf: showScreen, showToast — NEVER imports engine)
                    ├── ui/hubScreens.js        (Layer 1: Start, HQ, Roster, Upgrades, 2-step County Agencies)
                    │     ├── ui/dispatchView.js  (Layer 2: World Map & Dispatch overlay w/ Storm Active badges)
                    │     └── ui/searchHud.js     (Layer 2: Active Search HUD, Grid, 1-Pill Buddy Teams, Radio Log, Share/Copy/.txt handlers)
                    ├── ui/modalsAndEndings.js  (Layer 1: Debrief w/ real-time readout, Back-to-Back, Victory, Game Over, Radio Alert, Dispatch Storm Advisory, Tutorial, Settings)
                    └── ui.js  (thin barrel re-exporting all 48 public UI functions)
                          └── engine/shared.js  (Layer 0 engine leaf: re-exports Buddy getters, dissolve/sync/risk helpers, wall-clock timer lifecycle, radio queue)
                                ├── engine/debrief.js      (Layer 1: endMission, weatherStandDown, storm bonus, denyBackToBackCall, timer freeze)
                                ├── engine/orders.js       (Layer 1: Buddy Team Up / Split / Move & Team Up + lockstep crew orders, rest, TH duty, extraction)
                                └── engine/radioAlerts.js  (Layer 2: imports shared, orders, debrief — Severe Weather Safety Check, 2P locate, Buddy RTB dissolve)
                                      └── engine/simulation.js  (Layer 3: imports shared, orders, radioAlerts, debrief — single-tick isBuddyLead loop, cleared-sector staging)
                                            └── engine.js  (thin barrel re-exporting all 43 public engine functions)
                                                  └── devTools.js  (optional; initialized only if DEV_MODE === true)
                                                        └── main.js  (composition root & DOM event wiring)
```
**Key Architectural Rule:** `js/ui/*` MUST NEVER import `js/engine/*`. All interactive callbacks from UI buttons (`Accept Call`, `Deploy Into Storm`, `Team Up`, `Split Team`, `Move & Team Up`, `Share`, `Deploy`, tutorial clock pauses, etc.) are wired at the composition root (`js/main.js`).

---

## 2. File Map (`SAR Command/`)

| File | Lines | Responsibility |
| :--- | ---: | :--- |
| [js/engine/simulation.js](./js/engine/simulation.js) | 1,943 | Mission lifecycle (`startMission` w/ Back-to-Back carry-over, pre-approved storm launch, wall-clock start & `buildWeatherSchedule` 0–2 shifts), `acceptBackToBackCall`, 3-tier 1-callout `deployAgencySupport`, `handleTileTap` (incl. cleared-sector `moveOnly` staging), single-tick `isBuddyLead` `resolveOneMinute` (Buddy Team lockstep, `Move & Team Up` link-up, TH Duty averaged CAP), execution clock loop (`1x/2x` Mission Pace), and idle-crew execution guard. |
| [index.html](./index.html) | 1,906 | All 11 screens (`#screen-*`), all 14 modals (`#modal-help`, `#modal-menu`, `#modal-mission-menu`, `#modal-game-settings`, `#modal-abort`, `#modal-dismiss`, `#modal-roster-refresh`, `#modal-radio`, `#modal-agency-support`, `#modal-tutorial`, `#modal-radio-alert`, `#modal-dispatch-storm`, `#modal-back-to-back`, `#modal-dev-tools`), `#search-storm-badge`, `#idle-buddy-row`, `#preview-buddy-linkup`, 3-button `Share`/`Copy`/`.txt` Debrief bar, portrait shell markup, zero inline `on*=` handlers. |
| [js/ui/modalsAndEndings.js](./js/ui/modalsAndEndings.js) | 1,530 | After-Action Debrief (`WEATHER STAND-DOWN` banner, itemized Storm Bonus, `#debrief-real-time`, `#debrief-ic-notes`, Back-to-Back alert & anti-dodge guard), `#modal-back-to-back`, `#modal-dispatch-storm` (`openDispatchStormModal` / `closeDispatchStormModal`), Campaign Victory, Game Over, Incoming Radio Alert (`#modal-radio-alert` w/ `Base + Modifiers = Total` & Severe Weather stakes box), Game Settings (`#modal-game-settings`), and unified Tutorial modal (`#modal-tutorial`). |
| [js/ui/searchHud.js](./js/ui/searchHud.js) | 1,496 | Active Search HUD & Grid (`renderSearchScreen`, `#search-storm-badge`, `BACK-TO-BACK`/`NIGHT OPS` badges, `2P` map tile tags), directional pathing SVG, Sector Info Inspector (w/ `Move & Team Up`), Assignment Preview (w/ `moveOnly`, cyan Buddy Team pill & `#preview-buddy-linkup`), inverted 2-line Radio bar & `#modal-radio` transcript, deduplicated Crew Bar (1 condensed stacked-name Team Pill per Buddy Team w/ averaged stats & `minCurrentStamina` alerts, `#idle-buddy-row`), and `Share`/`Copy`/`.txt` Playtest handlers. |
| [js/mapEngine.js](./js/mapEngine.js) | 1,404 | Terrain map generation, Dijkstra shortest-path routing (search, Return-to-TH, extraction), pure Buddy Team getters (`getBuddyPartner`, `isBuddyPaired`, `getBuddyPairMembers`, `isBuddyLead`, `getBuddyTeamLabel`, `getBuddyTeamEffectiveStats`), travel/search/stamina/risk math (incl. Buddy Team `+15%` travel, `+30%` search, `0.80x` stamina & R1–R5 risk caps `5%/10%/14%/18%/20%` w/ `0.75x` never-worse-than-solo rule), 4-level Field Gear + 3-tier County Services + Night Ops modifiers, structured Extraction Window, Assumed Quadrant calculation, and Assignment (`moveOnly`)/Extraction preview builders. |
| [js/ui/hubScreens.js](./js/ui/hubScreens.js) | 1,346 | Start/Intro screens, Operations HQ Hub (`renderLoadoutStrip`), Crew Roster (with HQ Level 2+ Paid Specialists lock + `$100` refresh), Upgrades & Equipment (Current → `↓` → Next → `MAX` HQ ladder + 4-level Field Gear `0/4 → MAX`), and 2-step County Services (`#screen-agencies` & `#modal-agency-support`). |
| [js/config.js](./js/config.js) | 1,255 | Core constants & balance tables (`DEV_MODE`, `PLAYTEST_VERSION = 'v0.5.5'`, `MATURE_CONTENT_CHANCE`, `BUDDY_TEAM_CONFIG`, `SEVERE_WEATHER_POLICY`, `BACK_TO_BACK_*`, `CONFIG`, `HQ_TIERS` Lv.0–4, `COMMANDER_RANKS`, `HQ_DIFFICULTY_WEIGHTS`, 4-level `EQUIPMENT_CATALOG`, `WEATHER_TYPES` w/ `isSevere` flag, 3-tier `COUNTY_AGENCIES`, `CARRY_TIERS`, `EVENT_TEMPLATES`, `TUTORIAL_TIPS`, `TH_INTEL_ODDS_BY_CAP`, `TH_ENTRY_RISK_BY_CAP`), pure lookup/stat helpers (`isSevereWeather`, `getMissionDifficultyTier`), and barrel re-exports of `js/narrativePools.js`. |
| [js/engine/radioAlerts.js](./js/engine/radioAlerts.js) | 1,246 | Anti-repeat selector (`pickNoRepeat`), `MATURE_CONTENT_CHANCE` gate, all incoming VHF/NOAA/Admin alert builders (clue, injury, pull-out w/ Buddy RTB auto-dissolve & Influence Override retention, Trailhead, weather, ironclad once-per-mission `generateSevereWeatherSafetyCheck`, paired arrival check-in, 2-person `triggerPatientLocated` w/ `extractionBreakdown`), and `#modal-radio-alert` choice resolver. |
| [js/renderers/hqCanvas.js](./js/renderers/hqCanvas.js) | 1,045 | 16-bit pixel-art Exterior Operations HQ Compound renderer across 5 visual tiers (Level 0 Canvas Command Tent → Level 4 Regional Command Center) + Active Search HQ Staging Area strip renderer. |
| [js/state.js](./js/state.js) | 960 | Owns shared mutable `state` singleton (`commanderState`, `missionState`, `dispatchReports`, `pendingStormReportId`, UI/modal view state), `settings` & `tutorial` defaults/getters/backfill, `peakInfluence` sync, procedural crew & HQ-weighted incident generation (`initialWeather` + `ensureNonStormAlternative` safeguard), world-map pin placement, and `localStorage` save/load (`sar_command_save_v1`, `SAVE_VERSION = 8`). |
| [js/engine/orders.js](./js/engine/orders.js) | 886 | Buddy Team commands (`formBuddyTeam`, `splitBuddyTeam`, `orderMoveAndTeamUp`), crew card selection (`handleCrewCardClick` w/ 220ms ghost-tap guard), lockstep assignment confirm/cancel (`moveOnly`), Standby, Return to TH / TH Duty, Rest, Extraction (instant 2P Buddy Team synergy) & Litter Team Assist (`countedAssists` deduplication & 3-slot cap guard). |
| [js/devTools.js](./js/devTools.js) | 795 | Isolated playtest/sandbox drawer (`#modal-dev-tools`, `Shift+D`) with 1-click career presets, resource/standing/dispatch manipulators (`Spawn Heavy Storm Call`, `Spawn Night Ops`, `Spawn 6x6 Multi`), `Reset Tutorial Tips & Welcome`, and in-mission shortcuts (`Trigger Heavy Storm` respecting once-per-mission lock, `Reset Mission Support`, `Force Back-to-Back`, `Instant Locate`, dynamic weather shift); inactive when `DEV_MODE = false`. |
| [js/main.js](./js/main.js) | 787 | Composition root: binds all startup & single-delegated DOM listeners (incl. `#modal-dispatch-storm` intercept, `#idle-buddy-row`, `#preview-buddy-linkup`, `#sector-info-crew`, `#btn-debrief-share-report`), wires tutorial Welcome + 9 contextual briefing triggers, connects UI controls to `engine.js`/`ui.js`/`state.js`, and runs boot initialization. |
| [js/engine/debrief.js](./js/engine/debrief.js) | 739 | After-action resolution (`endMission`, `denyBackToBackCall`): freezes wall-clock timer, handles `weatherStandDown` (0 strikes, Easy/Medium/Hard stakes, no Back-to-Back), applies `severeWeatherStayBonus` & Night Ops & Back-to-Back stakes, SAR Agency Standing (`0–15`), Strike/Grace penalties, crew walkouts, `peakInfluence` sync, clears ephemeral Buddy fields, HQ Level 4 Back-to-Back eligibility, Victory trigger, and Playtest mission snapshot. |
| [js/renderers/searchMapCanvas.js](./js/renderers/searchMapCanvas.js) | 605 | 16-bit pixel-art Active Search terrain canvas, Night Ops darkness & level-scaled headlamp light pools (`Lv.0–4`), Patient Extraction emerald route & medical cross overlay, and Trailhead canvas. |
| [js/narrativePools.js](./js/narrativePools.js) | 575 | Static radio, weather, clue, pull-out (Standard + Mature), IC response, Trailhead Duty, arrival, sector-cleared, Agency Administrator debrief, Back-to-Back callout/refusal, and Severe Weather Admin prompt/debrief text pools (zero imports). |
| [js/engine/shared.js](./js/engine/shared.js) | 424 | Acyclic Layer-0 engine leaf helpers: re-exports pure Buddy Team getters, `dissolveBuddyTeam`, `syncBuddyPartnerState`, `pickBuddyRiskTarget`, wall-clock timer lifecycle (`markRealTimerResumed`, `markRealTimerPaused`, `finalizeRealMissionTimer`), `[HH:MM]` radio log stamping, radio alert queue, extraction ETA/retarget helpers, Assumed Quadrant recalculation, TH Duty unit eligibility, idle-crew guards, and clock stop/resume hook. |
| [js/playtestReport.js](./js/playtestReport.js) | 398 | Builds structured plain-text Playtest Reports (`v0.5.5`) with `Real-Life Time` (Total / Active / Paused-Planning), `Storm Bonus`, `Buddy Teams`, `Back-to-Back Callout`, full `weatherHistory`, tiered `Agencies Called`, `Lv.X` gear list, IC Commander Notes, and chronological `[HH:MM]` radio logs; handles 1-tap mobile Web Share API (`sharePlaytestReport`), clipboard copy, and `.txt` download. |
| [js/ui/dispatchView.js](./js/ui/dispatchView.js) | 357 | Dispatch Regional World Map pulsing `!` pins, Mission Report overlay (`EASY`/`MEDIUM`/`HARD` badges, `⛈️ STORM ACTIVE` indicator, Search Limit, Night Ops stakes), and `$50` cycle refresh button. |
| [css/styles.css](./css/styles.css) | 338 | Portrait phone frame (`max-width: 430px`), custom scrollbars, `.btn-primary`/`.btn-secondary`, `.quad-tile` states, Day (cyan) vs. Night Ops (yellow) pathing CSS, VHF radio bezel, world-map pin pulse, Standing scale. |
| [js/renderers/worldMapCanvas.js](./js/renderers/worldMapCanvas.js) | 272 | 16-bit stylized Regional World Map canvas for `#screen-dispatch` (alpine peaks, timber, river gorge, town HQ marker, shimmer/radar animation loop). |
| [js/ui.js](./js/ui.js) | 66 | Thin barrel re-exporting all 48 public UI functions from `js/ui/*` so `main.js`, `js/engine/*`, and `devTools.js` import paths stay stable. |
| [js/engine.js](./js/engine.js) | 61 | Thin barrel re-exporting all 43 public engine functions from `js/engine/*` so `main.js` and `devTools.js` import paths stay stable. |
| [js/ui/shared.js](./js/ui/shared.js) | 47 | Acyclic Layer-0 UI leaf helpers (`showScreen`, `showToast`). |

---

## 3. State & Persistence Ownership

| Concept | Owner Module | Readers | Mutators |
| :--- | :--- | :--- | :--- |
| **`state.commanderState`** (funds/debt, `influence`, `peakInfluence`, Standing `0–15`, Strikes `0–4`, HQ tier `0–4`, `equipment.gearLevels`, vehicles, roster, `standingOrders`) | `js/state.js` | All runtime modules | `state.js` (creation/load/peak sync), `ui/hubScreens.js` (hiring, dismissals, upgrades), `engine/*` (mission rewards, fines, walkouts, Influence spend/overrides), `devTools.js` (when `DEV_MODE = true`) |
| **`state.commanderState.settings`** (`missionPace: 1\|2`, `weatherAlerts: bool`, `defaultOperationMode: 'check_in'\|'auto_search'`, `matureContent: bool`) | `js/state.js` (`createDefaultSettings`, getters, `loadSavedGame` backfill) | `engine/*`, `ui/*` | `ui/modalsAndEndings.js` (`set*Setting` auto-saves immediately via `saveGame(false)`) |
| **`state.commanderState.tutorial`** (`enabled`, `welcomeShown`, `seen: {}`) | `js/state.js` (`createDefaultTutorialState`, helpers, silent `{ enabled: false, welcomeShown: true }` backfill on legacy v8 saves) | `ui/modalsAndEndings.js`, `main.js` | `state.js` (`markTutorialTipSeen`, `setTutorialEnabled`, `resetTutorialTips`), `ui/modalsAndEndings.js` (`completeWelcomeBrief`) |
| **`state.missionState`** (ephemeral active mission: tiles, patients, timers, intel, `weatherSchedule`/`weatherShiftIndex`/`weatherHistory`, `severeWeatherOfferShown`/`severeWeatherStayBonus`, `agencySupportUsed`/`activeSupportEffects`, `isChainedMission`, radio logs, telemetry incl. `buddyTeamsFormed` & wall-clock `realStartMs`/`realEndMs`/`realTotalMs`/`realPausedMs`/`realPauseStartedAtMs`/`realActiveMs`, `recentNarrativeMap`) | `js/state.js` (slot) / `js/engine/*` (lifecycle) | `engine/*`, `mapEngine.js`, `ui/*`, `renderers/searchMapCanvas.js`, `renderers/hqCanvas.js`, `playtestReport.js` | `engine/*` (sole normal mutator), `devTools.js` (debug triggers only) |
| **Ephemeral Per-Mission Crew Fields** (`buddyPartnerId`, `pendingBuddyTargetId`, `moveOnly`, `tempPenalties`, `rtbReason`, `loggedCarryExhaustion`) | `js/engine/simulation.js` (init) / `js/engine/debrief.js` (reset) | `mapEngine.js`, `engine/*`, `ui/searchHud.js` | `engine/orders.js`, `engine/simulation.js`, `engine/radioAlerts.js`, `engine/debrief.js` |
| **`state.pendingBackToBack` & UI View Selectors** (`selectedHqAgencyId`, `selectedSupportAgencyId`, `selectedReportId`, `pendingStormReportId`, `inspectedTileId`, `devForceBackToBack`) | `js/state.js` | `ui/*`, `engine/*`, `main.js`, `devTools.js` | `engine/debrief.js`, `engine/simulation.js`, `ui/modalsAndEndings.js`, `main.js`, `devTools.js` |
| **`state.dispatchReports`** (`initialWeather`, `currentWeather`, `forecastWeather`, `mapPos`, etc.) | `js/state.js` (`populateDispatchBoard`, `topUpDispatchBoard`, `generateIncidentReport`, `ensureNonStormAlternative`) | `ui/dispatchView.js`, `worldMapCanvas.js`, `engine/debrief.js`, `main.js` | `state.js`, `ui/dispatchView.js`, `ui/hubScreens.js`, `engine/debrief.js`, `devTools.js` |
| **`localStorage` Save Key** (`sar_command_save_v1`) | `js/config.js` (`CONFIG.STORAGE_KEY`, `CONFIG.SAVE_VERSION = 8`) & `js/state.js` (`saveGame`, `loadSavedGame`, `clearSavedGame`) | `ui/*`, `main.js` | `state.js` only |
| **`PLAYTEST_VERSION`** (`'v0.5.5'`) | `js/config.js` | `playtestReport.js` | Config constant only |

---

## 4. Core Systems, Progression Gates & Invariants

1. **Master Feature & Balance Flags (`js/config.js`):**
   - `DEV_MODE = true` — when `false`, `#btn-dev-pill`, `#btn-menu-dev`, `#modal-dev-tools`, and `Shift+D` are completely disabled.
   - `PLAYTEST_VERSION = 'v0.5.5'` — interpolated dynamically in all Playtest Reports.
   - `MATURE_CONTENT_CHANCE = 0.17` (~1 in 6 eligible events; always `0%` when `settings.matureContent === false`).
   - `CONFIG.TICK_INTERVAL_MS = 44` — `2x` runs at `44ms`/sim-min; `1x` (default) runs at `88ms`/sim-min via `getMissionTickIntervalMs()`.
   - `CONFIG.SAVE_VERSION = 8` — new optional fields (`peakInfluence`, `tutorial`, `settings.*`) backfill safely inside `loadSavedGame()`.
2. **HQ Level 0–4 Ladder, Ranks & Weighted Difficulty:**
   - **5 Tiers (`HQ_TIERS`):** Level 0 (`Canvas Command Tent`) → Level 1 (`Small Operations Shack`) → Level 2 (`Reinforced Operations Cabin`) → Level 3 (`County SAR Outpost`) → Level 4 (`Regional Incident Command Center`, `MAX`).
   - **Fixed HQ Hotspot Labels:** `HQ Upgrades`, `Crew Roster`, `Dispatch Board`, `County Services` stay fixed across all 5 levels; `#screen-upgrades` displays a focused Current → `↓` → Next Tier (`MAX` at Lv.4) view.
   - **Commander Ranks:** Strictly mapped to `station.level` (`0`: Volunteer Lead → `4`: Regional Director) via `getCommanderRank(getStationLevel())`.
   - **Mission Difficulty Weights (`HQ_DIFFICULTY_WEIGHTS`):** Governs post-tutorial dispatch generation from Level 0 (`90% Easy / 9% Medium / 1% Hard`) through Level 4 (`5% Easy / 35% Medium / 60% Hard`); Easy Mode Mission 1 at Level 0 serves `TUTORIAL_EVENT_TEMPLATES` (always non-storm).
3. **Progression Gates:**
   - **Paid Employees / Specialists:** Locked below HQ Level 2 (`CONFIG.PAID_EMPLOYEES_UNLOCK_HQ_LEVEL = 2`); Local Volunteers open at Levels `0–4`.
   - **Night Operations:** Unlocks at HQ Level 2+ (`CONFIG.NIGHT_UNLOCK_HQ_LEVEL = 2`).
   - **Regional Multi-Casualty Missions:** Strictly gated to HQ Level 3+ (`CONFIG.REGIONAL_UNLOCK_HQ_LEVEL = 3`) plus template `minInfluence`.
   - **Back-to-Back Priority Callouts:** Unlocks at HQ Level 4 (`BACK_TO_BACK_CALLOUT_CHANCE = 0.45`, hard cap of **1 chain per mission**, pass or fail, never triggered after a Severe Weather Stand-Down). Carries over exact crew stamina, in-field injuries, and RTB statuses; opens `#modal-back-to-back` (`Accept Call` / `Deny Call`).
4. **4-Level Field Gear (`0/4 → MAX`) & 3-Tier County Services:**
   - `vhf_radios`, `trauma_med_kits`, `headlamps`, and `climbing_rig` scale linearly across Levels `1–4` with 2× escalating costs (`commanderState.equipment.gearLevels`). Vehicles (`trail_atv`, `thermal_drone`, `command_truck`) remain single-tier Vehicle-Bay items.
   - `computeExtractionWindowMinutes()` returns a structured `{ baseMinutes, modifiers, totalMinutes }` breakdown rendered on `PATIENT LOCATED` and matched verbatim on `#search-hours-left` (`HH:MM`).
   - 3-tier County Services (`police`, `fire`, `ems`, `guard`) unlock monotonically via `commanderState.peakInfluence` and enforce a hard **1 agency support callout total per mission**.
5. **Phase 4.9.8a — Cleared-Sector Staging & Severe Weather System:**
   - **Cleared-Sector Movement (`moveOnly`):** Tapping an already-cleared quadrant while a Ready/Standby unit is selected opens Sector Info + `Move to {Tile}` preview (`searchMinutes: 0`). Confirming moves step-by-step with normal stamina drain and quadrant-entry transit risk checks, arriving `Ready` without searching or Arrival Check-In.
   - **Future-Proof Severe Weather (`isSevere` + `isSevereWeather()`):** Every entry in `WEATHER_TYPES` owns an explicit boolean `isSevere` (`true` on `storm` / Heavy Storm; `false` on `clear`/`rain`/`fog`/`wind`).
   - **Dispatch Pre-Mission Storm Advisory (`#modal-dispatch-storm`, `z-[56]`):** `generateIncidentReport()` rolls `initialWeather` (excluding Easy starter calls), and `ensureNonStormAlternative()` guarantees ≥1 non-storm alternative on multi-call boards. Accepting an active-storm call opens `#modal-dispatch-storm`: **Choose Another Call** returns to `#screen-dispatch` with zero penalty, while **Deploy Into Storm (+10%/+15%/+20%)** launches via `startMission(rep, { preApprovedSevereWeather: true })`, locking `severeWeatherOfferShown = true` and `severeWeatherStayBonus` immediately (`#search-storm-badge`).
   - **Ironclad Once-Per-Mission Mid-Mission Safety Check:** Mid-mission shifts into any `isSevere` weather fire `AGENCY ADMINISTRATOR // WEATHER SAFETY CHECK` (`Stand Down` with 0 strikes & Easy/Medium/Hard stakes vs. `Stay in Field (+10%/+15%/+20%)`) strictly once per mission (even if `Weather Alerts` is OFF, and respected by Dev Tools `Trigger Heavy Storm`). Subsequent severe shifts still apply weather modifiers & normal NOAA alerts without re-prompting or stacking bonuses.
6. **Phase 4.9.8b — 2-Person Buddy Teams (`BUDDY_TEAM_CONFIG`):**
   - Two Ready/Standby solo searchers at the same location (`TH` or same tile) can **Team Up** (`formBuddyTeam`) — or link up remotely via **Move & Team Up** (`orderMoveAndTeamUp`) — and **Split Team** (`splitBuddyTeam`) anytime when Ready/Standby.
   - **Condensed Single Team Pill:** Each paired team renders as **ONE card** in `#search-volunteer-bar` with stacked full names, cyan `TEAM` badge, averaged `(A + B) / 2` stats (`getBuddyTeamEffectiveStats`), and averaged stamina bar tinted by `minCurrentStamina` (`LOW STM` / `EXHAUSTED`).
   - **Paired Math & R1–R5 Risk Caps:** `+15%` travel speed (`0.85x` time), `+30%` search speed (`1.30x`), `-20%` per-searcher stamina drain (`0.80x`), TH Duty using `Math.round(avgEffectiveCap)` (1 attempt total), and hourly risk capped by R1–R5 (`5% / 10% / 14% / 18% / 20%`) with `Math.max(0.01, Math.min(baselineRisk * 0.75, tierCap))` ("never worse than solo").
   - **Single-Tick Lockstep & Safety:** All movement, risk, search, clues, TH Duty, and patient discovery are gated by `isBuddyLead()`. Discovering a patient enables instant 2-person extraction (`2-Person Buddy Team Ready`); letting an affected partner go RTB auto-dissolves the pair cleanly leaving the healthy partner `Ready` on that tile/TH, while Influence Override (`Stay in Field`) keeps the team intact.
7. **Phase 4.9.8c — Real-Life Wall-Clock Timer & Mobile Playtest Sharing:**
   - `missionState.telemetry` tracks `realStartMs`, `realEndMs`, `realTotalMs`, `realPausedMs`, `realPauseStartedAtMs`, and `realActiveMs` across every clock start/stop transition, freezing once in `endMission()` and computing non-mutating live values for mid-mission `#modal-radio` exports.
   - Playtest Reports print `Real-Life Time: Xm YYs (Active: ... | Paused/Planning: ...)`, `#screen-debrief` displays `Mission Real Time`, and the 3-button **`Share` / `Copy` / `.txt`** bar uses the native Web Share API (attaching a `.txt` `File` or text, silently ignoring `AbortError`, and falling back to `.txt` download + clipboard copy on desktop).
8. **Dynamic Weather Shifts, Inverted Field Radio Log & Tutorial:**
   - `buildWeatherSchedule()` rolls `0` (15%), `1` (50%), or `2` (35%) non-repeating shifts. `fullRadioLog` stays chronological (`[00:00]` → latest) for Playtest Reports, while `#radio-log-lines` and `#modal-radio` (`scrollTop = 0`) render newest-first.
   - Agency Administrator Tutorial (`#modal-tutorial`, `z-[54]`) runs Welcome Setup + 9 once-per-career briefings without dropping clicks.
9. **Sacred UI & Dialog Guardrails:**
   - **Modal Z-Index Stack:** Standard modals (`#modal-menu`, `#modal-mission-menu`, `#modal-game-settings`, `#modal-radio`, `#modal-agency-support`, `#modal-abort`, `#modal-dismiss`, `#modal-roster-refresh`, `#modal-help`) = `z-50` < `#modal-tutorial` = `z-[54]` < `#modal-radio-alert` = `z-[55]` < `#modal-dispatch-storm` = `z-[56]` < `#modal-back-to-back` / `#modal-dev-tools` = `z-[58]`.
   - **`#modal-radio-alert` Footer Contract:** Left Grey (`btn-secondary`, `resume: false`) ALWAYS closes & keeps mission clock paused; Right Orange (`btn-primary`, `resume: true`) ALWAYS closes & resumes clock (subject to idle-crew & dropped-patient safety).
   - **Mid-Mission Menu Isolation:** `#modal-menu` (HQ/Dispatch) NEVER contains `Abort Mission`; `#modal-mission-menu` (`#btn-search-menu`) pauses the clock and isolates the red `Abort Mission` pill at the bottom.
   - Zero `window.alert`/`window.confirm` calls and zero inline `on*=` attributes anywhere in HTML or JS.

---

## 5. Target Boundary for Phase 5.0 (2D Hexagon Grid Migration)

The simulation engine (`js/engine/*`) operates almost exclusively on opaque tile IDs, patient states, crew statuses, Buddy Team links, and minute ticks — keeping core gameplay logic geometry-agnostic. Ahead of Phase 5.0a, the verified square-grid seams across the codebase are:

| File | Current Square-Grid Seams to Abstract / Replace |
| :--- | :--- |
| [js/mapEngine.js](./js/mapEngine.js) | `generateTerrainMap()` (`ROW_LETTERS[r]` + `c+1`, 4-way `n/s/e/w` `trailDirs`/`riverDirs`, 4-neighbor ridge/cave loops); `findShortestPath()` & `findShortestExtractionPath()` (4-way `dr/dc` neighbors, bottom-row `thEntryIds` using `size % 2`); `computeAssumedQuadrant()` (Manhattan distance `Math.abs(t.row - targetTile.row) + Math.abs(t.col - targetTile.col)`); `getDirectionAndProximity()` (`dr`/`dc` delta). |
| [js/renderers/searchMapCanvas.js](./js/renderers/searchMapCanvas.js) | `renderSearchMapCanvas()`, `renderNightLightingOverlay()`, `renderExtractionOverlay()`, and `renderTrailheadCanvas()` project tiles via square `cell = W / size` (`tile.col * cell`, `(t.col + 0.5) * cell`). |
| [js/ui/searchHud.js](./js/ui/searchHud.js) | CSS Grid `repeat(gridSize, minmax(0, 1fr))` on `#search-grid`; `#trailhead-quad-wrapper` width `100 / gridSize`; 4-way `ARM_POINTS` (`n/s/e/w`) directional `"x"` trail SVG computed from `tile.row`/`tile.col`; `isFive`/`isSix` font sizing based on `gridSize`. |
| [index.html](./index.html) & [css/styles.css](./css/styles.css) | `#search-map-wrapper` (`aspect-square`), `#trailhead-quad-wrapper` (`aspect-square`, `width: 25%`), and `.quad-tile` square border/overlay rules. |
| [js/config.js](./js/config.js) & [js/state.js](./js/state.js) | `ROW_LETTERS`, `EVENT_TEMPLATES` / `TUTORIAL_EVENT_TEMPLATES` (`gridSize: 4 \| 5 \| 6`), and `report.gridSize`. |
| [js/ui/dispatchView.js](./js/ui/dispatchView.js), [js/ui/modalsAndEndings.js](./js/ui/modalsAndEndings.js), [js/playtestReport.js](./js/playtestReport.js) | Display labels formatting grid dimensions as `${gridSize}x${gridSize}` (`Quads`). |
| [js/engine/simulation.js](./js/engine/simulation.js), [js/engine/debrief.js](./js/engine/debrief.js), [js/devTools.js](./js/devTools.js) | Passes `report.gridSize` onto `missionState.gridSize` / `missionSnapshot.report.gridSize`, and `devTools.js` filters Regional templates via `t.gridSize === 6`. |
