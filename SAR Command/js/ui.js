/* =======================================================
   UI BARREL RE-EXPORT
   Keeps imports from ./ui.js stable across main.js, engine sub-modules & devTools.js.
   ======================================================= */
export {
  showScreen,
  showToast
} from './ui/shared.js';

export {
  refreshStartScreen,
  renderIntroDifficulty,
  renderHqHub,
  renderLoadoutStrip,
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
  renderAgencySupportModal
} from './ui/hubScreens.js';

export {
  refreshDispatchMissions,
  openDispatchReport,
  closeDispatchReport,
  renderDispatchReportOverlay,
  renderDispatchBoard
} from './ui/dispatchView.js';

export {
  renderSearchScreen,
  pulseIdleCrewCard,
  renderRadioModal,
  handleCopyPlaytestReport,
  handleSharePlaytestReport,
  handleDownloadPlaytestReport
} from './ui/searchHud.js';

export {
  renderDebriefScreen,
  renderBackToBackModal,
  renderVictoryScreen,
  renderGameOverScreen,
  updateRadioAlertQueuePill,
  hideRadioAlertModal,
  renderActiveRadioAlert,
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
  closeDispatchStormModal
} from './ui/modalsAndEndings.js';
