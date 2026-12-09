/**
 * Lightweight synthesized Web Audio & haptic feedback for ParkingSkill (optional, off by default).
 */

export class SoundEffects {
  constructor(enabled = false) {
    this.enabled = Boolean(enabled);
    this.ctx = null;
  }

  setEnabled(value) {
    this.enabled = Boolean(value);
  }

  ensureContext() {
    if (!this.enabled || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freq, durationSec, type = 'sine', gain = 0.08, delaySec = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(gain, now + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playDirectionToggle(isForward) {
    if (!this.enabled) return;
    this.playTone(isForward ? 520 : 390, 0.075, 'triangle', 0.06);
  }

  playSteerCenter() {
    if (!this.enabled) return;
    this.playTone(660, 0.06, 'sine', 0.05);
  }

  playBump() {
    if (this.enabled) {
      this.playTone(135, 0.11, 'sine', 0.11);
      this.playTone(90, 0.12, 'triangle', 0.08, 0.02);
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(18); } catch {}
    }
  }

  playSuccess(levelUp = false) {
    if (!this.enabled) return;
    const notes = levelUp ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
    notes.forEach((f, idx) => this.playTone(f, 0.22, 'triangle', 0.08, idx * 0.09));
  }
}
