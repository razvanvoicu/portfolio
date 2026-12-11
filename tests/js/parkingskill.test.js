const { test } = require('node:test');
const assert = require('node:assert/strict');

let modsPromise;
function loadMods() {
  if (!modsPromise) {
    modsPromise = Promise.all([
      import('../../sites/parkingskill/static/physics.mjs'),
      import('../../sites/parkingskill/static/geometry.mjs'),
      import('../../sites/parkingskill/static/generator.mjs'),
      import('../../sites/parkingskill/static/static-levels.mjs'),
      import('../../sites/parkingskill/static/game-state.mjs'),
      import('../../sites/parkingskill/static/storage.mjs'),
      import('../../sites/parkingskill/static/recording.mjs'),
      import('../../sites/parkingskill/static/renderer.mjs'),
    ]).then(([physics, geometry, generator, staticLevels, gameState, storage, recording, renderer]) => ({
      ...physics,
      ...geometry,
      ...generator,
      ...staticLevels,
      ...gameState,
      ...storage,
      ...recording,
      ...renderer,
    }));
  }
  return modsPromise;
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('Ackermann steering makes all four wheel axes strictly concurrent at the ICR', async () => {
  const { DEFAULT_CAR_CONFIG, ackermannState } = await loadMods();
  const pose = { x: 6, y: 5, theta: 0.42 };
  for (const steerDeg of [-32, -16, -4, 4, 20, 36]) {
    const state = ackermannState(pose, steerDeg, DEFAULT_CAR_CONFIG);
    assert.equal(state.straight, false);
    assert.ok(state.icrWorld);

    for (const w of state.wheels) {
      const rx = state.icrWorld.x - w.world.x;
      const ry = state.icrWorld.y - w.world.y;
      const dot = rx * Math.cos(w.worldAngle) + ry * Math.sin(w.worldAngle);
      assert.ok(Math.abs(dot) < 1e-9, `Wheel ${w.id} axis missed ICR: dot=${dot}`);
    }

    const fl = state.wheels.find((w) => w.id === 'FL');
    const fr = state.wheels.find((w) => w.id === 'FR');
    if (steerDeg > 0) {
      assert.ok(fr.angle > fl.angle && fl.angle > 0);
    } else {
      assert.ok(fl.angle < fr.angle && fr.angle < 0);
    }
  }
});

test('advancePose traces exact reversible circular arcs around the ICR', async () => {
  const { DEFAULT_CAR_CONFIG, ackermannState, advancePose } = await loadMods();
  const start = { x: 4, y: 7, theta: -0.3 };
  const steerDeg = 24;
  const state0 = ackermannState(start, steerDeg, DEFAULT_CAR_CONFIG);

  const forward = advancePose(start, steerDeg, 1.2, DEFAULT_CAR_CONFIG);
  const state1 = ackermannState(forward, steerDeg, DEFAULT_CAR_CONFIG);

  assert.ok(Math.hypot(state0.icrWorld.x - state1.icrWorld.x, state0.icrWorld.y - state1.icrWorld.y) < 1e-9);

  const back = advancePose(forward, steerDeg, -1.2, DEFAULT_CAR_CONFIG);
  assert.ok(Math.hypot(back.x - start.x, back.y - start.y) < 1e-9);
  assert.ok(Math.abs(back.theta - start.theta) < 1e-9);
});

test('angled front wheel protrudes beyond car body and collides with obstacle on its own', async () => {
  const { DEFAULT_CAR_CONFIG, sanitizeCarConfig, carMetrics, makeRoundedRectPolygon, checkCarCollision } = await loadMods();
  const cfg = sanitizeCarConfig({ ...DEFAULT_CAR_CONFIG, wheelDiameter: 0.9, wheelWidth: 0.24 });
  const { wheelbase, halfWidth } = carMetrics(cfg);
  const pose = { x: 5, y: 5, theta: 0 };

  const block = makeRoundedRectPolygon(5 + wheelbase - 0.15, 5 + halfWidth + 0.06, 0.5, 0.5, 0.02);
  const level = { world: { width: 20, height: 15 }, wallThickness: 0.5, obstacles: [block] };

  assert.equal(checkCarCollision(pose, 0, cfg, level), null);

  const hit = checkCarCollision(pose, -32, cfg, level);
  assert.ok(hit, 'Expected protruding angled wheel to hit adjacent obstacle');
  assert.equal(hit.partId, 'FR');
});

test('extremeTrajectories computes valid nearest and furthest radii around ICR', async () => {
  const { DEFAULT_CAR_CONFIG, ackermannState, extremeTrajectories } = await loadMods();
  const pose = { x: 8, y: 6, theta: 0.1 };
  const ext = extremeTrajectories(pose, 28, 1, DEFAULT_CAR_CONFIG);
  assert.equal(ext.straight, false);
  assert.ok(ext.nearest.radius > 0);
  assert.ok(ext.furthest.radius > ext.nearest.radius);

  const state = ackermannState(pose, 28, DEFAULT_CAR_CONFIG);
  for (const w of state.wheels) {
    assert.ok(w.radius >= ext.nearest.radius - 1e-6);
    assert.ok(w.radius <= ext.furthest.radius + 1e-6);
  }
});

test('isCarInParkingSpot checks full body and wheel containment', async () => {
  const { DEFAULT_CAR_CONFIG, carMetrics, parkingSpotDimensions, isCarInParkingSpot } = await loadMods();
  const cfg = DEFAULT_CAR_CONFIG;
  const dims = parkingSpotDimensions(cfg);
  const { bodyCenterX } = carMetrics(cfg);
  const spot = { x: 10, y: 8, angle: 0.35, length: dims.length, width: dims.width };

  const centeredPose = {
    x: spot.x - bodyCenterX * Math.cos(spot.angle),
    y: spot.y - bodyCenterX * Math.sin(spot.angle),
    theta: spot.angle,
  };
  assert.equal(isCarInParkingSpot(centeredPose, 0, cfg, spot), true);

  const reversedPose = {
    x: spot.x - bodyCenterX * Math.cos(spot.angle + Math.PI),
    y: spot.y - bodyCenterX * Math.sin(spot.angle + Math.PI),
    theta: spot.angle + Math.PI,
  };
  assert.equal(isCarInParkingSpot(reversedPose, 0, cfg, spot), true);

  const outsidePose = {
    ...centeredPose,
    x: centeredPose.x + 0.4 * Math.cos(spot.angle),
    y: centeredPose.y + 0.4 * Math.sin(spot.angle),
  };
  assert.equal(isCarInParkingSpot(outsidePose, 0, cfg, spot), false);
});

test('generateLevel produces valid, canonical 16:9 collision-free levels across seeds, difficulties, and car configs', async () => {
  const { DEFAULT_CAR_CONFIG, sanitizeCarConfig, generateLevel, checkCarCollision, isCarInParkingSpot, difficultyForLevel } = await loadMods();
  const configs = [
    DEFAULT_CAR_CONFIG,
    sanitizeCarConfig({ length: 3.4, width: 1.55, frontOverhang: 0.65, rearOverhang: 0.65, wheelDiameter: 0.56, wheelWidth: 0.2 }),
    sanitizeCarConfig({ length: 5.4, width: 2.1, frontOverhang: 1.05, rearOverhang: 1.15, wheelDiameter: 0.78, wheelWidth: 0.28 }),
  ];

  for (const cfg of configs) {
    for (const lvlNum of [11, 21, 31]) {
      const diff = difficultyForLevel(lvlNum);
      const level = generateLevel({ levelNumber: lvlNum, seed: lvlNum * 37, carConfig: cfg });
      assert.equal(level.difficulty, diff);
      assert.equal(level.tokens, diff + 1);
      assert.ok(Math.abs(level.world.width / level.world.height - 16 / 9) < 0.01);
      assert.equal(checkCarCollision(level.startPose, 0, cfg, level), null);
      assert.equal(isCarInParkingSpot(level.startPose, 0, cfg, level.spot), false);
      assert.ok(Math.abs(level.spot.length - cfg.length * 1.1) < 0.01);
      assert.ok(Math.abs(level.spot.width - cfg.width * 1.1) < 0.01);
      assert.ok(level.obstacles.length >= 6);
    }
  }
});

test('GameState does not penalize successive direction toggles, allows negative tokens, and locks car config after move 1', async () => {
  const { DEFAULT_CAR_CONFIG, GameState } = await loadMods();
  let fakeNow = 1000;
  const level = {
    levelNumber: 1,
    seed: 1,
    archetype: 'test',
    tokens: 2,
    world: { width: 25, height: 15 },
    wallThickness: 0.5,
    spot: { x: 20, y: 7.5, angle: 0, length: 5, width: 2.1 },
    startPose: { x: 6, y: 7.5, theta: 0 },
    obstacles: [],
  };
  const game = new GameState({ level, carConfig: DEFAULT_CAR_CONFIG, now: () => fakeNow });

  assert.equal(game.canEditCarConfig(), true);

  game.toggleDirection();
  game.toggleDirection();
  game.toggleDirection();
  assert.equal(game.tokens, 2);
  assert.equal(game.directionChanges, 0);

  fakeNow = 2000;
  const m1 = game.stepMove();
  assert.equal(m1.moved, true);
  assert.equal(game.tokens, 2);
  assert.equal(game.directionChanges, 0);
  assert.equal(game.canEditCarConfig(), false);

  game.toggleDirection();
  game.toggleDirection();
  fakeNow = 2500;
  game.stepMove();
  assert.equal(game.tokens, 2);
  assert.equal(game.directionChanges, 0);

  for (let i = 1; i <= 3; i++) {
    game.toggleDirection();
    fakeNow += 500;
    const res = game.stepMove();
    assert.equal(res.directionChanged, true);
    assert.equal(game.directionChanges, i);
    assert.equal(game.tokens, 2 - i);
  }
  assert.equal(game.tokens, -1);
});

test('sweepCarMove stops flush against obstacles without penetrating', async () => {
  const { DEFAULT_CAR_CONFIG, makeRoundedRectPolygon, sweepCarMove, checkCarCollision } = await loadMods();
  const wall = makeRoundedRectPolygon(10, 4, 1, 7, 0.1);
  const level = {
    world: { width: 20, height: 15 },
    wallThickness: 0.5,
    obstacles: [wall],
  };
  let pose = { x: 6, y: 7.5, theta: 0 };
  const step1 = sweepCarMove(pose, 0, 0.36, DEFAULT_CAR_CONFIG, level);
  assert.equal(step1.collided, false);
  pose = step1.pose;

  const step2 = sweepCarMove(pose, 0, 0.36, DEFAULT_CAR_CONFIG, level);
  assert.equal(step2.collided, true);
  assert.ok(step2.fractionMoved > 0 && step2.fractionMoved < 1);
  assert.equal(checkCarCollision(step2.pose, 0, DEFAULT_CAR_CONFIG, level), null);
});

test('isBetterPerformance prioritizes fewer direction changes, then shorter time', async () => {
  const { isBetterPerformance } = await loadMods();
  assert.equal(isBetterPerformance({ directionChanges: 2, elapsedMs: 50000 }, null), true);
  assert.equal(isBetterPerformance({ directionChanges: 1, elapsedMs: 90000 }, { directionChanges: 2, elapsedMs: 5000 }), true);
  assert.equal(isBetterPerformance({ directionChanges: 2, elapsedMs: 4000 }, { directionChanges: 1, elapsedMs: 90000 }), false);
  assert.equal(isBetterPerformance({ directionChanges: 2, elapsedMs: 4000 }, { directionChanges: 2, elapsedMs: 5000 }), true);
  assert.equal(isBetterPerformance({ directionChanges: 2, elapsedMs: 6000 }, { directionChanges: 2, elapsedMs: 5000 }), false);
});

test('MoveRecorder validates password, stashes non-empty sessions on pagehide, and uploads pending chunks', async () => {
  const { DEFAULT_CAR_CONFIG, generateLevel, MoveRecorder } = await loadMods();
  const storage = makeMemoryStorage();
  const requests = [];
  const recorder = new MoveRecorder({
    storage,
    request: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return { ok: true, status: 200 };
    },
  });

  await recorder.enable('secret123');
  assert.equal(recorder.enabled, true);
  assert.equal(requests[0].url, '/api/parkingskill/validate');

  const level = generateLevel({ levelNumber: 1, seed: 77, carConfig: DEFAULT_CAR_CONFIG });
  recorder.startSession({ level, carConfig: DEFAULT_CAR_CONFIG, startedAt: 1700000000000 });
  assert.equal(recorder.stash(1700000001000), false);
  assert.equal(recorder.pending.length, 0);

  recorder.startSession({ level, carConfig: DEFAULT_CAR_CONFIG, startedAt: 1700000002000 });
  recorder.recordMove({
    timestamp: 1700000002500,
    action: 'move',
    direction: 1,
    steerDeg: 0,
    pose: level.startPose,
    moved: true,
    collided: false,
    tokens: 5,
    directionChanges: 0,
  });

  assert.equal(recorder.stash(1700000003000, { completed: false, directionChanges: 0, tokensRemaining: 5, elapsedMs: 500 }), true);
  assert.equal(recorder.pending.length, 1);

  await recorder.savePending();
  assert.equal(recorder.pending.length, 0);
  assert.equal(requests[1].url, '/api/parkingskill/sessions');
  assert.equal(requests[1].body.moveCount, 1);
});

