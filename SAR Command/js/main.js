import { DEV_MODE, generateTownName, isSevereWeather } from './config.js';
import {
  state,
  setToastNotifier,
  createNewCommanderState,
  populateDispatchBoard,
  saveGame,
  loadSavedGame,
  clearSavedGame,
  isTutorialEnabled,
  hasSeenTutorialTip
} from './state.js';
import {
  showScreen,
  showToast,
  refreshStartScreen,
  renderIntroDifficulty,
  renderHqHub,
  renderCrewRoster,
  hireCandidate,
  requestRosterRefresh,
  confirmRosterRefresh,
  requestDismissCrew,
  confirmDismissCrew,
  renderUpgradesScreen,
  purchaseEquipment,
  purchaseHqUpgrade,
  renderAgenciesScreen,
  renderAgencySupportModal,
  renderDispatchBoard,
  refreshDispatchMissions,
  openDispatchReport,
  closeDispatchReport,
  renderSearchScreen,
  renderRadioModal,
  renderBackToBackModal,
  renderGameOverScreen,
  renderVictoryScreen,
  renderGameSettingsModal,
  setMissionPaceSetting,
  setWeatherAlertsSetting,
  setDefaultOperationModeSetting,
  setMatureContentSetting,
  setTutorialTipsSetting,
  renderWelcomeSetupToggles,
  openWelcomeBriefModal,
  completeWelcomeBrief,
  openTutorialTipModal,
  dismissTutorialTipModal,
  openDispatchStormModal,
  closeDispatchStormModal,
  handleCopyPlaytestReport,
  handleSharePlaytestReport,
  handleDownloadPlaytestReport
} from './ui.js';
import {
  startMission,
  acceptBackToBackCall,
  toggleExecuteMission,
  refreshExecutionPace,
  confirmPendingAssignment,
  cancelPendingAssignment,
  closeSectorInspector,
  unassignCrewFromSector,
  handleTileTap,
  stopExecutionLoop,
  clearRadioAlerts,
  deployAgencySupport,
  handleRadioAlertChoice,
  orderCrewRest,
  orderReturnToTrailhead,
  orderStandby,
  cancelStandby,
  handleTrailheadTap,
  handleCrewCardClick,
  formBuddyTeam,
  splitBuddyTeam,
  orderMoveAndTeamUp,
  beginPatientExtraction,
  orderAssistExtraction,
  stabilizeAndPauseExtraction,
  endMission,
  denyBackToBackCall
} from './engine.js';

import { stopWorldMapAnimation } from './renderers/worldMapCanvas.js';
import { initDevTools } from './devTools.js';

/* =======================================================
   EVENT LISTENERS & MODULE ENTRY POINT
   ======================================================= */
let listenersInitialized = false;

