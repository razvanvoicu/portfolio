/**
 * Local storage helpers for car settings, parking tolerance, full saved levels,
 * active session progress, and best level performances.
 */

import {
  DEFAULT_CAR_CONFIG,
  DEFAULT_PARKING_TOLERANCE,
  sanitizeCarConfig,
  sanitizeParkingTolerance,
} from './physics.mjs';
import { computePolygonAABB } from './geometry.mjs';
import { isBetterPerformance } from './game-state.mjs';

const CAR_CONFIG_KEY = 'parkingskill.carConfig';
const TOLERANCE_KEY = 'parkingskill.parkingTolerance';
const PREFS_KEY = 'parkingskill.prefs';
const PERFORMANCE_KEY = 'parkingskill.performance';
const LEVELS_KEY = 'parkingskill.levels';
const SESSION_KEY = 'parkingskill.session';

export const DEFAULT_UI_PREFS = Object.freeze({
  theme: 'light',
  showTrail: true,
  soundEnabled: false,
  hideControls: false,
});

export function loadUiPrefs(storage = localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(PREFS_KEY) || '{}');
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      showTrail: parsed.showTrail !== undefined ? Boolean(parsed.showTrail) : DEFAULT_UI_PREFS.showTrail,
      soundEnabled: parsed.soundEnabled !== undefined ? Boolean(parsed.soundEnabled) : DEFAULT_UI_PREFS.soundEnabled,
      hideControls: parsed.hideControls !== undefined ? Boolean(parsed.hideControls) : DEFAULT_UI_PREFS.hideControls,
    };
  } catch {
    return { ...DEFAULT_UI_PREFS };
  }
}

export function saveUiPrefs(prefs, storage = localStorage) {
  const clean = {
    theme: prefs?.theme === 'dark' ? 'dark' : 'light',
    showTrail: Boolean(prefs?.showTrail),
    soundEnabled: Boolean(prefs?.soundEnabled),
    hideControls: Boolean(prefs?.hideControls),
  };
  try {
    storage.setItem(PREFS_KEY, JSON.stringify(clean));
  } catch {}
  return clean;
}

export function loadCarConfig(storage = localStorage) {
  try {
    const raw = storage.getItem(CAR_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CAR_CONFIG };
    return sanitizeCarConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CAR_CONFIG };
  }
}

export function saveCarConfig(cfg, storage = localStorage) {
  const clean = sanitizeCarConfig(cfg);
  try {
    storage.setItem(CAR_CONFIG_KEY, JSON.stringify(clean));
  } catch {}
  return clean;
}

export function loadParkingTolerance(storage = localStorage) {
  try {
    const raw = storage.getItem(TOLERANCE_KEY);
    if (raw === null) return DEFAULT_PARKING_TOLERANCE;
    return sanitizeParkingTolerance(raw);
  } catch {
    return DEFAULT_PARKING_TOLERANCE;
  }
}

export function saveParkingTolerance(tolerance, storage = localStorage) {
  const clean = sanitizeParkingTolerance(tolerance);
  try {
    storage.setItem(TOLERANCE_KEY, String(clean));
  } catch {}
  return clean;
}

function hydrateLevel(raw) {
  if (!raw || typeof raw !== 'object' || !raw.world || !raw.spot || !raw.startPose) return null;
  const obstacles = Array.isArray(raw.obstacles)
    ? raw.obstacles.map((obs) => {
        if (obs.kind === 'polygon' && Array.isArray(obs.points)) {
          return { ...obs, aabb: obs.aabb || computePolygonAABB(obs.points) };
        }
        return obs;
      })
    : [];
  return {
    ...raw,
    carConfig: raw.carConfig ? sanitizeCarConfig(raw.carConfig) : { ...DEFAULT_CAR_CONFIG },
    obstacles,
  };
}

function serializeLevelForStorage(level) {
  // Strip cached AABBs from polygons to keep localStorage compact; hydrated on load.
  const obstacles = (level.obstacles || []).map((obs) => {
    if (obs.kind === 'polygon') {
      const { aabb, ...rest } = obs;
      return rest;
    }
    return obs;
  });
  return { ...level, obstacles };
}