test('straightening an angled front wheel inside the parking spot completes the level immediately', async () => {
  const { DEFAULT_CAR_CONFIG, carMetrics, parkingSpotDimensions, GameState, isCarInParkingSpot } = await loadMods();
  const cfg = { ...DEFAULT_CAR_CONFIG, wheelDiameter: 0.85 };
  const dims = parkingSpotDimensions(cfg);
  const { bodyCenterX } = carMetrics(cfg);
  const spot = { x: 10, y: 7.5, angle: 0, length: dims.length, width: dims.width };
  // Place car near the top edge of the spot so body fits inside, but a sharp right steer pokes FL wheel outside.
  const pose = { x: spot.x - bodyCenterX, y: spot.y - (dims.width - cfg.width) / 2 + 0.01, theta: 0 };

  assert.equal(isCarInParkingSpot(pose, 0, cfg, spot), true);
  assert.equal(isCarInParkingSpot(pose, -30, cfg, spot), false);

  const level = {
    levelNumber: 1,
    seed: 9,
    archetype: 'test',
    tokens: 5,
    world: { width: 22, height: 15 },
    wallThickness: 0.5,
    spot,
    startPose: pose,
    obstacles: [],
  };
  let now = 5000;
  const game = new GameState({ level, carConfig: cfg, parkingTolerance: 0, now: () => now });
  game.steerDeg = -30;
  game.startedAt = 1000;

  let res = { completed: false };
  while (game.steerDeg < 0 && !res.completed) {
    now += 100;
    res = game.steer(1);
  }
  assert.equal(res.completed, true);
  assert.equal(game.completed, true);
});

