import {
  DEFAULT_CAR_CONFIG,
  DEFAULT_PARKING_TOLERANCE,
  STEER_STEP_DEG,
  carMetrics,
  sanitizeCarConfig,
  sanitizeParkingTolerance,
  worldToLocal,
} from './physics.mjs';
import {
  PUZZLES_PER_DIFFICULTY,
  difficultyForLevel,
  generateLevel,
  randomSeed,
} from './generator.mjs';
import { STATIC_LEVEL_COUNT, getStaticLevel } from './static-levels.mjs';
import {
  OutsideTapRecognizer,
  computeGrabDragMeters,
  computeSteerDragDelta,
  computeViewport,
  isPointInCarContour,
  renderGame,
  screenToWorld,
} from './renderer.mjs';
import { GameState } from './game-state.mjs';
import { SoundEffects } from './audio.mjs';
import {
  DEFAULT_UI_PREFS,
  clearAllSavedData,
  clearPerformanceMap,
  loadCarConfig,
  loadParkingTolerance,
  loadPerformanceMap,
  loadSessionState,
  loadStoredLevel,
  loadStoredLevels,
  loadUiPrefs,
  markStoredLevelCompleted,
  markStoredLevelRevealed,
  recordLevelPerformance,
  saveCarConfig,
  saveParkingTolerance,
  saveSessionState,
  saveStoredLevel,
  saveUiPrefs,
} from './storage.mjs';
import { MoveRecorder } from './recording.mjs';

const $ = (id) => document.getElementById(id);

const canvas = $('game-canvas');
const statusLevel = $('status-level');
const statusDirection = $('status-direction');
const statusSteer = $('status-steer');
const statusSteerText = $('status-steer-text');
const steerWheelSvg = $('steer-wheel-svg');
const statusTokens = $('status-tokens');
const statusTokensText = $('status-tokens-text');
const splashScreen = $('splash-screen');
const statusTime = $('status-time');
const statusCompleted = $('status-completed');
const statusRevealed = $('status-revealed');
const successBanner = $('success-banner');
const levelupSub = $('levelup-sub');
const stageToast = $('stage-toast');

const solveControls = $('solve-controls');
const solvePauseBtn = $('solve-pause-btn');
const solveSpeedBtn = $('solve-speed-btn');

const menuBtn = $('menu-btn');
const navMenu = $('nav-menu');
const solveBtn = $('solve-btn');
const restartBtn = $('restart-btn');
const nextLevelBtn = $('next-level-btn');

const controlsBar = $('controls-bar');
const btnLeft = $('btn-left');
const btnGo = $('btn-go');
const btnRight = $('btn-right');
const btnDir = $('btn-dir');

const settingsDialog = $('settings-dialog');
const carSettingsForm = $('car-settings-form');
const carLockNote = $('car-lock-note');
const wheelbasePreview = $('wheelbase-preview');
const resetCarBtn = $('reset-car-btn');
const cancelSettingsBtn = $('cancel-settings-btn');
const parkingToleranceInput = $('cfg-parkingTolerance');
const themeSelect = $('cfg-theme');
const showTrailToggle = $('cfg-show-trail');
const soundToggle = $('cfg-sound');
const hideControlsToggle = $('cfg-hide-controls');
const recordToggle = $('record-toggle');
const recordStatus = $('record-status');
const retryRecordBtn = $('retry-record-btn');
const clearSavedDataBtn = $('clear-saved-data-btn');

const clearDataDialog = $('clear-data-dialog');
const confirmClearDataBtn = $('confirm-clear-data-btn');
const cancelClearDataBtn = $('cancel-clear-data-btn');

const recordPasswordDialog = $('record-password-dialog');
const recordPasswordForm = $('record-password-form');
const recordPasswordInput = $('record-password');
const showRecordPassword = $('show-record-password');
const recordPasswordError = $('record-password-error');

const levelSelectDialog = $('level-select-dialog');
const levelSelectList = $('level-select-list');
const cancelLevelSelectBtn = $('cancel-level-select-btn');

const performanceDialog = $('performance-dialog');
const performanceSummary = $('performance-summary');
const performanceTbody = $('performance-tbody');
const clearPerfBtn = $('clear-perf-btn');

const aboutDialog = $('about-dialog');

const CAR_FIELDS = ['length', 'width', 'frontOverhang', 'rearOverhang', 'wheelDiameter', 'wheelWidth'];
const SUCCESS_FLASH_MS = 3000;

let carConfig = loadCarConfig();
let parkingTolerance = loadParkingTolerance();
let uiPrefs = loadUiPrefs();
let session = loadSessionState();
let toastTimer = null;
let successBannerTimer = null;
let solveTimer = null;
let solving = false;
let solvePaused = false;
let solveSpeed = 1;
let solveTickFn = null;
let showCompletedInStatus = false;
let pendingCarChangeOnClose = false;
let activeGesture = null;
let dragDrawRaf = null;

const sound = new SoundEffects(uiPrefs.soundEnabled);

function applyControlsBarVisibility() {
  if (controlsBar) {
    controlsBar.hidden = Boolean(uiPrefs.hideControls);
  }
}
applyControlsBarVisibility();

const recorder = new MoveRecorder({
  storage: localStorage,
  onStatus: (message, showRetry = false) => {
    recordStatus.textContent = message;
    retryRecordBtn.hidden = !(showRetry || recorder.pending.length > 0);
  },
});

function carConfigsEqual(a, b) {
  return CAR_FIELDS.every((k) => Math.abs(Number(a[k]) - Number(b[k])) < 1e-6);
}

function isDefaultCarConfig(cfg = carConfig) {
  return carConfigsEqual(cfg, DEFAULT_CAR_CONFIG);
}

function createLevelForNumber(levelNumber, { forceDynamic = false, seed = randomSeed() } = {}) {
  if (!forceDynamic && isDefaultCarConfig(carConfig) && levelNumber >= 1 && levelNumber <= STATIC_LEVEL_COUNT) {
    const stat = getStaticLevel(levelNumber);
    if (stat) return saveStoredLevel(stat);
  }
  const difficulty = difficultyForLevel(levelNumber);
  const generated = generateLevel({
    levelNumber,
    difficulty,
    seed,
    carConfig,
  });
  return saveStoredLevel(generated);
}

