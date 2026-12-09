/**
 * Temporary move recorder for ParkingSkill fine-tuning.
 * Shares the SpeedLimit password via /api/parkingskill/{validate,sessions}
 * and stashes unfinished sessions synchronously on pagehide.
 */

const CHUNK_SIZE = 200;
const PASSWORD_KEY = 'parkingskill.record.password';
const ENABLED_KEY = 'parkingskill.record.enabled';
const PENDING_KEY = 'parkingskill.record.pending';

export class MoveRecorder {
  constructor({ storage, request = (...args) => fetch(...args), onStatus = () => {} }) {
    this.storage = storage;
    this.request = request;
    this.onStatus = onStatus;
    this.password = '';
    this.enabled = false;
    this.session = null;
    this.pending = [];
    this.saving = false;
    try {
      this.password = storage.getItem(PASSWORD_KEY) || '';
      this.enabled = storage.getItem(ENABLED_KEY) === 'true' && Boolean(this.password);
      const pending = JSON.parse(storage.getItem(PENDING_KEY) || '[]');
      if (Array.isArray(pending)) this.pending = pending;
    } catch {}
  }

  async api(path, body, password = this.password) {
    const response = await this.request(`/api/parkingskill/${path}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, password }),
    });
    if (!response.ok) {
      if (response.status === 401) throw new Error('Incorrect password.');
      throw new Error('Recording backend unavailable.');
    }
  }

  async enable(password) {
    await this.api('validate', {}, password);
    this.password = password;
    this.enabled = true;
    this.persistSettings();
  }

  disable() {
    this.enabled = false;
    this.persistSettings();
  }

  persistSettings() {
    try {
      this.storage.setItem(PASSWORD_KEY, this.password);
      this.storage.setItem(ENABLED_KEY, String(this.enabled));
    } catch {
      this.onStatus('Browser storage unavailable; recording settings will not survive a restart.');
    }
  }

  persistPending() {
    try {
      this.storage.setItem(PENDING_KEY, JSON.stringify(this.pending));
      return true;
    } catch {
      return false;
    }
  }

  startSession({ level, carConfig, startedAt = Date.now() }) {
    if (!this.enabled) return;
    this.session = {
      sessionId: `${new Date(startedAt).toISOString()}_${crypto.randomUUID()}`,
      startedAt,
      levelNumber: level.levelNumber,
      seed: level.seed,
      archetype: level.archetype,
      world: { ...level.world },
      spot: { ...level.spot },
      carConfig: { ...carConfig },
      completed: false,
      directionChanges: 0,
      tokensRemaining: level.tokens,
      elapsedMs: 0,
      moves: [],
    };
    this.onStatus('Recording moves for current level.');
  }

  recordMove(entry) {
    if (!this.enabled || !this.session) return;
    this.session.moves.push({
      timestamp: entry.timestamp ?? Date.now(),
      action: entry.action,
      direction: entry.direction,
      steerDeg: entry.steerDeg,
      x: Number(entry.pose.x.toFixed(4)),
      y: Number(entry.pose.y.toFixed(4)),
      theta: Number(entry.pose.theta.toFixed(5)),
      moved: Boolean(entry.moved),
      collided: Boolean(entry.collided),
      tokens: entry.tokens,
      directionChanges: entry.directionChanges,
    });
  }

  stash(stoppedAt = Date.now(), summary = {}) {
    if (!this.enabled || !this.session) return false;
    const session = this.session;
    this.session = null;
    if (!session.moves.length) return false;
    this.pending.push({
      ...session,
      ...summary,
      stoppedAt,
    });
    const stored = this.persistPending();
    this.onStatus(
      stored
        ? 'Unsaved move sessions on this device. Retry the save with Record on.'
        : 'Browser storage unavailable; keep this page open and retry the save.',
      true
    );
    return stored;
  }

  finishSession(stoppedAt = Date.now(), summary = {}) {
    if (!this.enabled || !this.session) return;
    const session = this.session;
    this.session = null;
    if (!session.moves.length) return;
    this.pending.push({
      ...session,
      ...summary,
      stoppedAt,
    });
    this.persistPending();
    return this.savePending();
  }

  async savePending() {
    if (!this.enabled || this.saving || !this.pending.length) return;
    this.saving = true;
    this.onStatus('Saving recorded moves…');
    try {
      while (this.enabled && this.pending.length) {
        const s = this.pending[0];
        const moveCount = s.moves.length;
        const chunkCount = Math.max(1, Math.ceil(moveCount / CHUNK_SIZE));
        for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex++) {
          if (!this.enabled) return;
          await this.api('sessions', {
            sessionId: s.sessionId,
            startedAt: s.startedAt,
            stoppedAt: s.stoppedAt,
            levelNumber: s.levelNumber,
            seed: s.seed,
            archetype: s.archetype,
            world: s.world,
            spot: s.spot,
            carConfig: s.carConfig,
            completed: Boolean(s.completed),
            directionChanges: s.directionChanges,
            tokensRemaining: s.tokensRemaining,
            elapsedMs: s.elapsedMs,
            moveCount,
            chunkCount,
            chunkIndex,
            moves: s.moves.slice(chunkIndex * CHUNK_SIZE, (chunkIndex + 1) * CHUNK_SIZE),
          });
        }
        this.pending.shift();
        this.persistPending();
      }
      this.onStatus(this.session ? 'Recording moves. Previous session saved.' : 'Recorded moves saved.');
    } catch (error) {
      const stored = this.persistPending();
      this.onStatus(
        `${error.message} Session not saved. ${
          stored
            ? 'Retained on this device; retry the save.'
            : 'Browser storage unavailable; keep this page open and retry the save.'
        }`,
        true
      );
    } finally {
      this.saving = false;
    }
  }
}