test('isCarInParkingSpot expands spot dimensions by configured parking tolerance', async () => {
  const { DEFAULT_CAR_CONFIG, carMetrics, parkingSpotDimensions, isCarInParkingSpot } = await loadMods();
  const cfg = DEFAULT_CAR_CONFIG;
  const dims = parkingSpotDimensions(cfg);
  const { bodyCenterX } = carMetrics(cfg);
  const spot = { x: 10, y: 7.5, angle: 0, length: dims.length, width: dims.width };

  // Shift car sideways so it extends 3 cm past the nominal parking spot width on one side.
  const nominalHalfMargin = (dims.width - cfg.width) / 2;
  const pose = { x: spot.x - bodyCenterX, y: spot.y + nominalHalfMargin + 0.03, theta: 0 };

  assert.equal(isCarInParkingSpot(pose, 0, cfg, spot, 0), false);
  // Adding 0.04 m total width tolerance gives +0.02 m per side -> still outside by 1 cm.
  assert.equal(isCarInParkingSpot(pose, 0, cfg, spot, 0.04), false);
  // Adding 0.08 m total width tolerance gives +0.04 m per side -> now inside.
  assert.equal(isCarInParkingSpot(pose, 0, cfg, spot, 0.08), true);
});

test('generated levels have strictly non-overlapping obstacles and canonical 16:9 world', async () => {
  const { DEFAULT_CAR_CONFIG, generateLevel, obstaclesOverlap } = await loadMods();
  for (const [lvlNum, seed] of [[11, 11], [21, 22], [31, 33], [41, 44]]) {
    const level = generateLevel({ levelNumber: lvlNum, seed, carConfig: DEFAULT_CAR_CONFIG });
    const worldAspect = level.world.width / level.world.height;
    assert.ok(Math.abs(worldAspect - 16 / 9) < 0.01, `Expected 16:9 aspect, got ${worldAspect}`);
    for (let i = 0; i < level.obstacles.length; i++) {
      for (let j = i + 1; j < level.obstacles.length; j++) {
        assert.equal(
          obstaclesOverlap(level.obstacles[i], level.obstacles[j], 0.01),
          false,
          `Obstacles ${i} and ${j} overlapped for seed ${seed}`
        );
      }
    }
  }
});