function ensureLevelExists(levelNumber) {
  const stored = loadStoredLevel(levelNumber);
  if (stored) {
    // Ensure legacy non-16:9 levels stored before the 16:9 static-levels upgrade don't clash on Lvl 1..50
    const aspect = stored.world ? stored.world.width / stored.world.height : 0;
    const isCanonical = Math.abs(aspect - 16 / 9) < 0.02 && Number.isFinite(stored.difficulty);
    if (isCanonical) return stored;
  }
  return createLevelForNumber(levelNumber);
}

function clearSuccessBanner() {
  if (successBannerTimer) {
    clearTimeout(successBannerTimer);
    successBannerTimer = null;
  }
  successBanner.hidden = true;
  levelupSub.hidden = true;
}

function cancelSolve() {
  if (solveTimer) {
    clearTimeout(solveTimer);
    solveTimer = null;
  }
  solveTickFn = null;
  solvePaused = false;
  if (solving) {
    solving = false;
    solveBtn.disabled = false;
    solveBtn.textContent = 'Solve';
    solveControls.hidden = true;
  }
}

function persistSessionNow() {
  const snap = game.exportSnapshot();
  session.activeLevelNumber = game.level.levelNumber;
  session.activeSnapshot = snap;
  if (game.level.levelNumber === session.highestLevelNumber) {
    session.frontierSnapshot = snap;
  }
  saveSessionState(session);
}

function canEditCarDimensionsNow() {
  if (game.level.levelNumber < session.highestLevelNumber) return false;
  return game.canEditCarConfig();
}

function isOnOldLevel() {
  return game.level.levelNumber < session.highestLevelNumber;
}

// Splash screen cleanup after 1s fade-in + 3s hold + 1s fade-out (5s total)
if (splashScreen) {
  const hideSplash = () => {
    splashScreen.hidden = true;
  };
  splashScreen.addEventListener('animationend', hideSplash, { once: true });
  setTimeout(hideSplash, 5200);
}

// Initial boot: restore exact stored canonical level & saved progress.
const initialLevel = ensureLevelExists(session.activeLevelNumber);
const game = new GameState({
  level: initialLevel,
  carConfig: initialLevel.carConfig || carConfig,
  parkingTolerance,
});

if (
  session.activeSnapshot &&
  session.activeSnapshot.levelNumber === initialLevel.levelNumber &&
  (!session.activeSnapshot.levelSeed || session.activeSnapshot.levelSeed === initialLevel.seed)
) {
  game.restoreSnapshot(session.activeSnapshot);
  showCompletedInStatus = game.completed;
} else if ((initialLevel.completed || initialLevel.revealed) && initialLevel.completedState) {
  game.restoreSnapshot({
    ...initialLevel.completedState,
    completed: Boolean(initialLevel.completed),
    revealed: Boolean(initialLevel.revealed),
  });
  showCompletedInStatus = game.completed;
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDurationPrecise(ms) {
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(1).padStart(4, '0');
  return mins > 0 ? `${mins}:${secs}` : `${totalSec.toFixed(1)}s`;
}

function showToast(message, durationMs = 2000) {
  stageToast.textContent = message;
  stageToast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    stageToast.hidden = true;
  }, durationMs);
}

function updateStatusBar() {
  const diff = Number.isFinite(game.level.difficulty)
    ? game.level.difficulty
    : difficultyForLevel(game.level.levelNumber);
  statusLevel.textContent = `Lvl ${game.level.levelNumber} · D${diff} ▾`;

  const isForward = game.direction >= 0;
  statusDirection.textContent = isForward ? '▲ FWD' : '▼ REV';
  statusDirection.classList.toggle('forward', isForward);
  statusDirection.classList.toggle('reverse', !isForward);
  btnDir.classList.toggle('reverse-active', !isForward);

  if (game.steerDeg === 0) {
    statusSteerText.textContent = '0°';
  } else {
    const absDeg = Number(Math.abs(game.steerDeg).toFixed(1));
    statusSteerText.textContent = game.steerDeg < 0 ? `L ${absDeg}°` : `R ${absDeg}°`;
  }
  steerWheelSvg.style.transform = `rotate(${(game.steerDeg * 3.2).toFixed(1)}deg)`;

  statusTokensText.textContent = String(game.tokens);
  statusTokens.classList.toggle('negative', game.tokens < 0);

  statusTime.textContent = formatDuration(game.elapsedMs());

  statusCompleted.hidden = !(game.completed && showCompletedInStatus);
  statusRevealed.hidden = !(game.revealed && !game.completed);

  nextLevelBtn.hidden = !(game.completed || game.revealed || isOnOldLevel());

  solveBtn.disabled = solving;
  solveBtn.textContent = solving ? 'Solving…' : 'Solve';
  solveControls.hidden = !solving;
  solvePauseBtn.textContent = solvePaused ? 'Resume' : 'Pause';
  solveSpeedBtn.textContent = `${solveSpeed}×`;
}

function draw() {
  renderGame(canvas, {
    level: game.level,
    pose: game.pose,
    steerDeg: game.steerDeg,
    direction: game.direction,
    carConfig: game.carConfig,
    parked: game.completed || game.revealed,
    lastHit: game.lastHit,
    parkingTolerance,
    themeName: uiPrefs.theme,
    showTrail: uiPrefs.showTrail,
    trail: game.trail,
  });
  updateStatusBar();
}

function startRecordingForCurrentLevel() {
  if (recorder.enabled) {
    recorder.startSession({ level: game.level, carConfig: game.carConfig });
  }
}

function flushRecordingIfActive() {
  if (recorder.enabled && recorder.session) {
    recorder.finishSession(Date.now(), {
      completed: game.completed,
      directionChanges: game.directionChanges,
      tokensRemaining: game.tokens,
      elapsedMs: game.elapsedMs(),
    });
  }
}

