/**
 * Canonical 16:9 difficulty-tiered level generator for ParkingSkill.
 *
 * Design:
 * - Every arena uses an exact 16:9 aspect ratio (24.0 m x 13.5 m for the default 4.5 m car,
 *   scaling proportionally with custom car length) so static and generated levels display
 *   proportionally on every desktop and mobile screen.
 * - Difficulty level `n = Math.floor((levelNumber - 1) / 10)` advances every 10 puzzles:
 *   - Difficulty 0 (Puzzles 1-10): Classic driving-school parking scenarios.
 *   - Difficulty n >= 1 (Puzzles 10n+1 .. 10n+10): Generated with `n + 1` stretches
 *     (exact `n` direction changes) and at most `n + 3` steering changes per stretch.
 * - Initial token allowance is `n + 1` for difficulty `n`.
 * - Every level stores its exact time-reversible Ackermann `solution`, verified collision-free,
 *   with shortcut-blocking dividers and strictly non-overlapping walls and freehand pillars.
 */

import {
  DEFAULT_CAR_CONFIG,
  MOVE_STEP_M,
  STEER_STEP_DEG,
  advancePose,
  carMetrics,
  maxSteerDeg,
  parkingSpotDimensions,
} from './physics.mjs';
import {
  checkCarCollision,
  computePolygonAABB,
  isCarInParkingSpot,
  makeCornerFilletPolygon,
  makeFreehandPillarPolygon,
  makeRoundedRectPolygon,
  obstaclesOverlap,
} from './geometry.mjs';

export const CANONICAL_BASE_WIDTH = 24.0;
export const CANONICAL_BASE_HEIGHT = 13.5; // Exact 16:9
export const PUZZLES_PER_DIFFICULTY = 10;

export function difficultyForLevel(levelNumber) {
  return Math.max(0, Math.floor((Math.max(1, levelNumber) - 1) / PUZZLES_PER_DIFFICULTY));
}

export function initialTokensForDifficulty(difficulty) {
  return Math.max(0, difficulty) + 1;
}

export function canonicalWorldForCar(carConfig = DEFAULT_CAR_CONFIG) {
  const scale = Math.max(0.85, carConfig.length / 4.5);
  return {
    width: Number((CANONICAL_BASE_WIDTH * scale).toFixed(2)),
    height: Number((CANONICAL_BASE_HEIGHT * scale).toFixed(2)),
    wallThickness: Number((0.45 * scale).toFixed(2)),
    scale,
  };
}