test('all 50 static levels are valid 16:9, non-overlapping, have tokens = n+1, and solve with zero collisions', async () => {
  const {
    STATIC_LEVEL_COUNT,
    getStaticLevel,
    DEFAULT_CAR_CONFIG,
    difficultyForLevel,
    obstaclesOverlap,
    GameState,
  } = await loadMods();

  assert.equal(STATIC_LEVEL_COUNT, 50);
  for (let n = 1; n <= 50; n++) {
    const lvl = getStaticLevel(n);
    assert.ok(lvl, `Missing static level ${n}`);
    const diff = difficultyForLevel(n);
    assert.equal(lvl.difficulty, diff);
    assert.equal(lvl.tokens, diff + 1);
    assert.ok(Math.abs(lvl.world.width / lvl.world.height - 16 / 9) < 0.005);

    for (let i = 0; i < lvl.obstacles.length; i++) {
      for (let j = i + 1; j < lvl.obstacles.length; j++) {
        assert.equal(obstaclesOverlap(lvl.obstacles[i], lvl.obstacles[j], 0.03), false, `Overlap in static level ${n}`);
      }
    }

    const g = new GameState({ level: lvl, carConfig: DEFAULT_CAR_CONFIG, parkingTolerance: 0 });
    for (const seg of lvl.solution) {
      while (Math.abs(g.steerDeg - seg.steerDeg) > 1e-6 && !g.completed) {
        const r = g.steer(g.steerDeg < seg.steerDeg ? 1 : -1);
        assert.equal(r.collided, false, `Steer collision on static level ${n}`);
      }
      if (g.completed) break;
      if (g.direction !== seg.dir) g.toggleDirection();
      for (let k = 0; k < seg.steps && !g.completed; k++) {
        const r = g.stepMove();
        assert.equal(r.collided, false, `Move collision on static level ${n}`);
      }
      if (g.completed) break;
    }
    while (!g.completed && Math.abs(g.steerDeg) > 1e-6) {
      g.steer(g.steerDeg > 0 ? -1 : 1);
    }
    assert.equal(g.completed, true, `Static level ${n} did not complete`);
    assert.ok(g.directionChanges <= lvl.tokens, `Static level ${n} exceeded token budget`);
  }
});