function loadLevelIntoGame(level, { restoreState = null, markCompletedInBar = false, persist = true } = {}) {
  cancelSolve();
  cancelCanvasGesture();
  clearSuccessBanner();
  flushRecordingIfActive();

  if (game.level.levelNumber === session.highestLevelNumber && level.levelNumber !== session.highestLevelNumber) {
    session.frontierSnapshot = game.exportSnapshot();
  }

  game.loadLevel(level, level.carConfig || carConfig);
  if (restoreState) {
    game.restoreSnapshot(restoreState);
  }
  showCompletedInStatus = Boolean(markCompletedInBar && game.completed);

  if (level.levelNumber > session.highestLevelNumber) {
    session.highestLevelNumber = level.levelNumber;
  }
  if (persist) {
    persistSessionNow();
  }
  if (!game.isFinished()) {
    startRecordingForCurrentLevel();
  }
  draw();
}

function openStoredLevelByNumber(levelNumber) {
  const stored = ensureLevelExists(levelNumber);

  if (levelNumber < session.highestLevelNumber && (stored.completed || stored.revealed)) {
    const savedState = stored.completedState || {
      pose: stored.startPose,
      steerDeg: 0,
      direction: 1,
      lastMovedDirection: null,
      tokens: stored.tokens,
      directionChanges: 0,
      moveCount: 1,
      elapsedMs: 0,
    };
    loadLevelIntoGame(stored, {
      restoreState: {
        ...savedState,
        completed: Boolean(stored.completed),
        revealed: Boolean(stored.revealed && !stored.completed),
      },
      markCompletedInBar: Boolean(stored.completed),
    });
    return true;
  }

  if (levelNumber === session.highestLevelNumber) {
    const snap =
      session.frontierSnapshot && session.frontierSnapshot.levelNumber === levelNumber
        ? session.frontierSnapshot
        : (stored.completed || stored.revealed) && stored.completedState
          ? {
              ...stored.completedState,
              completed: Boolean(stored.completed),
              revealed: Boolean(stored.revealed),
            }
          : null;
    loadLevelIntoGame(stored, {
      restoreState: snap,
      markCompletedInBar: Boolean(snap?.completed),
    });
    return true;
  }

  loadLevelIntoGame(stored);
  return true;
}

function goToNextLevel() {
  clearSuccessBanner();
  const nextNum = game.level.levelNumber + 1;
  const existingNext = loadStoredLevel(nextNum);
  if (existingNext && existingNext.world && Math.abs(existingNext.world.width / existingNext.world.height - 16 / 9) < 0.02) {
    openStoredLevelByNumber(nextNum);
    return;
  }
  const fresh = createLevelForNumber(nextNum);
  session.highestLevelNumber = Math.max(session.highestLevelNumber, nextNum);
  session.frontierSnapshot = null;
  loadLevelIntoGame(fresh);
}

function anyDialogOpen() {
  return Boolean(
    settingsDialog.open ||
    clearDataDialog.open ||
    recordPasswordDialog.open ||
    levelSelectDialog.open ||
    performanceDialog.open ||
    aboutDialog.open
  );
}

function closeMenu() {
  navMenu.hidden = true;
  menuBtn.setAttribute('aria-expanded', 'false');
}

function toggleMenu() {
  const next = navMenu.hidden;
  navMenu.hidden = !next;
  menuBtn.setAttribute('aria-expanded', String(next));
}

function handleLevelCompleted() {
  const elapsedMs = game.elapsedMs();
  const completedState = game.exportSnapshot();
  markStoredLevelCompleted(game.level.levelNumber, completedState);
  recordLevelPerformance({
    level: game.level,
    directionChanges: game.directionChanges,
    tokensRemaining: game.tokens,
    elapsedMs,
    carConfig: game.carConfig,
  });
  flushRecordingIfActive();
  persistSessionNow();

  // Check whether completing this puzzle unlocks the next difficulty tier (every 10 puzzles).
  const isLevelUp = game.level.levelNumber % PUZZLES_PER_DIFFICULTY === 0;
  const nextDiff = difficultyForLevel(game.level.levelNumber + 1);
  sound.playSuccess(isLevelUp);

  showCompletedInStatus = false;
  clearSuccessBanner();
  levelupSub.textContent = `LEVEL UP · DIFFICULTY ${nextDiff}!`;
  levelupSub.hidden = !isLevelUp;
  successBanner.hidden = false;
  draw();

  successBannerTimer = setTimeout(() => {
    successBanner.hidden = true;
    levelupSub.hidden = true;
    successBannerTimer = null;
    if (game.completed) {
      showCompletedInStatus = true;
      updateStatusBar();
    }
  }, SUCCESS_FLASH_MS);
}

function handleSteer(deltaSteps) {
  if (anyDialogOpen() || game.isFinished() || solving) return;
  const res = game.steer(deltaSteps);
  if (res.collided) {
    sound.playBump();
    showToast('Wheel blocked by obstacle', 1500);
  }
  recorder.recordMove({
    action: deltaSteps < 0 ? 'steer-left' : 'steer-right',
    direction: game.direction,
    steerDeg: game.steerDeg,
    pose: game.pose,
    moved: res.changed,
    collided: res.collided,
    tokens: game.tokens,
    directionChanges: game.directionChanges,
  });
  persistSessionNow();
  draw();
  if (res.completed) {
    handleLevelCompleted();
  }
}

function handleCenterSteering() {
  if (anyDialogOpen() || game.isFinished() || solving) return;
  const res = game.centerSteering();
  if (res.changed) {
    sound.playSteerCenter();
    persistSessionNow();
    draw();
  }
  if (res.collided) {
    sound.playBump();
    showToast('Wheel blocked while straightening', 1500);
  }
  if (res.completed) {
    handleLevelCompleted();
  }
}

function handleToggleDirection() {
  if (anyDialogOpen() || game.isFinished() || solving) return;
  const res = game.toggleDirection();
  if (!res.changed) return;
  sound.playDirectionToggle(game.direction >= 0);
  recorder.recordMove({
    action: 'toggle-direction',
    direction: game.direction,
    steerDeg: game.steerDeg,
    pose: game.pose,
    moved: false,
    collided: false,
    tokens: game.tokens,
    directionChanges: game.directionChanges,
  });
  persistSessionNow();
  draw();
}

