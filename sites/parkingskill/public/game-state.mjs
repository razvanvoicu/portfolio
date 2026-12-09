/**
 * Core gameplay state machine for ParkingSkill.
 *
 * Rules:
 * - Left / Right increments steering angle by STEER_STEP_DEG.
 * - Space toggles planned direction (Forward / Reverse) without penalizing
 *   successive direction toggles made before moving.
 * - Enter pushes the car by MOVE_STEP_M along the Ackermann arc.
 *   Deducts 1 token when moving in the opposite direction of the previous move.
 *   Tokens may go negative; the player can always finish the level.
 * - Hitting an obstacle stops movement along that direction with no extra penalty.
 * - Car configuration is editable only before the first move or after completing the level.
 */

import {
  DEFAULT_PARKING_TOLERANCE,
  MOVE_STEP_M,
  STEER_STEP_DEG,
  carMetrics,
  localToWorld,
  maxSteerDeg,
  sanitizeParkingTolerance,
} from './physics.mjs';
import {
  checkCarCollision,
  isCarInParkingSpot,
  sweepCarMove,
} from './geometry.mjs';

export function isBetterPerformance(candidate, best) {
  if (!best) return true;
  if (candidate.directionChanges !== best.directionChanges) {
    return candidate.directionChanges < best.directionChanges;
  }
  return candidate.elapsedMs < best.elapsedMs;
}

export class GameState {
  constructor({ level, carConfig, parkingTolerance = DEFAULT_PARKING_TOLERANCE, now = () => Date.now() }) {
    this.now = now;
    this.carConfig = { ...carConfig };
    this.parkingTolerance = sanitizeParkingTolerance(parkingTolerance);
    this.loadLevel(level);
  }

  setParkingTolerance(tolerance) {
    this.parkingTolerance = sanitizeParkingTolerance(tolerance);
  }

  loadLevel(level, carConfig = this.carConfig) {
    this.carConfig = { ...(level.carConfig || carConfig) };
    this.level = level;
    this.pose = { ...level.startPose };
    this.steerDeg = 0;
    this.direction = 1; // +1 = forward, -1 = reverse
    this.lastMovedDirection = null;
    this.tokens = level.tokens;
    this.directionChanges = 0;
    this.moveCount = 0;
    this.startedAt = null;
    this.completedAt = null;
    this.completed = false;
    this.revealed = false;
    this.lastHit = null;
    const { bodyCenterX } = carMetrics(this.carConfig);
    this.trail = [localToWorld(this.pose, bodyCenterX, 0)];
  }

  restoreSnapshot(snapshot, currentTime = this.now()) {
    if (!snapshot) return;
    this.pose = { ...snapshot.pose };
    this.steerDeg = Number(snapshot.steerDeg) || 0;
    this.direction = snapshot.direction < 0 ? -1 : 1;
    this.lastMovedDirection = snapshot.lastMovedDirection ?? null;
    this.tokens = Number.isFinite(snapshot.tokens) ? snapshot.tokens : this.level.tokens;
    this.directionChanges = Number.isFinite(snapshot.directionChanges) ? snapshot.directionChanges : 0;
    this.moveCount = Number.isFinite(snapshot.moveCount) ? snapshot.moveCount : 0;
    this.revealed = Boolean(snapshot.revealed);
    this.completed = Boolean(snapshot.completed) && !this.revealed;
    const elapsed = Math.max(0, Number(snapshot.elapsedMs) || 0);
    if (this.moveCount > 0 || this.completed || this.revealed || elapsed > 0) {
      this.startedAt = currentTime - elapsed;
      this.completedAt = this.completed || this.revealed ? currentTime : null;
    } else {
      this.startedAt = null;
      this.completedAt = null;
    }
    this.lastHit = null;
    const { bodyCenterX } = carMetrics(this.carConfig);
    this.trail = [localToWorld(this.pose, bodyCenterX, 0)];
  }

  exportSnapshot(currentTime = this.now()) {
    return {
      levelNumber: this.level.levelNumber,
      levelSeed: this.level.seed,
      pose: { ...this.pose },
      steerDeg: this.steerDeg,
      direction: this.direction,
      lastMovedDirection: this.lastMovedDirection,
      tokens: this.tokens,
      directionChanges: this.directionChanges,
      moveCount: this.moveCount,
      elapsedMs: this.elapsedMs(currentTime),
      completed: this.completed,
      revealed: this.revealed,
    };
  }