test('findFirstCollisionAlongArc, getParkingAlignmentHint, and centerSteering work accurately', async () => {
  const {
    DEFAULT_CAR_CONFIG,
    carMetrics,
    parkingSpotDimensions,
    makeRoundedRectPolygon,
    findFirstCollisionAlongArc,
    getParkingAlignmentHint,
    GameState,
  } = await loadMods();

  const wall = makeRoundedRectPolygon(12, 4, 1, 6, 0.1);
  const level = {
    levelNumber: 1,
    difficulty: 0,
    seed: 1,
    tokens: 1,
    world: { width: 24, height: 13.5 },
    wallThickness: 0.45,
    spot: { x: 18, y: 6.75, angle: 0, ...parkingSpotDimensions(DEFAULT_CAR_CONFIG) },
    startPose: { x: 6, y: 6.75, theta: 0 },
    obstacles: [wall],
  };

  // Front bumper at 6 + 2.7 + 0.85 = 9.55, wall at x=12 -> first collision around 2.45 m
  const preview = findFirstCollisionAlongArc(level.startPose, 0, 1, DEFAULT_CAR_CONFIG, level, 10);
  assert.equal(preview.hit, true);
  assert.ok(Math.abs(preview.distance - 2.45) < 0.08, `Expected ~2.45 m, got ${preview.distance}`);
  assert.ok(preview.contactPoint);

  // Parking alignment hint highlights protruding angled front wheel, and centerSteering completes level!
  const { bodyCenterX } = carMetrics(DEFAULT_CAR_CONFIG);
  const parkedPose = { x: level.spot.x - bodyCenterX, y: level.spot.y, theta: 0 };
  const hint = getParkingAlignmentHint(parkedPose, 34, DEFAULT_CAR_CONFIG, level.spot, 0);
  assert.equal(hint.nearSpot, true);
  assert.ok(hint.protrudingParts.includes('FR') || hint.protrudingParts.includes('FL'));

  // Centering outside the bay reaches exact 0 deg
  const gOut = new GameState({ level, carConfig: DEFAULT_CAR_CONFIG, parkingTolerance: 0 });
  gOut.steerDeg = -28;
  assert.equal(gOut.centerSteering().steerDeg, 0);

  // Centering inside the bay completes as soon as the protruding wheel clears the border
  const g = new GameState({ level: { ...level, startPose: parkedPose }, carConfig: DEFAULT_CAR_CONFIG, parkingTolerance: 0 });
  g.steerDeg = 34;
  const res = g.centerSteering();
  assert.equal(res.completed, true);
  assert.ok(Math.abs(res.steerDeg) < 34);
});

test('levels and completed state persist in localStorage without regeneration', async () => {
  const {
    DEFAULT_CAR_CONFIG,
    generateLevel,
    saveStoredLevel,
    loadStoredLevel,
    markStoredLevelCompleted,
    GameState,
  } = await loadMods();

  const storage = makeMemoryStorage();
  const level = generateLevel({
    levelNumber: 12,
    seed: 555,
    carConfig: DEFAULT_CAR_CONFIG,
  });
  saveStoredLevel(level, storage);

  const game = new GameState({ level, carConfig: DEFAULT_CAR_CONFIG });
  game.pose = { x: level.spot.x, y: level.spot.y, theta: level.spot.angle };
  game.completed = true;
  game.tokens = 1;
  game.directionChanges = 1;
  const completedSnap = game.exportSnapshot();
  markStoredLevelCompleted(12, completedSnap, storage);

  const reloaded = loadStoredLevel(12, storage);
  assert.ok(reloaded);
  assert.equal(reloaded.completed, true);
  assert.equal(reloaded.obstacles.length, level.obstacles.length);
  assert.deepEqual(reloaded.obstacles[0].points, level.obstacles[0].points);
  assert.equal(reloaded.completedState.directionChanges, 1);

  const restoredGame = new GameState({ level: reloaded, carConfig: reloaded.carConfig });
  restoredGame.restoreSnapshot(reloaded.completedState);
  assert.equal(restoredGame.completed, true);
  assert.equal(restoredGame.tokens, 1);
});