function handleMoveStep(repeatCount = 1) {
  if (anyDialogOpen() || game.isFinished() || solving) return;
  let lastRes = null;
  for (let i = 0; i < repeatCount; i++) {
    lastRes = game.stepMove();
    recorder.recordMove({
      action: 'move',
      direction: game.direction,
      steerDeg: game.steerDeg,
      pose: game.pose,
      moved: lastRes.moved,
      collided: lastRes.collided,
      tokens: game.tokens,
      directionChanges: game.directionChanges,
    });
    if (lastRes.collided || lastRes.completed) break;
  }

  if (lastRes?.collided) {
    sound.playBump();
    const partLabel = lastRes.hit?.partId && lastRes.hit.partId !== 'body'
      ? `Wheel (${lastRes.hit.partId}) hit obstacle`
      : 'Car hit obstacle';
    showToast(`${partLabel} — steer or reverse`, 1500);
  }

  persistSessionNow();
  draw();

  if (lastRes?.completed) {
    handleLevelCompleted();
  }
}

// --- Settings Dialog ---
function populateCarSettingsForm(cfg) {
  for (const key of CAR_FIELDS) {
    $(`cfg-${key}`).value = String(cfg[key]);
  }
  updateWheelbasePreview();
}

function readCarSettingsForm() {
  const raw = {};
  for (const key of CAR_FIELDS) {
    raw[key] = Number($(`cfg-${key}`).value);
  }
  return sanitizeCarConfig(raw);
}

function updateWheelbasePreview() {
  const draft = readCarSettingsForm();
  const { wheelbase } = carMetrics(draft);
  wheelbasePreview.textContent = `Wheelbase: ${wheelbase.toFixed(2)} m · Parking spot: ${(draft.length * 1.1).toFixed(2)} m × ${(draft.width * 1.1).toFixed(2)} m`;
}

function openSettingsDialog() {
  closeMenu();
  const editable = canEditCarDimensionsNow();
  pendingCarChangeOnClose = false;
  populateCarSettingsForm(carConfig);
  parkingToleranceInput.value = String(parkingTolerance);
  themeSelect.value = uiPrefs.theme;
  showTrailToggle.checked = uiPrefs.showTrail;
  soundToggle.checked = uiPrefs.soundEnabled;
  hideControlsToggle.checked = Boolean(uiPrefs.hideControls);

  carLockNote.hidden = editable;
  for (const key of CAR_FIELDS) {
    $(`cfg-${key}`).disabled = !editable;
  }
  resetCarBtn.disabled = !editable;

  recordToggle.checked = recorder.enabled;
  retryRecordBtn.hidden = recorder.pending.length === 0;
  if (!recordStatus.textContent) {
    recordStatus.textContent = recorder.enabled
      ? 'Move recording is active.'
      : 'Move recording is off.';
  }

  settingsDialog.showModal();
}

carSettingsForm.addEventListener('input', (e) => {
  if (e.target.id?.startsWith('cfg-') && CAR_FIELDS.includes(e.target.id.slice(4))) {
    updateWheelbasePreview();
  }
});

carSettingsForm.addEventListener('submit', (e) => {
  e.preventDefault();
  parkingTolerance = saveParkingTolerance(sanitizeParkingTolerance(parkingToleranceInput.value));
  game.setParkingTolerance(parkingTolerance);
  parkingToleranceInput.value = String(parkingTolerance);

  uiPrefs = saveUiPrefs({
    theme: themeSelect.value,
    showTrail: showTrailToggle.checked,
    soundEnabled: soundToggle.checked,
    hideControls: hideControlsToggle.checked,
  });
  sound.setEnabled(uiPrefs.soundEnabled);
  applyControlsBarVisibility();

  if (canEditCarDimensionsNow()) {
    const next = readCarSettingsForm();
    const changed = !carConfigsEqual(next, carConfig);
    carConfig = saveCarConfig(next);
    populateCarSettingsForm(carConfig);
    if (changed) {
      pendingCarChangeOnClose = true;
    }
  }
  settingsDialog.close();
  draw();
});

resetCarBtn.addEventListener('click', () => {
  if (!canEditCarDimensionsNow()) return;
  populateCarSettingsForm(DEFAULT_CAR_CONFIG);
  parkingToleranceInput.value = String(DEFAULT_PARKING_TOLERANCE);
  themeSelect.value = DEFAULT_UI_PREFS.theme;
  showTrailToggle.checked = DEFAULT_UI_PREFS.showTrail;
  soundToggle.checked = DEFAULT_UI_PREFS.soundEnabled;
  hideControlsToggle.checked = DEFAULT_UI_PREFS.hideControls;
});

cancelSettingsBtn.addEventListener('click', () => {
  pendingCarChangeOnClose = false;
  settingsDialog.close();
});

settingsDialog.addEventListener('close', () => {
  if (pendingCarChangeOnClose && canEditCarDimensionsNow()) {
    pendingCarChangeOnClose = false;
    const targetLevelNum = game.isFinished() ? game.level.levelNumber + 1 : game.level.levelNumber;
    const nextLevel = createLevelForNumber(targetLevelNum, { forceDynamic: !isDefaultCarConfig(carConfig) });
    session.highestLevelNumber = Math.max(session.highestLevelNumber, targetLevelNum);
    session.frontierSnapshot = null;
    loadLevelIntoGame(nextLevel);
    showToast('New environment generated for updated car', 2000);
  }
});

// --- Recording Toggle & Password ---
recordToggle.addEventListener('change', () => {
  if (recordToggle.checked) {
    recordToggle.checked = false;
    recordPasswordError.hidden = true;
    recordPasswordInput.value = recorder.password || '';
    showRecordPassword.checked = false;
    recordPasswordInput.type = 'password';
    recordPasswordDialog.showModal();
    recordPasswordInput.focus();
  } else {
    flushRecordingIfActive();
    recorder.disable();
    recordStatus.textContent = 'Move recording turned off.';
  }
});

