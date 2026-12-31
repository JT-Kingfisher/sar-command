/* =======================================================
   MISSION ENGINE BARREL RE-EXPORT
   Keeps imports from ./engine.js stable across main.js & devTools.js.
   ======================================================= */
export {
  canStartThDuty,
  appendMissionRadioLog,
  clearRadioAlerts,
  enqueueRadioAlerts,
  showNextRadioAlert,
  getIdleSearchers,
  hasUnassignedUnclearedTiles,
  canResumeMissionClock,
  updateSearchStatus,
  stopExecutionLoop
} from './engine/shared.js';

export {
  formBuddyTeam,
  splitBuddyTeam,
  orderMoveAndTeamUp,
  handleCrewCardClick,
  confirmPendingAssignment,
  orderStandby,
  cancelStandby,
  orderReturnToTrailhead,
  handleTrailheadTap,
  cancelPendingAssignment,
  closeSectorInspector,
  unassignCrewFromSector,
  beginPatientExtraction,
  orderAssistExtraction,
  stabilizeAndPauseExtraction,
  orderCrewRest
} from './engine/orders.js';

export {
  triggerPatientLocated,
  generateClueStory,
  generatePullOutTransmission,
  generateWeatherAlert,
  generateSevereWeatherSafetyCheck,
  generateArrivalCheckIn,
  handleRadioAlertChoice
} from './engine/radioAlerts.js';

export {
  startMission,
  acceptBackToBackCall,
  createDefaultSupportEffects,
  deployAgencySupport,
  handleTileTap,
  resolveOneMinute,
  refreshExecutionPace,
  toggleExecuteMission
} from './engine/simulation.js';

export {
  endMission,
  denyBackToBackCall
} from './engine/debrief.js';