export function createRng(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed() {
  return Math.floor(Math.random() * 0x7fffffff) + 1;
}

function randRange(rng, min, max) {
  return min + rng() * (max - min);
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

export function parkedPoseForSpot(spot, cfg, flipHeading = false) {
  const { bodyCenterX } = carMetrics(cfg);
  const theta = flipHeading ? spot.angle + Math.PI : spot.angle;
  return {
    x: spot.x - bodyCenterX * Math.cos(theta),
    y: spot.y - bodyCenterX * Math.sin(theta),
    theta,
  };
}

function paddedCarConfig(cfg, margin) {
  return {
    ...cfg,
    length: cfg.length + margin * 2,
    width: cfg.width + margin * 2,
    frontOverhang: cfg.frontOverhang + margin,
    rearOverhang: cfg.rearOverhang + margin,
  };
}

function insideWorld(pose, steerDeg, cfg, world, wallThickness) {
  const tempLevel = { world, wallThickness, obstacles: [] };
  return checkCarCollision(pose, steerDeg, cfg, tempLevel) === null;
}

function roundObstacleCoords(obs) {
  if (obs.kind !== 'polygon') return obs;
  const points = obs.points.map((p) => ({
    x: Number(p.x.toFixed(3)),
    y: Number(p.y.toFixed(3)),
  }));
  return {
    ...obs,
    points,
    aabb: computePolygonAABB(points),
  };
}

function obstacleWithinInterior(obs, world, wallThickness, margin = 0.06) {
  const box = obs.aabb || computePolygonAABB(obs.points);
  return (
    box.minX >= wallThickness + margin &&
    box.maxX <= world.width - wallThickness - margin &&
    box.minY >= wallThickness + margin &&
    box.maxY <= world.height - wallThickness - margin
  );
}

function obstacleClearsCorridor(obs, corridor, startPose, spot, cfg, world, padMargin = 0.14) {
  const padded = paddedCarConfig(cfg, padMargin);
  const maxS = maxSteerDeg(cfg);
  const testLevel = { world, wallThickness: 0, obstacles: [obs] };

  const spotPose = parkedPoseForSpot(spot, cfg);
  if (checkCarCollision(spotPose, 0, paddedCarConfig(cfg, 0.22), testLevel)) {
    return false;
  }

  for (const s of [-maxS, 0, maxS]) {
    if (checkCarCollision(startPose, s, padded, testLevel)) return false;
  }

  for (const sample of corridor) {
    if (checkCarCollision(sample.pose, sample.steerDeg, padded, testLevel)) {
      return false;
    }
  }

  return true;
}

/**
 * Carves a guaranteed-solvable outward Ackermann route consisting of:
 * - Exactly `stretchCount = difficulty + 1` stretches (strictly alternating direction between stretches)
 * - Between 1 and `maxSteerChanges = difficulty + 3` distinct steering sub-arcs per stretch.
 */
function carveStretchCorridor(originPose, cfg, world, wallThickness, rng, archetype, difficulty) {
  const maxS = maxSteerDeg(cfg);
  const safeCfg = paddedCarConfig(cfg, 0.16);
  const steerChoices = [];
  // Quantize to 2-degree increments for clean, distinct steering changes during carving (still exact multiple of 0.5 deg).
  for (let s = -maxS; s <= maxS; s += 2) steerChoices.push(s);

  const stretchCount = Math.max(1, difficulty + 1);
  const maxSteeringPerStretch = difficulty + 3;
  const innerW = world.width - wallThickness * 2;
  const innerH = world.height - wallThickness * 2;
  const longSpan = Math.max(innerW, innerH);
  const targetSeparation = Math.max(cfg.length * 2.1, longSpan * 0.58);
  const carveStep = 0.25; // Exact 5x multiple of MOVE_STEP_M = 0.05
  const sampleEvery = Math.max(1, Math.round(0.6 / carveStep));

  let best = null;

  for (let attempt = 0; attempt < 28; attempt++) {
    let pose = { ...originPose };
    const poses = [{ pose: { ...pose }, steerDeg: 0 }];
    const outwardSegments = [];
    let dir = rng() < 0.5 ? 1 : -1;
    let valid = true;

    for (let stIdx = 0; stIdx < stretchCount; stIdx++) {
      // Pick 1..(difficulty+3) steering sub-arcs within this stretch (more arcs on higher difficulty).
      const minSub = stIdx === 0 ? 1 : Math.min(2, maxSteeringPerStretch);
      const maxSub = Math.min(maxSteeringPerStretch, stIdx === 0 ? Math.min(3, maxSteeringPerStretch) : maxSteeringPerStretch);
      const subCount = minSub + Math.floor(rng() * (maxSub - minSub + 1));

      let stretchMoved = false;
      let prevSteer = null;

      for (let sub = 0; sub < subCount; sub++) {
        // Scale sub-arc length cleanly so multi-stretch routes fit comfortably inside 16:9 without bunching.
        const segScale = 1 / Math.sqrt(Math.max(1, (stretchCount * subCount) / 4));
        const segMin = Math.max(1.25, 2.2 * segScale);
        const segMax = Math.max(2.6, 5.2 * segScale);

        const trialCount = stIdx === 0 && sub === 0 ? 3 : 6;
        let chosen = null;

        for (let t = 0; t < trialCount; t++) {
          let candSteer;
          if (stIdx === 0 && sub === 0) {
            if (archetype === 'parallel') {
              candSteer = pick(rng, [-maxS, maxS, -(maxS - 2), maxS - 2]);
            } else {
              candSteer = pick(rng, [-4, 0, 4]);
            }
          } else {
            // Ensure distinct steering angle from previous sub-arc in same stretch.
            for (let guard = 0; guard < 5; guard++) {
              candSteer = pick(rng, steerChoices);
              if (prevSteer === null || Math.abs(candSteer - prevSteer) >= 6) break;
            }
          }

          const segDist = randRange(rng, segMin, segMax);
          const steps = Math.max(3, Math.round(segDist / carveStep));
          let simPose = { ...pose };
          const simPoses = [];
          let movedSteps = 0;

          for (let k = 0; k < steps; k++) {
            const next = advancePose(simPose, candSteer, dir * carveStep, cfg);
            if (!insideWorld(next, candSteer, safeCfg, world, wallThickness + 0.12)) break;
            simPose = next;
            movedSteps++;
            if (k % sampleEvery === 0 || k === steps - 1) {
              simPoses.push({ pose: { ...simPose }, steerDeg: candSteer });
            }
          }
          if (movedSteps * carveStep < 0.5) continue;

          const distFromSpot = Math.hypot(simPose.x - originPose.x, simPose.y - originPose.y);
          // Favor pushing away from the spot on early/final stretches while permitting rich curves in middle stretches.
          const progressScore = distFromSpot + movedSteps * carveStep * 0.4 + rng() * 1.6;
          if (!chosen || progressScore > chosen.progressScore) {
            chosen = {
              simPose,
              simPoses,
              movedSteps,
              movedDist: movedSteps * carveStep,
              candSteer,
              progressScore,
            };
          }
        }

        if (!chosen) {
          if (stIdx === 0 && sub === 0) {
            valid = false;
          }
          break;
        }
        if (stIdx === 0 && sub === 0 && chosen.movedDist < 1.3) {
          valid = false;
          break;
        }

        // Protect full-lock wheel swing at every steering junction.
        poses.push({ pose: { ...pose }, steerDeg: -maxS });
        poses.push({ pose: { ...pose }, steerDeg: maxS });
        pose = chosen.simPose;
        poses.push(...chosen.simPoses);
        outwardSegments.push({
          steerDeg: chosen.candSteer,
          dir,
          steps: chosen.movedSteps * Math.round(carveStep / MOVE_STEP_M),
        });
        prevSteer = chosen.candSteer;
        stretchMoved = true;
      }

      if (!valid || !stretchMoved) {
        valid = false;
        break;
      }

      // Strictly flip direction to start the next stretch!
      dir = -dir;
    }

    if (!valid) continue;

    // Verify start pose has full-lock steering clearance from outer walls.
    if (
      !insideWorld(pose, -maxS, safeCfg, world, wallThickness + 0.1) ||
      !insideWorld(pose, maxS, safeCfg, world, wallThickness + 0.1)
    ) {
      continue;
    }

    const dist = Math.hypot(pose.x - originPose.x, pose.y - originPose.y);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of poses) {
      if (p.pose.x < minX) minX = p.pose.x;
      if (p.pose.x > maxX) maxX = p.pose.x;
      if (p.pose.y < minY) minY = p.pose.y;
      if (p.pose.y > maxY) maxY = p.pose.y;
    }
    const spanBonus = ((maxX - minX) / innerW + (maxY - minY) / innerH) * 4;
    const score = dist + spanBonus;

    if (!best || score > best.score) {
      const solution = outwardSegments
        .slice()
        .reverse()
        .map((s) => ({ steerDeg: s.steerDeg, dir: -s.dir, steps: s.steps }));
      best = { startPose: pose, corridor: poses, solution, dist, score };
    }
    if (dist >= targetSeparation) break;
  }

  return best;
}

function makeSpotForArchetype(archetype, world, wallThickness, spotDims, rng) {
  const pad = wallThickness + 0.4;
  const { width: W, height: H } = world;
  const { length: sl, width: sw } = spotDims;

  const pickEndX = (margin) => {
    const lo = pad + margin;
    const hi = W - pad - margin;
    if (hi <= lo) return W / 2;
    const band = Math.max(0.5, (hi - lo) * 0.28);
    return rng() < 0.5 ? randRange(rng, lo, lo + band) : randRange(rng, hi - band, hi);
  };

  if (archetype === 'parallel') {
    const onTop = rng() < 0.5;
    return {
      x: pickEndX(sl * 0.7),
      y: onTop ? pad + sw / 2 : H - pad - sw / 2,
      angle: 0,
      length: sl,
      width: sw,
    };
  }

  if (archetype === 'perpendicular') {
    const side = pick(rng, ['right', 'left', 'top', 'bottom']);
    if (side === 'top') {
      return { x: pickEndX(sw * 1.1), y: pad + sl / 2, angle: Math.PI / 2, length: sl, width: sw };
    }
    if (side === 'bottom') {
      return { x: pickEndX(sw * 1.1), y: H - pad - sl / 2, angle: -Math.PI / 2, length: sl, width: sw };
    }
    if (side === 'right') {
      return { x: W - pad - sl / 2, y: randRange(rng, pad + sw * 1.1, H - pad - sw * 1.1), angle: 0, length: sl, width: sw };
    }
    return { x: pad + sl / 2, y: randRange(rng, pad + sw * 1.1, H - pad - sw * 1.1), angle: 0, length: sl, width: sw };
  }

  if (archetype === 'angled') {
    const angle = pick(rng, [Math.PI / 4, -Math.PI / 4, Math.PI / 3, -Math.PI / 3]);
    const halfSpanX = (Math.abs(Math.cos(angle)) * sl + Math.abs(Math.sin(angle)) * sw) / 2;
    const halfSpanY = (Math.abs(Math.sin(angle)) * sl + Math.abs(Math.cos(angle)) * sw) / 2;
    return {
      x: pickEndX(halfSpanX + 0.35),
      y: rng() < 0.5 ? pad + halfSpanY + 0.15 : H - pad - halfSpanY - 0.15,
      angle,
      length: sl,
      width: sw,
    };
  }

  // chicane
  const onRight = rng() < 0.5;
  return {
    x: onRight ? W - pad - sl / 2 - 0.2 : pad + sl / 2 + 0.2,
    y: randRange(rng, pad + sw * 0.9, H - pad - sw * 0.9),
    angle: 0,
    length: sl,
    width: sw,
  };
}

function makeBayFlankWalls(spot, rng) {
  const walls = [];
  const cos = Math.cos(spot.angle);
  const sin = Math.sin(spot.angle);
  const gap = 0.22;
  const blockW = randRange(rng, 1.0, 2.0);
  const blockL = spot.length * randRange(rng, 0.72, 0.95);

  for (const side of [-1, 1]) {
    const offsetY = side * (spot.width / 2 + gap + blockW / 2);
    const base = makeRoundedRectPolygon(-blockL / 2, -blockW / 2, blockL, blockW, [
      randRange(rng, 0.12, 0.4),
      randRange(rng, 0.12, 0.4),
      randRange(rng, 0.12, 0.4),
      randRange(rng, 0.12, 0.4),
    ]);
    const cx = spot.x - offsetY * sin;
    const cy = spot.y + offsetY * cos;
    const pts = base.points.map((p) => ({
      x: cx + p.x * cos - p.y * sin,
      y: cy + p.x * sin + p.y * cos,
    }));
    walls.push({ kind: 'polygon', points: pts, aabb: computePolygonAABB(pts) });
  }
  return walls;
}

/**
 * Generates a canonical 16:9 level at the difficulty tier corresponding to `levelNumber`
 * (or explicit `difficulty` override).
 */
export function generateLevel({
  levelNumber = 1,
  difficulty = difficultyForLevel(levelNumber),
  seed = randomSeed(),
  carConfig = DEFAULT_CAR_CONFIG,
}) {
  const rng = createRng(seed);
  const { width, height, wallThickness, scale } = canonicalWorldForCar(carConfig);
  const world = { width, height };
  const spotDims = parkingSpotDimensions(carConfig);
  const archetypes = ['perpendicular', 'parallel', 'angled', 'chicane'];
  const archetype = archetypes[(levelNumber - 1 + Math.floor(rng() * archetypes.length)) % archetypes.length];

  let spot = null;
  let parkedPose = null;
  let carved = null;

  for (let tries = 0; tries < 14; tries++) {
    const tryArchetype = tries < 6 ? archetype : pick(rng, archetypes);
    const candidateSpot = makeSpotForArchetype(tryArchetype, world, wallThickness, spotDims, rng);
    const candidateParked = parkedPoseForSpot(candidateSpot, carConfig, rng() < 0.5);
    const res = carveStretchCorridor(candidateParked, carConfig, world, wallThickness, rng, tryArchetype, Math.max(1, difficulty));
    if (res && !isCarInParkingSpot(res.startPose, 0, carConfig, candidateSpot)) {
      spot = candidateSpot;
      parkedPose = candidateParked;
      carved = res;
      break;
    }
  }

  if (!spot || !carved) {
    spot = {
      x: world.width - wallThickness - spotDims.length / 2 - 0.6,
      y: world.height / 2,
      angle: 0,
      length: spotDims.length,
      width: spotDims.width,
    };
    parkedPose = parkedPoseForSpot(spot, carConfig, false);
    const startPose = {
      x: wallThickness + carConfig.rearOverhang + 1.2,
      y: world.height / 2,
      theta: 0,
    };
    const straightSteps = Math.max(1, Math.round(Math.hypot(parkedPose.x - startPose.x, parkedPose.y - startPose.y) / MOVE_STEP_M));
    carved = {
      startPose,
      corridor: [{ pose: startPose, steerDeg: 0 }, { pose: parkedPose, steerDeg: 0 }],
      solution: [{ steerDeg: 0, dir: 1, steps: straightSteps }],
    };
  }

  // Tighten obstacle padding slightly at higher difficulty tiers while staying comfortably human-playable.
  const padMargin = Math.max(0.11, 0.16 - difficulty * 0.01);
  const obstacles = [];
  const tryAdd = (rawObs, { allowPerimeterTouch = false } = {}) => {
    const obs = roundObstacleCoords(rawObs);
    if (!allowPerimeterTouch && !obstacleWithinInterior(obs, world, wallThickness, 0.08)) {
      return false;
    }
    for (const existing of obstacles) {
      if (obstaclesOverlap(obs, existing, 0.1)) return false;
    }
    if (obstacleClearsCorridor(obs, carved.corridor, carved.startPose, spot, carConfig, world, padMargin)) {
      obstacles.push(obs);
      return true;
    }
    return false;
  };

  // 1. Rounded corner fillets at all 4 perimeter corners.
  const cornerDefs = [
    { key: 'TL', x: wallThickness, y: wallThickness },
    { key: 'TR', x: world.width - wallThickness, y: wallThickness },
    { key: 'BR', x: world.width - wallThickness, y: world.height - wallThickness },
    { key: 'BL', x: wallThickness, y: world.height - wallThickness },
  ];
  for (const c of cornerDefs) {
    tryAdd(makeCornerFilletPolygon(c.x, c.y, randRange(rng, 1.0 * scale, 2.3 * scale), c.key), { allowPerimeterTouch: true });
  }

  // 2. Flanking bay walls beside the parking spot.
  for (const flank of makeBayFlankWalls(spot, rng)) {
    tryAdd(flank);
  }

  // 3. Shortcut-blocking pass: try placing dividing walls/pillars directly across the straight
  //    line-of-sight between startPose and spot so players engage with the curved stretches.
  for (let i = 1; i <= 7; i++) {
    const frac = i / 8;
    const lx = carved.startPose.x + (spot.x - carved.startPose.x) * frac + randRange(rng, -0.6, 0.6);
    const ly = carved.startPose.y + (spot.y - carved.startPose.y) * frac + randRange(rng, -0.6, 0.6);
    const horiz = rng() < 0.5;
    const bw = horiz ? randRange(rng, 2.0 * scale, 3.8 * scale) : randRange(rng, 0.65 * scale, 1.2 * scale);
    const bh = horiz ? randRange(rng, 0.65 * scale, 1.2 * scale) : randRange(rng, 2.0 * scale, 3.8 * scale);
    if (!tryAdd(makeRoundedRectPolygon(lx - bw / 2, ly - bh / 2, bw, bh, randRange(rng, 0.14, 0.35)))) {
      tryAdd(makeFreehandPillarPolygon(lx, ly, randRange(rng, 0.5 * scale, 0.9 * scale), rng));
    }
  }

  // 4. Structural dividing walls with arbitrary rounded corners.
  const targetWalls = Math.min(10, 5 + Math.min(4, difficulty));
  let wallsAdded = 0;
  for (let attempt = 0; attempt < 150 && wallsAdded < targetWalls; attempt++) {
    const horiz = rng() < 0.5;
    const w = horiz ? randRange(rng, 1.6 * scale, 4.4 * scale) : randRange(rng, 0.55 * scale, 1.25 * scale);
    const h = horiz ? randRange(rng, 0.55 * scale, 1.25 * scale) : randRange(rng, 1.6 * scale, 4.4 * scale);
    const x = randRange(rng, wallThickness + 0.15, world.width - wallThickness - w - 0.15);
    const y = randRange(rng, wallThickness + 0.15, world.height - wallThickness - h - 0.15);
    const radii = [
      randRange(rng, 0.08, 0.48),
      randRange(rng, 0.08, 0.48),
      randRange(rng, 0.08, 0.48),
      randRange(rng, 0.08, 0.48),
    ];
    if (tryAdd(makeRoundedRectPolygon(x, y, w, h, radii))) {
      wallsAdded++;
    }
  }

  // 5. Dense freehand organic pillars (primary + smaller filler pass).
  const targetPillars = Math.min(20, 10 + Math.min(8, difficulty * 2));
  let pillarsAdded = 0;
  for (let attempt = 0; attempt < 220 && pillarsAdded < targetPillars; attempt++) {
    const r = randRange(rng, 0.42 * scale, 0.95 * scale);
    const cx = randRange(rng, wallThickness + r + 0.15, world.width - wallThickness - r - 0.15);
    const cy = randRange(rng, wallThickness + r + 0.15, world.height - wallThickness - r - 0.15);
    if (tryAdd(makeFreehandPillarPolygon(cx, cy, r, rng))) {
      pillarsAdded++;
    }
  }
  let smallAdded = 0;
  for (let attempt = 0; attempt < 120 && smallAdded < 6; attempt++) {
    const r = randRange(rng, 0.3 * scale, 0.58 * scale);
    const cx = randRange(rng, wallThickness + r + 0.12, world.width - wallThickness - r - 0.12);
    const cy = randRange(rng, wallThickness + r + 0.12, world.height - wallThickness - r - 0.12);
    if (tryAdd(makeFreehandPillarPolygon(cx, cy, r, rng))) {
      smallAdded++;
    }
  }

  const level = {
    levelNumber,
    difficulty,
    seed,
    archetype,
    tokens: initialTokensForDifficulty(difficulty),
    world,
    wallThickness,
    spot: {
      x: Number(spot.x.toFixed(3)),
      y: Number(spot.y.toFixed(3)),
      angle: Number(spot.angle.toFixed(5)),
      length: Number(spot.length.toFixed(3)),
      width: Number(spot.width.toFixed(3)),
    },
    startPose: {
      x: Number(carved.startPose.x.toFixed(4)),
      y: Number(carved.startPose.y.toFixed(4)),
      theta: Number(carved.startPose.theta.toFixed(5)),
    },
    carConfig: { ...carConfig },
    solution: carved.solution || [],
    obstacles,
  };

  const initialHit = checkCarCollision(level.startPose, 0, carConfig, level);
  if (initialHit && initialHit.obstacleIndex >= 0) {
    level.obstacles.splice(initialHit.obstacleIndex, 1);
  }

  return level;
}