  isFinished() {
    return this.completed || this.revealed;
  }

  canEditCarConfig() {
    return this.moveCount === 0 || this.completed || this.revealed;
  }

  elapsedMs(currentTime = this.now()) {
    if (this.startedAt === null) return 0;
    const end = this.completedAt !== null ? this.completedAt : currentTime;
    return Math.max(0, end - this.startedAt);
  }

  steer(deltaSteps, currentTime = this.now()) {
    if (this.isFinished()) return { changed: false, steerDeg: this.steerDeg, collided: false, completed: this.completed };
    const limit = maxSteerDeg(this.carConfig);
    const rawNext = this.steerDeg + deltaSteps * STEER_STEP_DEG;
    const nextSteer = Math.round(Math.max(-limit, Math.min(limit, rawNext)) * 10) / 10;
    if (nextSteer === this.steerDeg) {
      return { changed: false, steerDeg: this.steerDeg, collided: false, completed: false };
    }
    // Check whether angling the front wheel around its center would collide with an obstacle.
    const hit = checkCarCollision(this.pose, nextSteer, this.carConfig, this.level);
    if (hit) {
      this.lastHit = hit;
      return { changed: false, steerDeg: this.steerDeg, collided: true, hit, completed: false };
    }
    this.steerDeg = nextSteer;
    this.lastHit = null;
    if (isCarInParkingSpot(this.pose, this.steerDeg, this.carConfig, this.level.spot, this.parkingTolerance)) {
      if (this.startedAt === null) this.startedAt = currentTime;
      this.completed = true;
      this.completedAt = currentTime;
    }
    return { changed: true, steerDeg: this.steerDeg, collided: false, completed: this.completed };
  }

  centerSteering(currentTime = this.now()) {
    if (this.isFinished() || Math.abs(this.steerDeg) < 1e-6) {
      return { changed: false, steerDeg: this.steerDeg, collided: false, completed: this.completed };
    }
    let changed = false;
    let collided = false;
    let hit = null;
    const sign = this.steerDeg > 0 ? -1 : 1;
    while (Math.abs(this.steerDeg) > 1e-6 && !this.isFinished()) {
      const r = this.steer(sign, currentTime);
      if (r.collided) {
        collided = true;
        hit = r.hit;
        break;
      }
      if (!r.changed) break;
      changed = true;
    }
    return { changed, steerDeg: this.steerDeg, collided, hit, completed: this.completed };
  }

  toggleDirection() {
    if (this.isFinished()) return { changed: false, direction: this.direction };
    this.direction = this.direction >= 0 ? -1 : 1;
    this.lastHit = null;
    return { changed: true, direction: this.direction };
  }

  stepMove(currentTime = this.now()) {
    if (this.isFinished()) {
      return {
        moved: false,
        collided: false,
        directionChanged: false,
        completed: this.completed,
        pose: { ...this.pose },
      };
    }

    if (this.startedAt === null) {
      this.startedAt = currentTime;
    }

    const ds = this.direction * MOVE_STEP_M;
    const result = sweepCarMove(this.pose, this.steerDeg, ds, this.carConfig, this.level);
    const moved = result.fractionMoved > 1e-5;
    let directionChanged = false;

    if (moved) {
      if (this.lastMovedDirection !== null && this.lastMovedDirection !== this.direction) {
        this.directionChanges += 1;
        this.tokens -= 1;
        directionChanged = true;
      }
      this.lastMovedDirection = this.direction;
      this.pose = result.pose;
      this.moveCount += 1;
      const { bodyCenterX } = carMetrics(this.carConfig);
      const center = localToWorld(this.pose, bodyCenterX, 0);
      const prev = this.trail[this.trail.length - 1];
      if (!prev || Math.hypot(center.x - prev.x, center.y - prev.y) >= 0.14) {
        this.trail.push(center);
        if (this.trail.length > 400) this.trail.shift();
      }
    }

    this.lastHit = result.collided ? result.hit : null;

    if (isCarInParkingSpot(this.pose, this.steerDeg, this.carConfig, this.level.spot, this.parkingTolerance)) {
      this.completed = true;
      this.completedAt = currentTime;
      this.lastHit = null;
    }

    return {
      moved,
      collided: result.collided,
      hit: result.hit,
      directionChanged,
      completed: this.completed,
      pose: { ...this.pose },
      tokens: this.tokens,
      directionChanges: this.directionChanges,
      elapsedMs: this.elapsedMs(currentTime),
    };
  }
}