test('generated level solution solves levels cleanly with zero collisions and Revealed status is tracked separately from Completed', async () => {
  const {
    DEFAULT_CAR_CONFIG,
    generateLevel,
    GameState,
    saveStoredLevel,
    loadStoredLevel,
    markStoredLevelRevealed,
    markStoredLevelCompleted,
  } = await loadMods();

  const storage = makeMemoryStorage();
  for (const [lvlNum, seed] of [[11, 131], [21, 262], [31, 393]]) {
    const level = generateLevel({
      levelNumber: lvlNum,
      seed,
      carConfig: DEFAULT_CAR_CONFIG,
    });
    assert.ok(Array.isArray(level.solution) && level.solution.length > 0);
    const g = new GameState({ level, carConfig: DEFAULT_CAR_CONFIG, parkingTolerance: 0 });

    let hits = 0;
    for (const seg of level.solution) {
      while (Math.abs(g.steerDeg - seg.steerDeg) > 1e-6 && !g.completed) {
        const r = g.steer(g.steerDeg < seg.steerDeg ? 1 : -1);
        if (r.collided) hits++;
      }
      if (g.completed) break;
      if (g.direction !== seg.dir) g.toggleDirection();
      for (let k = 0; k < seg.steps && !g.completed; k++) {
        const r = g.stepMove();
        if (r.collided) hits++;
      }
      if (g.completed) break;
    }
    while (!g.completed && Math.abs(g.steerDeg) > 1e-6) {
      g.steer(g.steerDeg > 0 ? -1 : 1);
    }

    assert.equal(hits, 0, `Expected zero collisions for seed ${seed}`);
    assert.equal(g.completed, true, `Expected solution to park cleanly for seed ${seed}`);
    assert.ok(g.directionChanges <= level.tokens);
  }

  // Verify Revealed vs Completed storage lifecycle
  const lvl = generateLevel({ levelNumber: 3, seed: 777, carConfig: DEFAULT_CAR_CONFIG });
  saveStoredLevel(lvl, storage);
  const g = new GameState({ level: lvl, carConfig: DEFAULT_CAR_CONFIG });
  g.revealed = true;
  markStoredLevelRevealed(3, g.exportSnapshot(), storage);

  const afterReveal = loadStoredLevel(3, storage);
  assert.equal(afterReveal.revealed, true);
  assert.equal(afterReveal.completed, false);

  // Manual completion upgrades Revealed -> Completed, and subsequent Solve preserves Completed
  markStoredLevelCompleted(3, { ...g.exportSnapshot(), completed: true, revealed: false }, storage);
  const afterComplete = loadStoredLevel(3, storage);
  assert.equal(afterComplete.completed, true);
  assert.equal(afterComplete.revealed, false);

  markStoredLevelRevealed(3, g.exportSnapshot(), storage);
  const preserved = loadStoredLevel(3, storage);
  assert.equal(preserved.completed, true);
  assert.equal(preserved.revealed, false);
});

test('clearAllSavedData wipes levels, session, and performance while preserving carConfig and uiPrefs', async () => {
  const {
    DEFAULT_CAR_CONFIG,
    getStaticLevel,
    saveCarConfig,
    loadCarConfig,
    saveUiPrefs,
    loadUiPrefs,
    saveStoredLevel,
    loadStoredLevel,
    loadSessionState,
    saveSessionState,
    markStoredLevelCompleted,
    recordLevelPerformance,
    loadPerformanceMap,
    clearAllSavedData,
  } = await loadMods();

  const storage = makeMemoryStorage();
  saveCarConfig({ ...DEFAULT_CAR_CONFIG, length: 4.8 }, storage);
  saveUiPrefs({ theme: 'dark', showTrail: false, soundEnabled: true }, storage);

  const lvl1 = getStaticLevel(1);
  saveStoredLevel(lvl1, storage);
  markStoredLevelCompleted(1, { pose: lvl1.startPose, completed: true }, storage);
  saveSessionState({ highestLevelNumber: 3, activeLevelNumber: 2, activeSnapshot: null, frontierSnapshot: null }, storage);
  recordLevelPerformance({ level: lvl1, directionChanges: 1, tokensRemaining: 0, elapsedMs: 12000, carConfig: DEFAULT_CAR_CONFIG }, storage);

  clearAllSavedData(storage);

  assert.equal(loadStoredLevel(1, storage), null);
  assert.equal(loadSessionState(storage).highestLevelNumber, 1);
  assert.deepEqual(loadPerformanceMap(storage), {});
  assert.equal(loadCarConfig(storage).length, 4.8);
  assert.equal(loadUiPrefs(storage).theme, 'dark');
});

test('spotLabelRotation keeps PARK HERE strictly upright in both landscape and portrait across all 50 static levels', async () => {
  const { STATIC_LEVEL_COUNT, getStaticLevel, spotLabelRotation } = await loadMods();

  const checkAngle = (spotAngle, rotated, label) => {
    const flip = spotLabelRotation(spotAngle, rotated);
    const finalScreen = spotAngle + (rotated ? Math.PI / 2 : 0) + flip;
    const norm = Math.atan2(Math.sin(finalScreen), Math.cos(finalScreen));
    assert.ok(
      norm >= -Math.PI / 2 - 2e-3 && norm < Math.PI / 2 - 1e-4,
      `${label} (rotated=${rotated}): expected upright angle in [-pi/2, pi/2), got ${(norm * 180 / Math.PI).toFixed(2)} deg`
    );
  };

  for (let i = 1; i <= STATIC_LEVEL_COUNT; i++) {
    const lvl = getStaticLevel(i);
    checkAngle(lvl.spot.angle, false, `Level ${i}`);
    checkAngle(lvl.spot.angle, true, `Level ${i}`);
  }
  for (const a of [0, Math.PI, -Math.PI, Math.PI / 2, -Math.PI / 2, 1.5708, -1.5708, (3 * Math.PI) / 4, -(3 * Math.PI) / 4]) {
    checkAngle(a, false, `Angle ${a}`);
    checkAngle(a, true, `Angle ${a}`);
  }
});