showRecordPassword.addEventListener('change', () => {
  recordPasswordInput.type = showRecordPassword.checked ? 'text' : 'password';
});

function closePasswordDialog() {
  recordPasswordDialog.close();
  recordToggle.checked = recorder.enabled;
}

$('cancel-record-password').addEventListener('click', closePasswordDialog);

recordPasswordForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  recordPasswordError.hidden = true;
  const pwd = recordPasswordInput.value.trim();
  if (!pwd) return;
  try {
    await recorder.enable(pwd);
    recordToggle.checked = true;
    recordPasswordDialog.close();
    startRecordingForCurrentLevel();
    if (recorder.pending.length) {
      recorder.savePending();
    } else {
      recordStatus.textContent = 'Move recording enabled.';
    }
  } catch (err) {
    recordPasswordError.textContent = err.message;
    recordPasswordError.hidden = false;
  }
});

retryRecordBtn.addEventListener('click', () => {
  if (!recorder.enabled) {
    recordStatus.textContent = 'Enable Record moves first to upload saved sessions.';
    return;
  }
  recorder.savePending();
});

clearSavedDataBtn.addEventListener('click', () => {
  clearDataDialog.showModal();
});

cancelClearDataBtn.addEventListener('click', () => {
  clearDataDialog.close();
});

confirmClearDataBtn.addEventListener('click', () => {
  pendingCarChangeOnClose = false;
  clearAllSavedData();
  session = loadSessionState();
  clearDataDialog.close();
  if (settingsDialog.open) settingsDialog.close();
  const lvl1 = createLevelForNumber(1);
  loadLevelIntoGame(lvl1);
  showToast('Saved data cleared', 2200);
});

// --- Level Selector Dialog (triggered by clicking the "Lvl N" pill) ---
function openLevelSelectDialog() {
  closeMenu();
  const storedLevels = loadStoredLevels();
  const perfMap = loadPerformanceMap();
  const maxShown = Math.max(session.highestLevelNumber, STATIC_LEVEL_COUNT);

  levelSelectList.innerHTML = '';
  for (let num = 1; num <= maxShown; num++) {
    const lvl = storedLevels[String(num)] || (num <= STATIC_LEVEL_COUNT ? getStaticLevel(num) : null);
    if (!lvl) continue;
    const perf = perfMap[String(num)];
    const isCurrentView = num === game.level.levelNumber;
    const isFrontier = num === session.highestLevelNumber;
    const diff = Number.isFinite(lvl.difficulty) ? lvl.difficulty : difficultyForLevel(num);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `level-item-btn${isCurrentView ? ' is-active' : ''}`;
    btn.dataset.selectLevel = String(num);

    const subtitle = lvl.title ? `${lvl.title} · ` : '';
    const tokLabel = `${lvl.tokens} ${lvl.tokens === 1 ? 'token' : 'tokens'}`;
    const meta = perf
      ? `${subtitle}Best: ${perf.bestDirectionChanges} ${perf.bestDirectionChanges === 1 ? 'change' : 'changes'} · ${formatDurationPrecise(perf.bestTimeMs)}`
      : lvl.revealed
        ? `${subtitle}Solution revealed`
        : isFrontier
          ? `${subtitle}In progress`
          : `${subtitle}Difficulty ${diff} · ${tokLabel}`;

    const badgeText = lvl.completed ? 'Completed' : lvl.revealed ? 'Revealed' : isFrontier ? 'Current' : `D${diff}`;
    const badgeClass = lvl.completed ? 'done' : lvl.revealed ? 'revealed' : 'current';

    btn.innerHTML = `
      <div>
        <div><strong>Level ${num}</strong> <span class="level-item-meta">(Difficulty ${diff})</span></div>
        <div class="level-item-meta">${meta}</div>
      </div>
      <span class="level-item-badge ${badgeClass}">${badgeText}</span>
    `;
    levelSelectList.appendChild(btn);
  }

  levelSelectDialog.showModal();
  const activeBtn = levelSelectList.querySelector('.is-active');
  if (activeBtn) activeBtn.scrollIntoView({ block: 'center' });
}

statusLevel.addEventListener('click', () => {
  statusLevel.blur();
  openLevelSelectDialog();
});

statusSteer.addEventListener('click', () => {
  statusSteer.blur();
  handleCenterSteering();
});

levelSelectList.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-select-level]');
  if (!btn) return;
  const num = Number(btn.dataset.selectLevel);
  levelSelectDialog.close();
  openStoredLevelByNumber(num);
});

cancelLevelSelectBtn.addEventListener('click', () => {
  levelSelectDialog.close();
});