function initEventListeners() {
  if (listenersInitialized) return;
  listenersInitialized = true;
  // Start Screen
  document.getElementById('btn-new-game').addEventListener('click', () => {
    state.pendingTownName = generateTownName();
    state.pendingDifficulty = 'easy';
    document.getElementById('intro-town-name').textContent = state.pendingTownName;
    document.getElementById('story-town-name').textContent = state.pendingTownName;
    document.getElementById('input-commander-name').value = '';
    document.getElementById('intro-name-error').classList.add('hidden');
    renderIntroDifficulty();
    showScreen('screen-intro');
  });

  document.getElementById('btn-load-game').addEventListener('click', () => {
    const saved = loadSavedGame();
    if (!saved) return;
    state.commanderState = saved;
    populateDispatchBoard();
    renderHqHub();
    showScreen('screen-hq');
  });

  document.getElementById('btn-how-to-play').addEventListener('click', () => {
    document.getElementById('modal-help').classList.remove('hidden');
  });

  document.getElementById('btn-close-help').addEventListener('click', () => {
    document.getElementById('modal-help').classList.add('hidden');
  });

  // Intro Screen
  document.getElementById('btn-intro-back').addEventListener('click', () => {
    refreshStartScreen();
    showScreen('screen-start');
  });

  document.getElementById('btn-reroll-town').addEventListener('click', () => {
    state.pendingTownName = generateTownName();
    document.getElementById('intro-town-name').textContent = state.pendingTownName;
    document.getElementById('story-town-name').textContent = state.pendingTownName;
  });

  document.getElementById('btn-diff-easy').addEventListener('click', () => {
    state.pendingDifficulty = 'easy';
    renderIntroDifficulty();
  });

  document.getElementById('btn-diff-hard').addEventListener('click', () => {
    state.pendingDifficulty = 'hard';
    renderIntroDifficulty();
  });

  document.getElementById('btn-take-command').addEventListener('click', () => {
    const nameInput = document.getElementById('input-commander-name');
    const nameVal = nameInput.value.trim();
    const errEl = document.getElementById('intro-name-error');

    if (!nameVal) {
      errEl.classList.remove('hidden');
      nameInput.focus();
      return;
    }
    errEl.classList.add('hidden');

    state.pendingBackToBack = null;
    state.devForceBackToBack = false;
    state.commanderState = createNewCommanderState(nameVal, state.pendingTownName, state.pendingDifficulty);
    saveGame(false);
    populateDispatchBoard();
    renderHqHub();
    showScreen('screen-hq');
    if (!state.commanderState.tutorial?.welcomeShown) {
      openWelcomeBriefModal();
    }
  });

  // Agency Administrator Command Briefing Modal Controls (Welcome Brief & Contextual Tips)
  document.getElementById('btn-welcome-pace-1x').addEventListener('click', () => {
    setMissionPaceSetting(1);
    renderWelcomeSetupToggles();
  });
  document.getElementById('btn-welcome-pace-2x').addEventListener('click', () => {
    setMissionPaceSetting(2);
    renderWelcomeSetupToggles();
  });
  document.getElementById('btn-welcome-weather-on').addEventListener('click', () => {
    setWeatherAlertsSetting(true);
    renderWelcomeSetupToggles();
  });
  document.getElementById('btn-welcome-weather-off').addEventListener('click', () => {
    setWeatherAlertsSetting(false);
    renderWelcomeSetupToggles();
  });
  document.getElementById('btn-tutorial-skip').addEventListener('click', () => {
    completeWelcomeBrief(false);
  });
  document.getElementById('btn-tutorial-start').addEventListener('click', () => {
    completeWelcomeBrief(true);
  });
  document.getElementById('btn-tutorial-got-it').addEventListener('click', () => {
    dismissTutorialTipModal(false);
  });
  document.getElementById('btn-tutorial-disable-all').addEventListener('click', () => {
    dismissTutorialTipModal(true);
  });

  // Operations HQ Hub Screen
  document.getElementById('btn-hq-menu').addEventListener('click', () => {
    document.getElementById('modal-menu').classList.remove('hidden');
  });
  document.getElementById('btn-hq-computer').addEventListener('click', () => {
    state.selectedReportId = null;
    renderDispatchBoard();
    showScreen('screen-dispatch');
    openTutorialTipModal('dispatch');
  });
  document.getElementById('btn-hq-radio').addEventListener('click', () => {
    state.rosterTab = 'volunteers';
    renderCrewRoster();
    showScreen('screen-roster');
    openTutorialTipModal('crew_roster');
  });
  document.getElementById('btn-hq-workbench').addEventListener('click', () => {
    renderUpgradesScreen();
    showScreen('screen-upgrades');
    openTutorialTipModal('hq_upgrades');
  });
  document.getElementById('btn-hq-corkboard').addEventListener('click', () => {
    state.selectedHqAgencyId = null;
    renderAgenciesScreen();
    showScreen('screen-agencies');
    openTutorialTipModal('county_services');
  });

  // HQ County Services Screen (2-step Agency Pills -> Focused 3-Tier Detail)
  document.getElementById('agencies-list').addEventListener('click', (e) => {
    const backBtn = e.target.closest('button[data-hq-agency-back]');
    if (backBtn) {
      state.selectedHqAgencyId = null;
      renderAgenciesScreen();
      return;
    }
    const agencyBtn = e.target.closest('button[data-hq-agency]');
    if (agencyBtn) {
      state.selectedHqAgencyId = agencyBtn.dataset.hqAgency;
      renderAgenciesScreen();
    }
  });

  // Crew Roster Screen
  document.getElementById('btn-roster-back-hq').addEventListener('click', () => {
    renderHqHub();
    showScreen('screen-hq');
  });
  document.getElementById('btn-roster-tab-volunteers').addEventListener('click', () => {
    state.rosterTab = 'volunteers';
    renderCrewRoster();
  });
  document.getElementById('btn-roster-tab-employees').addEventListener('click', () => {
    state.rosterTab = 'employees';
    renderCrewRoster();
  });
  document.getElementById('btn-refresh-candidates').addEventListener('click', requestRosterRefresh);
  document.getElementById('btn-roster-refresh-deny').addEventListener('click', () => {
    document.getElementById('modal-roster-refresh').classList.add('hidden');
  });
  document.getElementById('btn-roster-refresh-confirm').addEventListener('click', confirmRosterRefresh);
  document.getElementById('roster-candidates-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-hire-id]');
    if (!btn) return;
    hireCandidate(btn.dataset.hireId, btn.dataset.hireType || 'employee');
  });
  document.getElementById('roster-personnel-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-dismiss-id]');
    if (!btn) return;
    requestDismissCrew(btn.dataset.dismissId);
  });
  document.getElementById('btn-dismiss-cancel').addEventListener('click', () => {
    state.pendingDismissId = null;
    document.getElementById('modal-dismiss').classList.add('hidden');
  });
  document.getElementById('btn-dismiss-confirm').addEventListener('click', confirmDismissCrew);

  // Shack Upgrades & Equipment Screen
  document.getElementById('btn-upgrades-back-hq').addEventListener('click', () => {
    renderHqHub();
    showScreen('screen-hq');
  });
  document.getElementById('upgrades-hq-tiers-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-upgrade-level]');
    if (!btn) return;
    const targetLevel = Number(btn.dataset.upgradeLevel);
    if (targetLevel) purchaseHqUpgrade(targetLevel);
  });
  document.getElementById('upgrades-equipment-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-buy-equip]');
    if (!btn) return;
    purchaseEquipment(btn.dataset.buyEquip);
  });

  // County Services Screen
  document.getElementById('btn-agencies-back').addEventListener('click', () => {
    renderHqHub();
    showScreen('screen-hq');
  });

  // Dispatch Regional World Map Screen (Back to HQ + once-per-cycle $50 refresh + Pin Inspect / Accept)
  document.getElementById('btn-dispatch-back-hq').addEventListener('click', () => {
    closeDispatchStormModal();
    closeDispatchReport();
    renderHqHub();
    showScreen('screen-hq');
  });
  document.getElementById('btn-dispatch-refresh').addEventListener('click', refreshDispatchMissions);
  document.getElementById('world-map-pins').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-report-id]');
    if (!btn) return;
    openDispatchReport(btn.dataset.reportId);
  });
  document.getElementById('btn-dispatch-overlay-back').addEventListener('click', closeDispatchReport);
  document.getElementById('btn-dispatch-overlay-accept').addEventListener('click', () => {
    const rep = state.dispatchReports.find((r) => r.id === state.selectedReportId);
    if (!rep) return;
    if (isSevereWeather(rep.initialWeather || rep.currentWeather)) {
      openDispatchStormModal(rep);
      return;
    }
    closeDispatchReport();
    stopWorldMapAnimation();
    startMission(rep);
    openTutorialTipModal('mission_start');
  });
  document.getElementById('btn-dispatch-storm-decline').addEventListener('click', () => {
    closeDispatchStormModal();
    closeDispatchReport();
    showToast('Held off on Heavy Storm call — zero penalty. Select another call.');
  });
  document.getElementById('btn-dispatch-storm-deploy').addEventListener('click', () => {
    const repId = state.pendingStormReportId || state.selectedReportId;
    const rep = state.dispatchReports.find((r) => r.id === repId);
    closeDispatchStormModal();
    if (!rep) return;
    closeDispatchReport();
    stopWorldMapAnimation();
    startMission(rep, { preApprovedSevereWeather: true });
    openTutorialTipModal('mission_start');
  });

  // Dispatch Menu Modal
  document.getElementById('btn-disp-menu').addEventListener('click', () => {
    document.getElementById('modal-menu').classList.remove('hidden');
  });
  document.getElementById('btn-close-menu').addEventListener('click', () => {
    document.getElementById('modal-menu').classList.add('hidden');
  });
  document.getElementById('btn-menu-save').addEventListener('click', () => {
    saveGame(true);
    document.getElementById('modal-menu').classList.add('hidden');
  });
  document.getElementById('btn-menu-settings').addEventListener('click', () => {
    document.getElementById('modal-menu').classList.add('hidden');
    renderGameSettingsModal();
    document.getElementById('modal-game-settings').classList.remove('hidden');
  });
  document.getElementById('btn-close-game-settings').addEventListener('click', () => {
    document.getElementById('modal-game-settings').classList.add('hidden');
  });
  document.getElementById('btn-save-game-settings').addEventListener('click', () => {
    saveGame(false);
    document.getElementById('modal-game-settings').classList.add('hidden');
    showToast('Game settings saved.', 'emerald');
  });
  document.getElementById('btn-setting-pace-1x').addEventListener('click', () => {
    setMissionPaceSetting(1);
    refreshExecutionPace();
  });
  document.getElementById('btn-setting-pace-2x').addEventListener('click', () => {
    setMissionPaceSetting(2);
    refreshExecutionPace();
  });
  document.getElementById('btn-setting-weather-on').addEventListener('click', () => {
    setWeatherAlertsSetting(true);
  });
  document.getElementById('btn-setting-weather-off').addEventListener('click', () => {
    setWeatherAlertsSetting(false);
  });
  document.getElementById('btn-setting-opmode-checkin').addEventListener('click', () => {
    setDefaultOperationModeSetting('check_in');
  });
  document.getElementById('btn-setting-opmode-autosearch').addEventListener('click', () => {
    setDefaultOperationModeSetting('auto_search');
  });
  document.getElementById('btn-setting-mature-off').addEventListener('click', () => {
    setMatureContentSetting(false);
  });
  document.getElementById('btn-setting-mature-on').addEventListener('click', () => {
    setMatureContentSetting(true);
  });
  document.getElementById('btn-setting-tutorial-on').addEventListener('click', () => {
    setTutorialTipsSetting(true);
  });
  document.getElementById('btn-setting-tutorial-off').addEventListener('click', () => {
    setTutorialTipsSetting(false);
  });
  document.getElementById('btn-menu-help').addEventListener('click', () => {
    document.getElementById('modal-menu').classList.add('hidden');
    document.getElementById('modal-help').classList.remove('hidden');
  });
  document.getElementById('btn-menu-title').addEventListener('click', () => {
    stopExecutionLoop();
    clearRadioAlerts();
    saveGame(false);
    document.getElementById('modal-menu').classList.add('hidden');
    refreshStartScreen();
    showScreen('screen-start');
  });

  // Active Search Screen
  document.getElementById('search-grid').addEventListener('click', (e) => {
    const tileEl = e.target.closest('.quad-tile[data-tile-id]');
    if (!tileEl) return;
    handleTileTap(tileEl.dataset.tileId);
    if (isTutorialEnabled(state.commanderState) && !hasSeenTutorialTip(state.commanderState, 'map_quadrant')) {
      if (state.executionTimer !== null) {
        stopExecutionLoop();
        renderSearchScreen();
      }
      openTutorialTipModal('map_quadrant');
    }
  });
  document.getElementById('btn-execute-turn').addEventListener('click', () => toggleExecuteMission());
  document.getElementById('btn-execute-run-anyway').addEventListener('click', () => toggleExecuteMission({ forceRun: true }));
  document.getElementById('btn-preview-confirm').addEventListener('click', (e) => {
    e.stopPropagation();
    confirmPendingAssignment();
  });
  document.getElementById('btn-preview-cancel').addEventListener('click', (e) => {
    e.stopPropagation();
    cancelPendingAssignment();
  });
  document.getElementById('btn-close-sector-info').addEventListener('click', (e) => {
    e.stopPropagation();
    closeSectorInspector();
  });
  document.getElementById('sector-info-crew').addEventListener('click', (e) => {
    const buddyBtn = e.target.closest('button[data-action]');
    if (buddyBtn) {
      e.stopPropagation();
      const act = buddyBtn.dataset.action;
      if (act === 'team-up') formBuddyTeam(buddyBtn.dataset.volId, buddyBtn.dataset.partnerId);
      else if (act === 'move-team-up') orderMoveAndTeamUp(buddyBtn.dataset.volId, buddyBtn.dataset.partnerId);
      return;
    }
    const btn = e.target.closest('button[data-unassign-vol]');
    if (!btn) return;
    e.stopPropagation();
    unassignCrewFromSector(btn.dataset.unassignVol);
  });
  document.getElementById('preview-buddy-linkup').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action="move-team-up"]');
    if (!btn) return;
    e.stopPropagation();
    orderMoveAndTeamUp(btn.dataset.volId, btn.dataset.partnerId);
  });
  document.getElementById('idle-buddy-row').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    e.stopPropagation();
    const act = btn.dataset.action;
    if (act === 'split-team') splitBuddyTeam(btn.dataset.volId);
    else if (act === 'team-up') formBuddyTeam(btn.dataset.volId, btn.dataset.partnerId);
  });
  document.getElementById('sector-info-patient').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-extract-action]');
    if (!btn) return;
    e.stopPropagation();
    const action = btn.dataset.extractAction;
    const patId = btn.dataset.patientId;
    const volId = btn.dataset.volId;
    if (action === 'begin') beginPatientExtraction(patId, volId, true);
    else if (action === 'assist') orderAssistExtraction(volId, patId);
    else if (action === 'hold_team') stabilizeAndPauseExtraction(patId);
  });
  document.getElementById('trailhead-quad-wrapper').addEventListener('click', (e) => {
    e.stopPropagation();
    handleTrailheadTap();
  });

  // Single delegated crew bar listener (never re-attached on renderSearchScreen)
  document.getElementById('search-volunteer-bar').addEventListener('click', (e) => {
    const card = e.target.closest('button[data-vol-id]');
    if (!card) return;
    e.stopPropagation();
    handleCrewCardClick(card.dataset.volId);
    if (isTutorialEnabled(state.commanderState) && !hasSeenTutorialTip(state.commanderState, 'searcher_card')) {
      if (state.executionTimer !== null) {
        stopExecutionLoop();
        renderSearchScreen();
      }
      openTutorialTipModal('searcher_card');
    }
  });

  // Ready Crew Action Bar buttons (Quick/Full Rest + Return to TH / TH Standby + Assist Extract)
  document.getElementById('btn-idle-rest-quick').addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.selectedVolunteerId || state.executionTimer !== null) return;
    orderCrewRest(state.selectedVolunteerId, 'quick', null);
  });
  document.getElementById('btn-idle-rest-full').addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.selectedVolunteerId || state.executionTimer !== null) return;
    orderCrewRest(state.selectedVolunteerId, 'full', null);
  });
  document.getElementById('btn-idle-return-th').addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.selectedVolunteerId || state.executionTimer !== null) return;
    orderReturnToTrailhead(state.selectedVolunteerId);
  });
  document.getElementById('btn-idle-standby').addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.selectedVolunteerId || state.executionTimer !== null || !state.commanderState) return;
    const vol = state.commanderState.roster.find((v) => v.id === state.selectedVolunteerId);
    if (!vol) return;
    if (vol.status === 'standby') {
      cancelStandby(vol.id);
    } else if (vol.status === 'ready') {
      orderStandby(vol.id);
    }
  });
  document.getElementById('btn-idle-assist-extract').addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.selectedVolunteerId || state.executionTimer !== null) return;
    const btn = e.currentTarget;
    const patId = btn.dataset.patientId;
    if (!patId) return;
    if (btn.dataset.extractAction === 'begin') {
      beginPatientExtraction(patId, state.selectedVolunteerId, true);
    } else {
      orderAssistExtraction(state.selectedVolunteerId, patId);
    }
  });

  // Standing Orders Toggle (Check-In on Arrival vs. Auto-Search)
  document.getElementById('btn-standing-checkin').addEventListener('click', () => {
    if (!state.commanderState) return;
    state.commanderState.standingOrders = 'checkin';
    saveGame(false);
    renderSearchScreen();
    showToast('Standing Orders: Check-In on Arrival.');
  });
  document.getElementById('btn-standing-autosearch').addEventListener('click', () => {
    if (!state.commanderState) return;
    state.commanderState.standingOrders = 'autosearch';
    saveGame(false);
    renderSearchScreen();
    showToast('Standing Orders: Auto-Search (low STM still checks in).');
  });

  document.getElementById('btn-search-support').addEventListener('click', () => {
    if (!state.missionState) return;
    stopExecutionLoop();
    state.selectedSupportAgencyId = null;
    renderSearchScreen();
    const openSupport = () => {
      renderAgencySupportModal();
      document.getElementById('modal-agency-support').classList.remove('hidden');
    };
    if (isTutorialEnabled(state.commanderState) && !hasSeenTutorialTip(state.commanderState, 'county_support')) {
      if (openTutorialTipModal('county_support', openSupport)) return;
    }
    openSupport();
  });
  document.getElementById('btn-close-agency-support').addEventListener('click', () => {
    state.selectedSupportAgencyId = null;
    document.getElementById('modal-agency-support').classList.add('hidden');
  });
  document.getElementById('agency-support-list').addEventListener('click', (e) => {
    const backBtn = e.target.closest('button[data-support-agency-back]');
    if (backBtn) {
      state.selectedSupportAgencyId = null;
      renderAgencySupportModal();
      return;
    }
    const agencyBtn = e.target.closest('button[data-support-agency]');
    if (agencyBtn) {
      state.selectedSupportAgencyId = agencyBtn.dataset.supportAgency;
      renderAgencySupportModal();
      return;
    }
    const deployBtn = e.target.closest('button[data-deploy-agency][data-deploy-tier]');
    if (!deployBtn || deployBtn.disabled) return;
    deployAgencySupport(deployBtn.dataset.deployAgency, deployBtn.dataset.deployTier);
  });

  document.getElementById('btn-open-radio-modal').addEventListener('click', () => {
    if (!state.missionState) return;
    const openRadio = () => {
      renderRadioModal();
      document.getElementById('modal-radio').classList.remove('hidden');
    };
    if (isTutorialEnabled(state.commanderState) && !hasSeenTutorialTip(state.commanderState, 'field_radio')) {
      if (state.executionTimer !== null) {
        stopExecutionLoop();
        renderSearchScreen();
      }
      if (openTutorialTipModal('field_radio', openRadio)) return;
    }
    openRadio();
  });
  document.getElementById('btn-close-radio-modal').addEventListener('click', () => {
    document.getElementById('modal-radio').classList.add('hidden');
  });
  document.getElementById('btn-radio-copy-report').addEventListener('click', (e) => {
    handleCopyPlaytestReport(e.currentTarget, 'live');
  });

  // Incoming VHF Radio Alert Modal (delegated choice handler)
  document.getElementById('radio-alert-actions').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-radio-choice]');
    if (!btn || btn.disabled) return;
    handleRadioAlertChoice(btn.dataset.radioChoice);
  });

  document.getElementById('btn-search-menu').addEventListener('click', () => {
    stopExecutionLoop();
    renderSearchScreen();
    document.getElementById('modal-mission-menu').classList.remove('hidden');
  });
  document.getElementById('btn-close-mission-menu').addEventListener('click', () => {
    document.getElementById('modal-mission-menu').classList.add('hidden');
  });
  document.getElementById('btn-mission-menu-resume').addEventListener('click', () => {
    document.getElementById('modal-mission-menu').classList.add('hidden');
  });
  document.getElementById('btn-mission-menu-settings').addEventListener('click', () => {
    document.getElementById('modal-mission-menu').classList.add('hidden');
    renderGameSettingsModal();
    document.getElementById('modal-game-settings').classList.remove('hidden');
  });
  document.getElementById('btn-mission-menu-help').addEventListener('click', () => {
    document.getElementById('modal-mission-menu').classList.add('hidden');
    document.getElementById('modal-help').classList.remove('hidden');
  });
  document.getElementById('btn-mission-menu-abort').addEventListener('click', () => {
    document.getElementById('modal-mission-menu').classList.add('hidden');
    document.getElementById('modal-abort').classList.remove('hidden');
  });
  document.getElementById('btn-abort-cancel').addEventListener('click', () => {
    document.getElementById('modal-abort').classList.add('hidden');
  });
  document.getElementById('btn-abort-confirm').addEventListener('click', () => {
    document.getElementById('modal-abort').classList.add('hidden');
    const rescuedCount = (state.missionState?.patients || []).filter((p) => p.status === 'rescued').length;
    if (rescuedCount > 0) {
      endMission('partial', 'aborted_partial');
    } else {
      endMission('fail', 'aborted');
    }
  });

  // Debrief Screen
  document.getElementById('btn-debrief-share-report').addEventListener('click', (e) => {
    handleSharePlaytestReport(e.currentTarget, 'auto');
  });
  document.getElementById('btn-debrief-copy-report').addEventListener('click', (e) => {
    handleCopyPlaytestReport(e.currentTarget, 'auto');
  });
  document.getElementById('btn-debrief-download-report').addEventListener('click', () => {
    handleDownloadPlaytestReport('auto');
  });

  // HQ Level 4 Back-to-Back Priority Callout Controls (strictly wired in main.js)
  document.getElementById('debrief-back-to-back-box').addEventListener('click', (e) => {
    const viewBtn = e.target.closest('#btn-debrief-view-call');
    if (!viewBtn) return;
    if (state.pendingBackToBack?.status !== 'pending') return;
    renderBackToBackModal();
    document.getElementById('modal-back-to-back').classList.remove('hidden');
  });
  document.getElementById('btn-close-back-to-back').addEventListener('click', () => {
    document.getElementById('modal-back-to-back').classList.add('hidden');
  });
  document.getElementById('btn-back-to-back-accept').addEventListener('click', () => {
    if (acceptBackToBackCall()) {
      openTutorialTipModal('mission_start');
    }
  });
  document.getElementById('btn-back-to-back-deny').addEventListener('click', () => {
    denyBackToBackCall();
  });

  document.getElementById('btn-return-dispatch').addEventListener('click', () => {
    if (state.pendingBackToBack?.status === 'pending') {
      renderBackToBackModal();
      document.getElementById('modal-back-to-back').classList.remove('hidden');
      return;
    }
    state.pendingBackToBack = null;
    if (state.lastDebrief?.terminated) {
      renderGameOverScreen();
      showScreen('screen-gameover');
      return;
    }
    if (state.lastDebrief?.victoryJustAchieved) {
      renderVictoryScreen();
      showScreen('screen-victory');
      return;
    }
    renderHqHub();
    showScreen('screen-hq');
  });

  // Campaign Victory Screen (Continue Endless Mode / Try Hard Mode / Start New Campaign)
  document.getElementById('btn-victory-endless').addEventListener('click', () => {
    renderHqHub();
    showScreen('screen-hq');
    showToast('Endless Mode active — command continues indefinitely!', 'emerald');
  });

  document.getElementById('btn-victory-hard').addEventListener('click', () => {
    state.pendingTownName = generateTownName();
    state.pendingDifficulty = 'hard';
    document.getElementById('intro-town-name').textContent = state.pendingTownName;
    document.getElementById('story-town-name').textContent = state.pendingTownName;
    document.getElementById('input-commander-name').value = '';
    document.getElementById('intro-name-error').classList.add('hidden');
    renderIntroDifficulty();
    showScreen('screen-intro');
  });

  document.getElementById('btn-victory-new').addEventListener('click', () => {
    state.pendingTownName = generateTownName();
    state.pendingDifficulty = 'easy';
    document.getElementById('intro-town-name').textContent = state.pendingTownName;
    document.getElementById('story-town-name').textContent = state.pendingTownName;
    document.getElementById('input-commander-name').value = '';
    document.getElementById('intro-name-error').classList.add('hidden');
    renderIntroDifficulty();
    showScreen('screen-intro');
  });

  // Game Over Screen (Command Termination Notice)
  document.getElementById('btn-gameover-new').addEventListener('click', () => {
    clearSavedGame();
    state.commanderState = null;
    state.missionState = null;
    state.lastDebrief = null;
    state.pendingBackToBack = null;
    state.pendingTownName = generateTownName();
    state.pendingDifficulty = 'easy';
    document.getElementById('intro-town-name').textContent = state.pendingTownName;
    document.getElementById('story-town-name').textContent = state.pendingTownName;
    document.getElementById('input-commander-name').value = '';
    document.getElementById('intro-name-error').classList.add('hidden');
    renderIntroDifficulty();
    showScreen('screen-intro');
  });

  document.getElementById('btn-gameover-title').addEventListener('click', () => {
    clearSavedGame();
    state.commanderState = null;
    state.missionState = null;
    state.lastDebrief = null;
    state.pendingBackToBack = null;
    refreshStartScreen();
    showScreen('screen-start');
  });
}

/* =======================================================
   BOOT SEQUENCE
   ======================================================= */
function boot() {
  setToastNotifier(showToast);
  initEventListeners();
  if (DEV_MODE) initDevTools();
  refreshStartScreen();

  // Fast ~0.65s tactical boot sequence
  setTimeout(() => {
    document.getElementById('boot-status-tag').textContent = 'SYSTEM READY';
    document.getElementById('boot-subtext').textContent = 'Dispatch network online.';
    document.getElementById('start-actions').classList.remove('opacity-0');
  }, 650);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