test('touch gesture helpers handle car hit-testing, orientation-aware steering drag, and grabbed-point single-direction car drag', async () => {
  const {
    DEFAULT_CAR_CONFIG,
    MOVE_STEP_M,
    advancePose,
    localToWorld,
    computeViewport,
    screenToWorld,
    isPointInCarContour,
    computeSteerDragDelta,
    computeGrabDragMeters,
  } = await loadMods();

  const world = { width: 24, height: 13.5 };
  const vpLand = computeViewport(1280, 720, world);
  const vpPort = computeViewport(390, 780, world);
  assert.equal(vpLand.rotated, false);
  assert.equal(vpPort.rotated, true);

  // Car hit-testing inside vs outside contour
  const poseCenter = { x: 10, y: 6, theta: 0 };
  assert.equal(isPointInCarContour(11.2, 6.0, poseCenter, DEFAULT_CAR_CONFIG), true);
  assert.equal(isPointInCarContour(2.0, 2.0, poseCenter, DEFAULT_CAR_CONFIG), false);

  // Screen-to-world round-trip in portrait-rotated viewport
  const pWorld = screenToWorld(vpPort.offsetX + (world.height - 6) * vpPort.scale, vpPort.offsetY + 10 * vpPort.scale, vpPort);
  assert.ok(Math.abs(pWorld.x - 10) < 1e-6);
  assert.ok(Math.abs(pWorld.y - 6) < 1e-6);

  // Steering drag: car facing UP on landscape screen (theta = -pi/2) -> drag RIGHT steers RIGHT (+), drag LEFT steers LEFT (-)
  const poseUp = { x: 10, y: 6, theta: -Math.PI / 2 };
  assert.ok(computeSteerDragDelta(30, 0, poseUp, vpLand) > 29);
  assert.ok(computeSteerDragDelta(-30, 0, poseUp, vpLand) < -29);

  // Steering drag: car UPSIDE-DOWN on landscape screen (theta = +pi/2) -> drag LEFT steers RIGHT (+) so trajectory follows drag!
  const poseDown = { x: 10, y: 6, theta: Math.PI / 2 };
  assert.ok(computeSteerDragDelta(-30, 0, poseDown, vpLand) > 29);
  assert.ok(computeSteerDragDelta(30, 0, poseDown, vpLand) < -29);

  // Steering drag on portrait phone: Level 1 car (theta = 0) is rotated 90 deg CW -> faces DOWN (upside-down on phone!)
  assert.ok(computeSteerDragDelta(-30, 0, poseCenter, vpPort) > 29);
  assert.ok(computeSteerDragDelta(30, 0, poseCenter, vpPort) < -29);

  // Grabbed-point drag along straight path: FWD advances right, ignores left; REV advances left, ignores right
  const grabHood = { x: 2.5, y: 0 };
  const fwdRight = computeGrabDragMeters(50, 0, grabHood, poseCenter, 0, 1, DEFAULT_CAR_CONFIG, vpLand);
  const fwdLeft = computeGrabDragMeters(-50, 0, grabHood, poseCenter, 0, 1, DEFAULT_CAR_CONFIG, vpLand);
  assert.ok(fwdRight.alongMeters > 0.5 && fwdLeft.alongMeters < -0.5);

  const revLeft = computeGrabDragMeters(-50, 0, grabHood, poseCenter, 0, -1, DEFAULT_CAR_CONFIG, vpLand);
  const revRight = computeGrabDragMeters(50, 0, grabHood, poseCenter, 0, -1, DEFAULT_CAR_CONFIG, vpLand);
  assert.ok(revLeft.alongMeters > 0.5 && revRight.alongMeters < -0.5);

  // Curved full-lock drag: dragging the hood incrementally along a 30-deg turn tracks 1:1 without stopping mid-drag
  let curPose = { ...poseCenter };
  let prevPt = localToWorld(curPose, grabHood.x, grabHood.y);
  let accum = 0;
  let totalSteps = 0;
  for (let i = 1; i <= 30; i++) {
    const idealPose = advancePose(poseCenter, 30, i * MOVE_STEP_M, DEFAULT_CAR_CONFIG);
    const idealPt = localToWorld(idealPose, grabHood.x, grabHood.y);
    const dxScr = (idealPt.x - prevPt.x) * vpLand.scale;
    const dyScr = (idealPt.y - prevPt.y) * vpLand.scale;
    prevPt = idealPt;
    const { alongMeters, stepMeters } = computeGrabDragMeters(dxScr, dyScr, grabHood, curPose, 30, 1, DEFAULT_CAR_CONFIG, vpLand);
    if (alongMeters > 0) accum += alongMeters;
    while (accum >= stepMeters) {
      accum -= stepMeters;
      curPose = advancePose(curPose, 30, MOVE_STEP_M, DEFAULT_CAR_CONFIG);
      totalSteps++;
    }
  }
  assert.ok(totalSteps >= 29 && totalSteps <= 31, `Expected ~30 curved steps, got ${totalSteps}`);
});