export function loadStoredLevels(storage = localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(LEVELS_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [key, val] of Object.entries(parsed)) {
      const hydrated = hydrateLevel(val);
      if (hydrated) out[key] = hydrated;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveStoredLevels(levelsMap, storage = localStorage) {
  const compact = {};
  for (const [key, level] of Object.entries(levelsMap)) {
    compact[key] = serializeLevelForStorage(level);
  }
  try {
    storage.setItem(LEVELS_KEY, JSON.stringify(compact));
  } catch {}
}

export function loadStoredLevel(levelNumber, storage = localStorage) {
  const map = loadStoredLevels(storage);
  return map[String(levelNumber)] || null;
}

export function saveStoredLevel(level, storage = localStorage) {
  const map = loadStoredLevels(storage);
  const existing = map[String(level.levelNumber)];
  const samePuzzle =
    existing &&
    existing.seed === level.seed &&
    existing.world &&
    level.world &&
    Math.abs(existing.world.width - level.world.width) < 1e-3 &&
    Math.abs(existing.world.height - level.world.height) < 1e-3;
  map[String(level.levelNumber)] = {
    ...(samePuzzle
      ? {
          completed: Boolean(existing.completed),
          revealed: Boolean(existing.revealed),
          completedState: existing.completedState || null,
        }
      : { completed: false, revealed: false, completedState: null }),
    ...level,
  };
  saveStoredLevels(map, storage);
  return map[String(level.levelNumber)];
}

export function markStoredLevelCompleted(levelNumber, completedState, storage = localStorage) {
  const map = loadStoredLevels(storage);
  const key = String(levelNumber);
  if (!map[key]) return null;
  map[key] = {
    ...map[key],
    completed: true,
    revealed: false,
    completedState: { ...completedState, completed: true, revealed: false },
  };
  saveStoredLevels(map, storage);
  return map[key];
}

export function markStoredLevelRevealed(levelNumber, revealedState, storage = localStorage) {
  const map = loadStoredLevels(storage);
  const key = String(levelNumber);
  if (!map[key]) return null;
  // Preserve an already-earned Completed status if the player replays Solve on a completed level.
  if (map[key].completed) return map[key];
  map[key] = {
    ...map[key],
    completed: false,
    revealed: true,
    completedState: { ...revealedState, completed: false, revealed: true },
  };
  saveStoredLevels(map, storage);
  return map[key];
}

export function loadSessionState(storage = localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(SESSION_KEY) || 'null');
    if (parsed && typeof parsed === 'object') {
      return {
        highestLevelNumber: Number.isSafeInteger(parsed.highestLevelNumber) && parsed.highestLevelNumber >= 1 ? parsed.highestLevelNumber : 1,
        activeLevelNumber: Number.isSafeInteger(parsed.activeLevelNumber) && parsed.activeLevelNumber >= 1 ? parsed.activeLevelNumber : 1,
        frontierSnapshot: parsed.frontierSnapshot || null,
        activeSnapshot: parsed.activeSnapshot || null,
      };
    }
  } catch {}
  return {
    highestLevelNumber: 1,
    activeLevelNumber: 1,
    frontierSnapshot: null,
    activeSnapshot: null,
  };
}

export function saveSessionState(session, storage = localStorage) {
  try {
    storage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {}
}

/**
 * Checks whether a stored level's original desktop viewport fits within the current
 * usable canvas dimensions (with a small tolerance for minor window-chrome variance).
 */
export function doesLevelFitDesktopViewport(level, currentWidth, currentHeight, tolerancePx = 24) {
  if (!level?.createdViewport) return true;
  const { width, height } = level.createdViewport;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return true;
  return currentWidth + tolerancePx >= width && currentHeight + tolerancePx >= height;
}

export function loadPerformanceMap(storage = localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(PERFORMANCE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function savePerformanceMap(map, storage = localStorage) {
  try {
    storage.setItem(PERFORMANCE_KEY, JSON.stringify(map));
  } catch {}
}

export function recordLevelPerformance({ level, directionChanges, tokensRemaining, elapsedMs, carConfig, completedAt = Date.now() }, storage = localStorage) {
  const map = loadPerformanceMap(storage);
  const key = String(level.levelNumber);
  const prev = map[key] || null;
  const candidate = { directionChanges, elapsedMs };
  const prevBest = prev ? { directionChanges: prev.bestDirectionChanges, elapsedMs: prev.bestTimeMs } : null;
  const isNewBest = isBetterPerformance(candidate, prevBest);

  const next = {
    levelNumber: level.levelNumber,
    seed: level.seed,
    archetype: level.archetype,
    attempts: (prev?.attempts || 0) + 1,
    bestDirectionChanges: isNewBest ? directionChanges : prev.bestDirectionChanges,
    bestTokensRemaining: isNewBest ? tokensRemaining : prev.bestTokensRemaining,
    bestTimeMs: isNewBest ? elapsedMs : prev.bestTimeMs,
    bestAt: isNewBest ? completedAt : prev.bestAt,
    carConfig: isNewBest ? { ...carConfig } : prev.carConfig,
  };

  map[key] = next;
  savePerformanceMap(map, storage);
  return { record: next, isNewBest };
}

export function clearPerformanceMap(storage = localStorage) {
  try {
    storage.removeItem(PERFORMANCE_KEY);
  } catch {}
}

export function clearAllSavedData(storage = localStorage) {
  try {
    storage.removeItem(LEVELS_KEY);
    storage.removeItem(SESSION_KEY);
    storage.removeItem(PERFORMANCE_KEY);
  } catch {}
}