// --- Performance Dialog ---
function renderPerformanceDialog() {
  const map = loadPerformanceMap();
  const entries = Object.values(map).sort((a, b) => a.levelNumber - b.levelNumber);
  performanceTbody.innerHTML = '';

  if (!entries.length) {
    performanceSummary.textContent = 'No completed levels recorded yet. Park inside the green spot to log your best performance.';
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 5;
    cell.textContent = '—';
    row.appendChild(cell);
    performanceTbody.appendChild(row);
    return;
  }

  const avgChanges = (
    entries.reduce((sum, e) => sum + e.bestDirectionChanges, 0) / entries.length
  ).toFixed(1);
  performanceSummary.textContent = `Completed levels: ${entries.length} · Average best direction changes: ${avgChanges}`;

  for (const entry of entries) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${entry.levelNumber}</td>
      <td>${entry.bestDirectionChanges}</td>
      <td>${entry.bestTokensRemaining}</td>
      <td>${formatDurationPrecise(entry.bestTimeMs)}</td>
      <td><button type="button" class="mini-btn" data-replay-level="${entry.levelNumber}">Open</button></td>
    `;
    performanceTbody.appendChild(tr);
  }
}

performanceTbody.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-replay-level]');
  if (!btn) return;
  const lvlNum = Number(btn.dataset.replayLevel);
  performanceDialog.close();
  openStoredLevelByNumber(lvlNum);
});

clearPerfBtn.addEventListener('click', () => {
  clearPerformanceMap();
  renderPerformanceDialog();
});

// --- Menu & Dialog Close Handlers ---
menuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleMenu();
});

document.addEventListener('click', (e) => {
  if (!navMenu.hidden && !navMenu.contains(e.target) && e.target !== menuBtn) {
    closeMenu();
  }
});

navMenu.addEventListener('click', (e) => {
  const target = e.target.closest('[data-menu-action]');
  if (!target) return;
  const action = target.dataset.menuAction;
  closeMenu();
  if (action === 'settings') {
    openSettingsDialog();
  } else if (action === 'performance') {
    renderPerformanceDialog();
    performanceDialog.showModal();
  } else if (action === 'about') {
    aboutDialog.showModal();
  } else if (action === 'restart-level') {
    restartCurrentLevel();
  } else if (action === 'new-level') {
    if (isOnOldLevel()) {
      showToast('Previous levels cannot be regenerated. Switch to your current level first.', 2600);
      return;
    }
    const fresh = createLevelForNumber(game.level.levelNumber, { forceDynamic: true });
    session.frontierSnapshot = null;
    loadLevelIntoGame(fresh);
    showToast('Generated new environment', 1600);
  }
});

document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dlg = $(btn.dataset.closeDialog);
    if (dlg?.open) dlg.close();
  });
});

// --- Solve (with Pause/Resume + 1x/2x Speed), Restart & Next Level ---
function resolveSolutionForLevel(level) {
  if (Array.isArray(level.solution) && level.solution.length > 0) {
    return level.solution;
  }
  const stat = level.levelNumber <= STATIC_LEVEL_COUNT ? getStaticLevel(level.levelNumber) : null;
  if (stat && Math.hypot(stat.startPose.x - level.startPose.x, stat.startPose.y - level.startPose.y) < 0.05) {
    level.solution = stat.solution;
    saveStoredLevel(level);
    return stat.solution;
  }
  return null;
}

function buildSolveQueue(solution) {
  const actions = [];
  let plannedSteer = 0;
  let plannedDir = 1;

  const pushSteerSteps = (fromDeg, toDeg) => {
    const totalClicks = Math.round((toDeg - fromDeg) / STEER_STEP_DEG);
    const sign = totalClicks >= 0 ? 1 : -1;
    let remaining = Math.abs(totalClicks);
    while (remaining > 0) {
      const chunk = Math.min(2, remaining);
      actions.push({ type: 'steer', delta: sign * chunk, delay: 16 });
      remaining -= chunk;
    }
  };

  for (const seg of solution) {
    pushSteerSteps(plannedSteer, seg.steerDeg);
    plannedSteer = seg.steerDeg;

    if (seg.dir !== plannedDir) {
      actions.push({ type: 'dir', delay: 380 });
      plannedDir = seg.dir;
    }

    for (let k = 0; k < seg.steps; k++) {
      actions.push({ type: 'move', delay: 20 });
    }
  }

  pushSteerSteps(plannedSteer, 0);
  return actions;
}

function isLevelAlreadyCompleted(levelNumber) {
  const stored = loadStoredLevel(levelNumber);
  if (stored?.completed) return true;
  const perf = loadPerformanceMap();
  return Boolean(perf[String(levelNumber)]);
}

function finishSolveAsRevealed() {
  solving = false;
  solvePaused = false;
  solveTickFn = null;
  solveTimer = null;
  game.completedAt = Date.now();
  game.lastHit = null;

  if (isLevelAlreadyCompleted(game.level.levelNumber)) {
    game.completed = true;
    game.revealed = false;
    showCompletedInStatus = true;
    persistSessionNow();
    draw();
    showToast('Solution demo finished', 2200);
    return;
  }

  game.completed = false;
  game.revealed = true;
  showCompletedInStatus = false;

  const snap = game.exportSnapshot();
  markStoredLevelRevealed(game.level.levelNumber, snap);
  persistSessionNow();
  draw();
  showToast('Solution revealed', 2200);
}

function startSolveCurrentLevel() {
  if (solving || anyDialogOpen()) return;
  cancelCanvasGesture();
  const solution = resolveSolutionForLevel(game.level);
  if (!solution) {
    showToast('Solution unavailable for this level.', 2600);
    return;
  }

  clearSuccessBanner();
  flushRecordingIfActive();
  game.loadLevel(game.level, game.level.carConfig || carConfig);
  showCompletedInStatus = false;
  solving = true;
  solvePaused = false;
  draw();

  const queue = buildSolveQueue(solution);
  let idx = 0;

  const tick = () => {
    if (!solving || solvePaused) return;
    if (idx >= queue.length) {
      finishSolveAsRevealed();
      return;
    }

    const act = queue[idx++];
    let reachedSpot = false;
    if (act.type === 'steer') {
      const r = game.steer(act.delta);
      reachedSpot = r.completed;
    } else if (act.type === 'dir') {
      game.toggleDirection();
    } else if (act.type === 'move') {
      const r = game.stepMove();
      reachedSpot = r.completed;
    }

    draw();

    if (reachedSpot) {
      finishSolveAsRevealed();
      return;
    }

    const delay = Math.max(8, Math.round(act.delay / solveSpeed));
    solveTimer = setTimeout(tick, delay);
  };

  solveTickFn = tick;
  solveTimer = setTimeout(tick, 200);
}

solvePauseBtn.addEventListener('click', () => {
  if (!solving) return;
  solvePaused = !solvePaused;
  if (solvePaused) {
    if (solveTimer) { clearTimeout(solveTimer); solveTimer = null; }
  } else if (solveTickFn) {
    solveTimer = setTimeout(solveTickFn, 30);
  }
  updateStatusBar();
});

solveSpeedBtn.addEventListener('click', () => {
  solveSpeed = solveSpeed === 1 ? 2 : 1;
  updateStatusBar();
});

function restartCurrentLevel() {
  loadLevelIntoGame(game.level, { restoreState: null, markCompletedInBar: false });
  showToast('Level restarted', 1400);
}

solveBtn.addEventListener('click', () => {
  solveBtn.blur();
  startSolveCurrentLevel();
});

restartBtn.addEventListener('click', () => {
  restartBtn.blur();
  restartCurrentLevel();
});

nextLevelBtn.addEventListener('click', () => {
  nextLevelBtn.blur();
  goToNextLevel();
});

// --- Driving Controls (Touch/Click with smooth hold acceleration + Keyboard) ---
function bindAcceleratingButton(button, action) {
  let timer = null;
  let heldMs = 0;
  let active = false;

  const stop = () => {
    active = false;
    if (timer) { clearTimeout(timer); timer = null; }
  };

  const loop = () => {
    if (!active) return;
    const multiplier = heldMs >= 650 ? 2 : 1;
    action(multiplier);
    const interval = heldMs >= 650 ? 28 : 45;
    heldMs += interval;
    timer = setTimeout(loop, interval);
  };

  button.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    button.blur();
    stop();
    active = true;
    heldMs = 0;
    action(1);
    timer = setTimeout(() => {
      heldMs = 260;
      loop();
    }, 260);
  });
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointercancel', stop);
  button.addEventListener('pointerleave', stop);
  button.addEventListener('lostpointercapture', stop);
}

bindAcceleratingButton(btnLeft, (mult) => handleSteer(-mult));
bindAcceleratingButton(btnRight, (mult) => handleSteer(mult));
bindAcceleratingButton(btnGo, (mult) => handleMoveStep(mult));
btnDir.addEventListener('click', () => { btnDir.blur(); handleToggleDirection(); });

// --- Canvas Touch / Drag & Multi-Tap Gestures ---
// Drag starting outside the car contour => steer (swivel follows drag & trajectory curvature).
// Drag starting inside the car contour  => move car along trajectory (selected direction only).
// Double-tap outside the car contour    => change direction (Forward / Reverse).
// Triple-tap outside the car contour    => straighten wheels to 0°.
// Uses pure Pointer Events with setPointerCapture + CSS touch-action: none (no touchstart/touchmove
// preventDefault() cross-API conflicts on Windows touchscreens) and rAF-coalesced redraws.
const STEER_DRAG_PX_PER_STEP = 3.0;
const STEER_START_SLOP_PX = 8.0;
const TAP_MAX_TRAVEL_PX = 12.0;
const TAP_MAX_DURATION_MS = 350;

const outsideTapRecognizer = new OutsideTapRecognizer({
  onDoubleTap: () => handleToggleDirection(),
  onTripleTap: () => handleCenterSteering(),
});

function scheduleDragDraw() {
  if (dragDrawRaf !== null) return;
  dragDrawRaf = requestAnimationFrame(() => {
    dragDrawRaf = null;
    draw();
  });
}

function cancelCanvasGesture({ resetTaps = true } = {}) {
  if (resetTaps) {
    outsideTapRecognizer.cancel();
  }
  if (dragDrawRaf !== null) {
    cancelAnimationFrame(dragDrawRaf);
    dragDrawRaf = null;
    draw();
  }
  if (activeGesture) {
    if (activeGesture.dirty) {
      persistSessionNow();
    }
    try {
      if (canvas.hasPointerCapture?.(activeGesture.pointerId)) {
        canvas.releasePointerCapture(activeGesture.pointerId);
      }
    } catch {}
  }
  activeGesture = null;
}

function getCanvasViewport() {
  const cssW = canvas.clientWidth || 800;
  const cssH = canvas.clientHeight || 450;
  return computeViewport(cssW, cssH, game.level.world);
}

// Suppress browser long-press context menu on the canvas.
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (anyDialogOpen() || game.isFinished() || solving) return;

  // If a previous touch didn't fire pointerup cleanly, finish it before starting the new touch.
  if (activeGesture) {
    cancelCanvasGesture({ resetTaps: false });
  }

  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const vp = getCanvasViewport();
  const worldPt = screenToWorld(sx, sy, vp);
  const insideCar = isPointInCarContour(worldPt.x, worldPt.y, game.pose, game.carConfig);

  // If the user double-tapped outside to reverse and immediately grabbed the car,
  // commit the direction change right away before starting the car drag.
  if (insideCar) {
    outsideTapRecognizer.flushPendingDoubleTap();
  }

  activeGesture = {
    pointerId: e.pointerId,
    mode: insideCar ? 'move' : 'steer',
    startX: sx,
    startY: sy,
    startTime: Date.now(),
    maxTravelPx: 0,
    dragStarted: insideCar,
    lastX: sx,
    lastY: sy,
    grabLocal: insideCar ? worldToLocal(game.pose, worldPt.x, worldPt.y) : null,
    steerAccumPx: 0,
    moveAccumMeters: 0,
    dirty: false,
  };
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {}
});

canvas.addEventListener('pointermove', (e) => {
  if (!activeGesture || e.pointerId !== activeGesture.pointerId) return;
  if (anyDialogOpen() || game.isFinished() || solving) {
    cancelCanvasGesture();
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const travel = Math.hypot(sx - activeGesture.startX, sy - activeGesture.startY);
  if (travel > activeGesture.maxTravelPx) {
    activeGesture.maxTravelPx = travel;
  }

  if (activeGesture.mode === 'steer' && !activeGesture.dragStarted) {
    if (activeGesture.maxTravelPx < STEER_START_SLOP_PX) return;
    activeGesture.dragStarted = true;
    outsideTapRecognizer.flushPendingDoubleTap();
  }

  const dx = sx - activeGesture.lastX;
  const dy = sy - activeGesture.lastY;
  activeGesture.lastX = sx;
  activeGesture.lastY = sy;

  if (dx === 0 && dy === 0) return;
  const vp = getCanvasViewport();

  if (activeGesture.mode === 'steer') {
    const projPx = computeSteerDragDelta(dx, dy, game.pose, vp);
    activeGesture.steerAccumPx += projPx;
    const clicks = Math.trunc(activeGesture.steerAccumPx / STEER_DRAG_PX_PER_STEP);
    if (clicks !== 0) {
      activeGesture.steerAccumPx -= clicks * STEER_DRAG_PX_PER_STEP;
      const res = game.steer(clicks);
      if (res.collided) {
        sound.playBump();
        showToast('Wheel blocked by obstacle', 1500);
        activeGesture.steerAccumPx = 0;
      } else if (!res.changed) {
        activeGesture.steerAccumPx = 0;
      }
      if (res.changed || res.collided) {
        activeGesture.dirty = true;
        recorder.recordMove({
          action: clicks < 0 ? 'steer-left' : 'steer-right',
          direction: game.direction,
          steerDeg: game.steerDeg,
          pose: game.pose,
          moved: res.changed,
          collided: res.collided,
          tokens: game.tokens,
          directionChanges: game.directionChanges,
        });
        scheduleDragDraw();
      }
      if (res.completed) {
        activeGesture.dirty = false;
        persistSessionNow();
        cancelCanvasGesture();
        handleLevelCompleted();
      }
    }
  } else if (activeGesture.mode === 'move') {
    const { alongMeters, stepMeters } = computeGrabDragMeters(
      dx,
      dy,
      activeGesture.grabLocal,
      game.pose,
      game.steerDeg,
      game.direction,
      game.carConfig,
      vp
    );
    // Only move in the currently selected direction; dragging opposite does nothing.
    if (alongMeters > 0) {
      activeGesture.moveAccumMeters += alongMeters;
      let movedAny = false;
      let lastRes = null;
      let stepsDone = 0;
      while (activeGesture.moveAccumMeters >= stepMeters && stepsDone < 24) {
        activeGesture.moveAccumMeters -= stepMeters;
        stepsDone += 1;
        lastRes = game.stepMove();
        recorder.recordMove({
          action: 'move',
          direction: game.direction,
          steerDeg: game.steerDeg,
          pose: game.pose,
          moved: lastRes.moved,
          collided: lastRes.collided,
          tokens: game.tokens,
          directionChanges: game.directionChanges,
        });
        if (lastRes.moved) movedAny = true;
        if (lastRes.collided || lastRes.completed) {
          activeGesture.moveAccumMeters = 0;
          break;
        }
      }

      if (lastRes?.collided) {
        sound.playBump();
        const partLabel = lastRes.hit?.partId && lastRes.hit.partId !== 'body'
          ? `Wheel (${lastRes.hit.partId}) hit obstacle`
          : 'Car hit obstacle';
        showToast(`${partLabel} — steer or reverse`, 1500);
      }

      if (movedAny || lastRes?.collided) {
        activeGesture.dirty = true;
        scheduleDragDraw();
      }

      if (lastRes?.completed) {
        activeGesture.dirty = false;
        persistSessionNow();
        cancelCanvasGesture();
        handleLevelCompleted();
      }
    }
  }
});

function endCanvasGesture(e) {
  if (!activeGesture || e.pointerId !== activeGesture.pointerId) return;
  const g = activeGesture;
  const isOutsideTap =
    e.type === 'pointerup' &&
    g.mode === 'steer' &&
    !g.dragStarted &&
    !g.dirty &&
    g.maxTravelPx <= TAP_MAX_TRAVEL_PX &&
    Date.now() - g.startTime <= TAP_MAX_DURATION_MS;
  cancelCanvasGesture({ resetTaps: e.type !== 'pointerup' });
  if (isOutsideTap && !anyDialogOpen() && !game.isFinished() && !solving) {
    outsideTapRecognizer.registerTap(g.startX, g.startY);
  }
}

canvas.addEventListener('pointerup', endCanvasGesture);
canvas.addEventListener('pointercancel', endCanvasGesture);

window.addEventListener('keydown', (e) => {
  if (anyDialogOpen()) return;
  const coarse = e.shiftKey;
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    handleSteer(coarse ? -8 : -1); // Shift = 4 deg coarse step
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    handleSteer(coarse ? 8 : 1);
  } else if (e.key === 'ArrowUp' || e.key === '0' || e.key === 'c' || e.key === 'C') {
    e.preventDefault();
    if (!e.repeat) handleCenterSteering();
  } else if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) handleToggleDirection();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    handleMoveStep(coarse ? 5 : 1); // Shift = 25 cm coarse step
  }
});

// --- Timer, Resize, PWA Service Worker & Pagehide Persistence ---
setInterval(() => {
  if (game.startedAt !== null && !game.isFinished()) {
    statusTime.textContent = formatDuration(game.elapsedMs());
  }
}, 250);

window.addEventListener('resize', () => {
  draw();
});

window.addEventListener('pagehide', () => {
  persistSessionNow();
  recorder.stash(Date.now(), {
    completed: game.completed,
    directionChanges: game.directionChanges,
    tokensRemaining: game.tokens,
    elapsedMs: game.elapsedMs(),
  });
});

window.addEventListener('pageshow', () => {
  if (recorder.enabled && recorder.pending.length) {
    recorder.savePending();
  }
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Splash screen cleanup after 1s fade-in + 3s hold + 1s fade-out (5s total)
if (splashScreen) {
  const hideSplash = () => {
    splashScreen.hidden = true;
  };
  splashScreen.addEventListener('animationend', hideSplash, { once: true });
  setTimeout(hideSplash, 5200);
}

// Initial boot
if (recorder.enabled && !game.isFinished()) {
  startRecordingForCurrentLevel();
  if (recorder.pending.length) {
    recorder.savePending();
  }
}
persistSessionNow();
draw();

// Best-effort visit tracking, via the shared backend proxied at /stats/.
// Runs once per page load; never blocks or breaks the page on failure.
(function () {
  const STORAGE_KEY = 'stats-key';
  let key = null;
  try {
    key = localStorage.getItem(STORAGE_KEY);
  } catch {
    // localStorage unavailable (e.g. private browsing); proceed keyless.
  }

  fetch('/stats/visit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(key ? { key } : {}),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      if (!data || !data.key) return;
      try {
        localStorage.setItem(STORAGE_KEY, data.key);
      } catch {
        // ignore
      }
    })
    .catch(() => {});
})();