test('OutsideTapRecognizer disambiguates double-tap (direction) and triple-tap (straighten) cleanly', async () => {
  const { OutsideTapRecognizer } = await loadMods();
  let doubleCount = 0;
  let tripleCount = 0;
  let scheduled = [];
  let nextId = 1;

  const rec = new OutsideTapRecognizer({
    tapWindowMs: 300,
    maxDistancePx: 50,
    onDoubleTap: () => { doubleCount += 1; },
    onTripleTap: () => { tripleCount += 1; },
    schedule: (fn, ms) => {
      const id = nextId++;
      scheduled.push({ id, fn, ms, canceled: false });
      return id;
    },
    cancelSchedule: (id) => {
      const item = scheduled.find((s) => s.id === id);
      if (item) item.canceled = true;
    },
  });

  const firePending = () => {
    const active = scheduled.filter((s) => !s.canceled);
    scheduled = [];
    for (const item of active) item.fn();
  };

  // Single tap -> nothing fires after window expires
  assert.equal(rec.registerTap(100, 100, 1000), 'single');
  firePending();
  assert.equal(doubleCount, 0);
  assert.equal(tripleCount, 0);

  // Double tap -> toggles direction once window completes
  assert.equal(rec.registerTap(100, 100, 2000), 'single');
  assert.equal(rec.registerTap(110, 105, 2150), 'pending-double');
  assert.equal(doubleCount, 0);
  firePending();
  assert.equal(doubleCount, 1);
  assert.equal(tripleCount, 0);

  // Triple tap -> straightens wheels immediately WITHOUT firing double-tap
  assert.equal(rec.registerTap(200, 200, 3000), 'single');
  assert.equal(rec.registerTap(205, 202, 3120), 'pending-double');
  assert.equal(rec.registerTap(208, 198, 3250), 'triple');
  assert.equal(tripleCount, 1);
  assert.equal(doubleCount, 1);
  firePending();
  assert.equal(doubleCount, 1);

  // Double tap followed immediately by car grab -> flushPendingDoubleTap commits direction right away
  assert.equal(rec.registerTap(300, 300, 4000), 'single');
  assert.equal(rec.registerTap(305, 300, 4100), 'pending-double');
  assert.equal(rec.flushPendingDoubleTap(), true);
  assert.equal(doubleCount, 2);
  firePending();
  assert.equal(doubleCount, 2);

  // Taps too far apart do not combine into a double tap
  assert.equal(rec.registerTap(50, 50, 5000), 'single');
  assert.equal(rec.registerTap(250, 250, 5100), 'single');
  firePending();
  assert.equal(doubleCount, 2);
  assert.equal(tripleCount, 1);
});

test('UI preferences default to showing lower buttons and persist hideControls', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { DEFAULT_UI_PREFS, loadUiPrefs, saveUiPrefs } = await loadMods();
  const storage = makeMemoryStorage();

  // Default shows lower buttons (hideControls === false)
  assert.equal(DEFAULT_UI_PREFS.hideControls, false);
  assert.equal(loadUiPrefs(storage).hideControls, false);

  // Legacy saved prefs without hideControls still default to showing buttons
  storage.setItem('parkingskill.prefs', JSON.stringify({ theme: 'dark', showTrail: false, soundEnabled: true }));
  assert.equal(loadUiPrefs(storage).hideControls, false);

  // Saving hideControls: true persists cleanly
  const saved = saveUiPrefs({ theme: 'light', showTrail: true, soundEnabled: false, hideControls: true }, storage);
  assert.equal(saved.hideControls, true);
  assert.equal(loadUiPrefs(storage).hideControls, true);

  // Verify CSS disables text selection globally (keeping form inputs selectable) and hides controls bar when hidden
  const css = fs.readFileSync(path.join(__dirname, '../../sites/parkingskill/static/style.css'), 'utf8');
  assert.match(css, /html,\s*body\s*\{[^}]*user-select:\s*none;/s);
  assert.match(css, /input,\s*textarea,\s*select\s*\{[^}]*user-select:\s*text;/s);
  assert.match(css, /\.controls-bar\[hidden\]\s*\{\s*display:\s*none;\s*\}/s);

  const html = fs.readFileSync(path.join(__dirname, '../../sites/parkingskill/templates/index.html'), 'utf8');
  assert.match(html, /id="controls-bar"/);
  assert.match(html, /id="cfg-hide-controls"/);
});
