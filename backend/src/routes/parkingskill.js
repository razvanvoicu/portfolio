import { readFileSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { Timestamp } from "@google-cloud/firestore";
import { getFirestore } from "../firestore.js";

const CHUNK_SIZE = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_ACTIONS = new Set(["steer-left", "steer-right", "toggle-direction", "move"]);
const hash = value => createHash("sha256").update(value).digest();
const validTime = value => Number.isFinite(value) && Number.isFinite(new Date(value).getTime());

function readPassword() {
  try {
    return readFileSync(new URL("../../secrets/speedlimitpassword.txt", import.meta.url), "utf8").replace(/^\uFEFF/, "").trim();
  } catch {
    return "";
  }
}

function validCarConfig(cfg) {
  return cfg && typeof cfg === "object" && !Array.isArray(cfg) &&
    ["length", "width", "frontOverhang", "rearOverhang", "wheelDiameter", "wheelWidth"].every(
      key => Number.isFinite(cfg[key]) && cfg[key] > 0 && cfg[key] < 20
    );
}

function validSession(body) {
  const {
    sessionId, startedAt, stoppedAt, levelNumber, seed, archetype,
    world, spot, carConfig, completed, directionChanges, tokensRemaining, elapsedMs,
    moveCount, chunkIndex, chunkCount, moves,
  } = body;

  if (!validTime(startedAt) || !validTime(stoppedAt) || stoppedAt < startedAt) return false;
  const prefix = `${new Date(startedAt).toISOString()}_`;
  if (typeof sessionId !== "string" || !sessionId.startsWith(prefix) || !UUID.test(sessionId.slice(prefix.length))) return false;
  if (!Number.isSafeInteger(levelNumber) || levelNumber < 1) return false;
  if (!Number.isSafeInteger(seed) || seed < 0) return false;
  if (typeof archetype !== "string" || archetype.length > 60) return false;
  if (!world || !Number.isFinite(world.width) || !Number.isFinite(world.height)) return false;
  if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.y) || !Number.isFinite(spot.angle) ||
      !Number.isFinite(spot.length) || !Number.isFinite(spot.width)) return false;
  if (!validCarConfig(carConfig)) return false;
  if (typeof completed !== "boolean") return false;
  if (!Number.isSafeInteger(directionChanges) || directionChanges < 0) return false;
  if (!Number.isSafeInteger(tokensRemaining)) return false;
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return false;

  if (!Number.isSafeInteger(moveCount) || moveCount < 0 || !Number.isSafeInteger(chunkIndex) || chunkIndex < 0 ||
      chunkCount !== Math.max(1, Math.ceil(moveCount / CHUNK_SIZE)) || chunkIndex >= chunkCount) return false;
  const expectedLength = Math.min(CHUNK_SIZE, moveCount - chunkIndex * CHUNK_SIZE);

  return Array.isArray(moves) && moves.length === expectedLength && moves.every(m =>
    m && validTime(m.timestamp) && VALID_ACTIONS.has(m.action) &&
    (m.direction === 1 || m.direction === -1) &&
    Number.isFinite(m.steerDeg) && Math.abs(m.steerDeg) <= 90 &&
    Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.theta) &&
    typeof m.moved === "boolean" && typeof m.collided === "boolean" &&
    Number.isSafeInteger(m.tokens) && Number.isSafeInteger(m.directionChanges) && m.directionChanges >= 0
  );
}

export function createParkingskillRoutes({ password = readPassword(), getDatabase = getFirestore } = {}) {
  const routes = new Hono();
  const expectedHash = hash(password);

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.use("*", bodyLimit({ maxSize: 512 * 1024, onError: c => c.json({ error: "Request too large" }, 413) }));
  routes.use("*", async (c, next) => {
    if (!password) return c.json({ error: "Recording password unavailable" }, 503);
    let body;
    try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON" }, 400); }
    if (!body || typeof body.password !== "string" || !timingSafeEqual(hash(body.password), expectedHash)) {
      return c.json({ error: "Incorrect password" }, 401);
    }
    c.set("body", body);
    await next();
  });

  routes.post("/validate", c => c.json({ ok: true }));

  routes.post("/sessions", async c => {
    const body = c.get("body");
    if (!validSession(body)) return c.json({ error: "Invalid session data" }, 400);

    const {
      sessionId, startedAt, stoppedAt, levelNumber, seed, archetype,
      world, spot, carConfig, completed, directionChanges, tokensRemaining, elapsedMs,
      moveCount, chunkIndex, chunkCount,
    } = body;

    // Whitelist all fields so the submitted password can never be persisted.
    const moves = body.moves.map(m => ({
      timestamp: m.timestamp,
      action: m.action,
      direction: m.direction,
      steerDeg: m.steerDeg,
      x: m.x,
      y: m.y,
      theta: m.theta,
      moved: m.moved,
      collided: m.collided,
      tokens: m.tokens,
      directionChanges: m.directionChanges,
    }));

    const cleanCarConfig = {
      length: carConfig.length,
      width: carConfig.width,
      frontOverhang: carConfig.frontOverhang,
      rearOverhang: carConfig.rearOverhang,
      wheelDiameter: carConfig.wheelDiameter,
      wheelWidth: carConfig.wheelWidth,
    };

    try {
      const db = getDatabase();
      const doc = db.collection("ParkingSkill").doc(sessionId);
      const batch = db.batch();
      batch.set(doc, {
        startedAt: Timestamp.fromMillis(startedAt),
        stoppedAt: Timestamp.fromMillis(stoppedAt),
        levelNumber,
        seed,
        archetype,
        world: { width: world.width, height: world.height },
        spot: { x: spot.x, y: spot.y, angle: spot.angle, length: spot.length, width: spot.width },
        carConfig: cleanCarConfig,
        completed,
        directionChanges,
        tokensRemaining,
        elapsedMs,
        moveCount,
        chunkCount,
        savedChunks: { [String(chunkIndex)]: true },
      }, { merge: true });
      batch.set(doc.collection("moves").doc(String(chunkIndex).padStart(6, "0")), { chunkIndex, moves });
      await batch.commit();
      return c.json({ ok: true, sessionId, chunkIndex });
    } catch {
      console.error("parkingskill: session batch could not be saved");
      return c.json({ error: "Session could not be saved. Retry the save." }, 503);
    }
  });

  return routes;
}
