// Static square-canvas JS animations embedded in the "Playing with Curves and Math"
// blog articles. Reuses the exact geometry & motion math of the Curves app and
// screensavers, confined to centered static square canvases (no screen wandering),
// automatically pausing when off-screen or when another article is active.

const TAU = Math.PI * 2;
const STEPS = 900;

const wrap = v => v - Math.floor(v);
const advance = (phase, ms, dur) => (phase + ms / (dur * 1000)) % 1;
const oscillation = (mid, amp, phase) => mid + amp * Math.sin(TAU * phase);
const morphAt = (phase, min, max) => min + (max - min) * (1 - Math.cos(TAU * phase)) / 2;
const advanceRotation = (phase, ms, speed) => speed === 0 ? phase : wrap(phase - speed * (ms / 1000));

function advanceSweep(anim, ms) {
  const total = anim.phase + ms / (Number(anim.duration) * 1000);
  const flips = Math.floor(total);
  if (((flips % 2) + 2) % 2 === 1) anim.swapped = !anim.swapped;
  anim.phase = total - flips;
}

function advanceSuccessive(anim, ms) {
  const v1 = 1 / Number(anim.speed1), v2 = 1 / Number(anim.speed2), elapsed = ms / 1000;
  const original = wrap(anim.position2 - anim.position1);
  const lower = anim.trigger, upper = 1 - lower, width = upper - lower;
  let d = original, remaining = elapsed, velocity = anim.swapped ? v1 - v2 : v2 - v1;
  if ((d < lower && velocity < 0) || (d > upper && velocity > 0)) { anim.swapped = !anim.swapped; velocity = -velocity; }
  if (velocity !== 0 && (d < lower || d > upper)) {
    const boundary = d < lower ? lower : upper, time = (boundary - d) / velocity;
    if (remaining < time) { d += velocity * remaining; remaining = 0; }
    else { d = boundary; remaining -= time; }
  }
  if (velocity !== 0 && remaining > 0) {
    const phase = wrap(((velocity > 0 ? d - lower : 2 * width - (d - lower)) + Math.abs(velocity) * remaining) / (2 * width)) * 2 * width;
    d = lower + (phase <= width ? phase : 2 * width - phase);
    anim.swapped = (phase < width) !== (v2 - v1 > 0);
  }
  anim.position1 = wrap(anim.position1 + (v1 + v2) * elapsed / 2 - (d - original) / 2);
  anim.position2 = wrap(anim.position1 + d);
  anim.relative = d;
  anim.phase = advance(anim.phase, ms, Number(anim.period));
}

function weight(t, s1, s2, e) {
  const start = wrap(s1), end = wrap(s2);
  const dist = (end - start + 1) % 1, off = (t - start + 1) % 1;
  return dist === 0 || off >= dist ? 0 : Math.min(1, Math.min(off / e, (dist - off) / e));
}

function sweepWeight(t, p, e, swapped = false) {
  let w;
  if (p <= 0) w = 0;
  else if (p >= 1) w = 1;
  else if (e === 0) w = t < p ? 1 : 0;
  else w = Math.max(0, Math.min(1, (p * (1 + e) - t) / e));
  return swapped ? 1 - w : w;
}

function rotatePoint([x, y], angle) {
  if (!angle) return [x, y];
  const c = Math.cos(angle), s = Math.sin(angle);
  return [c * x - s * y, s * x + c * y];
}

const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
function colorAt(colors, t) {
  const pos = t <= 0.5 ? 2 * t : 2 * (1 - t);
  return `rgb(${colors.start.map((a, i) => Math.round(a + (colors.end[i] - a) * pos)).join(' ')})`;
}

// ------------------------------------------------ shared geometric curves

const circleR = (r) => (t) => {
  const a = (2 * t + 0.5) * Math.PI;
  return [r * Math.cos(a), r * Math.sin(a)];
};

const circle90 = circleR(90);
const circle80 = circleR(80);

const wavyCircle = (t) => {
  const r = 80 * (1 + 0.15 * Math.sin(24 * t * Math.PI));
  const a = (2 * t + 0.5) * Math.PI;
  return [r * Math.cos(a), r * Math.sin(a)];
};

const loopy = (t) => {
  const r = 80 * (1 + 0.2 * Math.sin(48 * t * Math.PI));
  const step = Math.floor(t * 48);
  const a = (2 * (step / 48) + 0.04 * (t * 48 - step) + 0.5) * Math.PI + 0.1 * Math.sin(96 * t * Math.PI);
  return [r * Math.cos(a), r * Math.sin(a)];
};

const flower = (t) => {
  const r = 50 * (1 + 0.4 * Math.sin(20 * Math.PI * t));
  const a = 2 * t * Math.PI;
  return [r * Math.cos(a), r * Math.sin(a)];
};

function polygonCurve(vertices) {
  const n = vertices.length;
  return (t) => {
    const scaled = wrap(t) * n;
    const i = Math.min(n - 1, Math.floor(scaled));
    const u = scaled - i;
    const p0 = vertices[i], p1 = vertices[(i + 1) % n];
    return [p0[0] + u * (p1[0] - p0[0]), p0[1] + u * (p1[1] - p0[1])];
  };
}

function starVertices(points, rOut, rIn) {
  const verts = [];
  const total = points * 2;
  for (let i = 0; i < total; i += 1) {
    const r = i % 2 === 0 ? rOut : rIn;
    const a = (2 * (i / total) + 0.5) * Math.PI;
    verts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return verts;
}

const star4 = polygonCurve(starVertices(4, 90, 45));
const pentagonSmall = polygonCurve(
  Array.from({ length: 5 }, (_, i) => {
    const a = (2 * (i / 5) + 0.5) * Math.PI;
    return [45 * Math.cos(a), 45 * Math.sin(a)];
  })
);
const star5 = polygonCurve(starVertices(5, 90, (90 * Math.cos((2 * Math.PI) / 5)) / Math.cos(Math.PI / 5)));
const star7_3 = polygonCurve(starVertices(7, 90, (90 * Math.sin(Math.PI / 14)) / Math.sin((3 * Math.PI) / 14)));

// Pentagram 5-edge traversal (same as curve-pentagram.mjs)
const COS_144 = -0.8090169943749473, SIN_144 = -0.5877852522924732;
function pentagramEdge(t) {
  const turns = Math.min(4, Math.floor(t * 5));
  const u = (t - turns * 0.2) / 0.2;
  let x = Math.sin(TAU / 5) * 70 * (2 * u - 1), y = Math.cos(TAU / 5) * 70;
  for (let i = 0; i < turns; i += 1) [x, y] = [COS_144 * x - SIN_144 * y, SIN_144 * x + COS_144 * y];
  return [x, y];
}

// Spiral-bulb-return-tail curve (same as curve-morph.mjs / curve-star.mjs)
const radial = (r, theta) => [r * Math.cos(theta), r * Math.sin(theta)];
function spiralLoop(t) {
  if (t < 0.4) return radial(20 + 60 * (t / 0.4), 6 * Math.PI * (t / 0.4));
  if (t < 0.425) {
    const a = 2 * Math.PI * ((1 - (t - 0.4) / 0.025) / 2);
    return [5 * Math.cos(a) + 85, 5 * Math.sin(a)];
  }
  if (t < 0.975) {
    const u = 1 - (t - 0.425) / 0.55;
    return radial(10 + 80 * u, 8 * Math.PI * u);
  }
  const a = 2 * Math.PI * (((t - 0.975) / 0.025 + 1) / 2);
  return [5 * Math.cos(a) + 15, 5 * Math.sin(a)];
}
function spiralLoopBackwards(t) {
  const [x, y] = spiralLoop(1 - t);
  return [-x, -y];
}

// ------------------------------------------------ static canvas painter

function paintBg(ctx, size, canvasSpec) {
  const bg = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, Math.hypot(size, size) / 2);
  bg.addColorStop(0, canvasSpec.startColor);
  bg.addColorStop(1, canvasSpec.endColor);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
}

function drawCurve(ctx, size, curveAt, shift, angle, colors, thickness, extra = null) {
  const scale = (size * 0.84) / 200;
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.lineWidth = Math.max(1.5, Number(thickness) * (size * 0.84) / 800);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const runs = shift > 0 ? [[shift, 1, 0], [0, shift, 1 - shift]] : [[0, 1, 0]];
  for (const [from, to, offset] of runs) {
    const count = Math.max(2, Math.ceil(STEPS * (to - from)));
    let prev = null;
    for (let i = 0; i <= count; i += 1) {
      const t = i === count ? to : from + (to - from) * (i / count);
      const [x, y] = rotatePoint(curveAt(t), angle);
      if (!Number.isFinite(x) || !Number.isFinite(y)) { prev = null; continue; }
      const cur = { x: x * scale, y: -y * scale, u: offset + (t - from) };
      if (prev) {
        const g = ctx.createLinearGradient(prev.x, prev.y, cur.x, cur.y);
        g.addColorStop(0, colorAt(colors, prev.u));
        g.addColorStop(1, colorAt(colors, cur.u));
        ctx.strokeStyle = g;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(cur.x, cur.y);
        ctx.stroke();
      }
      prev = cur;
    }
  }
  if (extra) extra(ctx, scale);
  ctx.restore();
}

// ------------------------------------------------ demo definitions

function makeMorphDemo(spec) {
  const colors = { start: channels(spec.drawing.startColor), end: channels(spec.drawing.endColor) };
  const state = {
    shift: { enabled: false, duration: '5', phase: 0, ...spec.animations.shift },
    morph: { enabled: false, duration: '6', phase: 0, min: 0, max: 1, ...spec.animations.morph },
    successive: spec.animations.successive ? { ...spec.animations.successive } : null,
    sweep: spec.animations.sweep ? { ...spec.animations.sweep } : null,
    rotation: { speed: 0, phase: 0, ...spec.animations.rotation },
  };
  const SWEEP_END = 0.999;

  function sweepEval(t, p, e, sw) {
    const evalBody = (u) => {
      const w = sweepWeight(u, p, e, sw);
      const [ax, ay] = spec.from(u), [bx, by] = spec.to(u);
      return [(1 - w) * ax + w * bx, (1 - w) * ay + w * by];
    };
    if (spec.closeSweep && p > 0 && p < 1) {
      if (t < SWEEP_END) return evalBody(t / SWEEP_END);
      const u = (t - SWEEP_END) / (1 - SWEEP_END);
      const end = evalBody(1), start = evalBody(0);
      return [end[0] + u * (start[0] - end[0]), end[1] + u * (start[1] - end[1])];
    }
    return evalBody(t);
  }

  return {
    update(dt) {
      const ms = dt * 1000;
      if (state.shift.enabled) state.shift.phase = advance(state.shift.phase, ms, Number(state.shift.duration));
      if (spec.mode === 'simple' && state.morph.enabled) {
        state.morph.phase = advance(state.morph.phase, ms, Number(state.morph.duration));
      } else if (spec.mode === 'successive' && state.successive?.enabled) {
        advanceSuccessive(state.successive, ms);
      } else if (spec.mode === 'sweep' && state.sweep?.enabled) {
        advanceSweep(state.sweep, ms);
      }
      if (state.rotation.speed) {
        state.rotation.phase = advanceRotation(state.rotation.phase, ms, state.rotation.speed);
      }
    },
    draw(ctx, size) {
      paintBg(ctx, size, spec.canvas);
      let curveAt;
      if (spec.mode === 'static') {
        curveAt = spec.from;
      } else if (spec.mode === 'simple') {
        const m = morphAt(state.morph.phase, state.morph.min, state.morph.max);
        curveAt = (t) => {
          const [ax, ay] = spec.from(t), [bx, by] = spec.to(t);
          return [(1 - m) * ax + m * bx, (1 - m) * ay + m * by];
        };
      } else if (spec.mode === 'successive') {
        const a = state.successive;
        const e = oscillation(a.midpoint, a.amplitude, a.phase);
        curveAt = (t) => {
          const w = weight(t, a.position1, a.position2, e);
          const [ax, ay] = spec.from(t), [bx, by] = spec.to(t);
          return [(1 - w) * ax + w * bx, (1 - w) * ay + w * by];
        };
      } else {
        const sw = state.sweep;
        curveAt = (t) => sweepEval(t, sw.phase, sw.epsilon, sw.swapped);
      }
      const shift = state.shift.enabled ? state.shift.phase : 0;
      drawCurve(ctx, size, curveAt, shift, state.rotation.phase * TAU, colors, spec.drawing.thickness);
    },
  };
}

function makeTracerDemo() {
  const colors = { start: channels('#eddbb6'), end: channels('#70cae1') };
  const canvasSpec = { startColor: '#223354', endColor: '#071227' };
  let phase = 0;
  return {
    update(dt) { phase = (phase + dt / 8) % 1; },
    draw(ctx, size) {
      paintBg(ctx, size, canvasSpec);
      drawCurve(ctx, size, loopy, 0, 0, colors, 10, (c, scale) => {
        const [x, y] = loopy(phase);
        c.beginPath();
        c.arc(x * scale, -y * scale, 6, 0, TAU);
        c.fillStyle = '#ffffff';
        c.fill();
        c.strokeStyle = '#090c12';
        c.lineWidth = 2;
        c.stroke();
      });
      ctx.fillStyle = 'rgba(9, 12, 18, 0.72)';
      ctx.beginPath();
      ctx.roundRect(10, 10, 86, 26, 6);
      ctx.fill();
      ctx.fillStyle = '#f2f5f8';
      ctx.font = '600 12px ui-monospace, Consolas, monospace';
      ctx.fillText(`t = ${phase.toFixed(2)}`, 19, 27);
    },
  };
}

const REGISTRY = {
  'trace-loopy': () => makeTracerDemo(),

  'demo-simple-morph': () => makeMorphDemo({
    mode: 'simple',
    from: circle90,
    to: star4,
    drawing: { startColor: '#74e1c1', endColor: '#f5b971', thickness: 14 },
    canvas: { startColor: '#253657', endColor: '#071227' },
    animations: {
      shift: { enabled: true, duration: '4.5', phase: 0 },
      morph: { enabled: true, duration: '5.5', phase: 0.15, min: 0, max: 1 },
      rotation: { speed: 0.012, phase: 0 },
    },
  }),

  'demo-successive-morph': () => makeMorphDemo({
    mode: 'successive',
    from: star4,
    to: circle90,
    drawing: { startColor: '#f71808', endColor: '#ecfc03', thickness: 14 },
    canvas: { startColor: '#253657', endColor: '#071227' },
    animations: {
      shift: { enabled: true, duration: '2.4', phase: 0.2 },
      successive: {
        enabled: true, speed1: '8.5', speed2: '5', position1: 0.31, position2: 0.83,
        relative: 0.52, swapped: false, trigger: 0.08, midpoint: 0.07, amplitude: 0.015, period: '5', phase: 0.2,
      },
      rotation: { speed: 0.01, phase: 0 },
    },
  }),

  'demo-shift-only': () => makeMorphDemo({
    mode: 'static',
    from: star5,
    to: star5,
    drawing: { startColor: '#08f7cf', endColor: '#f71808', thickness: 15 },
    canvas: { startColor: '#1d2d4a', endColor: '#071227' },
    animations: {
      shift: { enabled: true, duration: '2.5', phase: 0 },
      rotation: { speed: 0, phase: 0 },
    },
  }),

  // --- Screensaver morph animations (centered statically in square canvases) ---

  'saver-loopy-morph': () => makeMorphDemo({
    mode: 'sweep',
    from: loopy,
    to: wavyCircle,
    closeSweep: false,
    drawing: { startColor: '#eddbb6', endColor: '#70cae1', thickness: 15 },
    canvas: { startColor: '#89a3d7', endColor: '#071227' },
    animations: {
      shift: { enabled: true, duration: '4.94', phase: 0.942 },
      sweep: { enabled: true, duration: '5.95', phase: 0.533, swapped: false, epsilon: 0.0713 },
      rotation: { speed: 0.00733, phase: 0.942 },
    },
  }),

  'saver-wavy-heptagon-sweep': () => makeMorphDemo({
    mode: 'sweep',
    from: star7_3,
    to: wavyCircle,
    closeSweep: true,
    drawing: { startColor: '#08f7cf', endColor: '#ecfc03', thickness: 20 },
    canvas: { startColor: '#89a3d7', endColor: '#071227' },
    animations: {
      shift: { enabled: true, duration: '0.949', phase: 0.549 },
      sweep: { enabled: true, duration: '5', phase: 0.77, swapped: true, epsilon: 0.248 },
      rotation: { speed: 0.01, phase: 0.0451 },
    },
  }),

  'saver-pentagon-wavy': () => makeMorphDemo({
    mode: 'successive',
    from: pentagonSmall,
    to: wavyCircle,
    drawing: { startColor: '#f71808', endColor: '#ecfc03', thickness: 15 },
    canvas: { startColor: '#89a3d7', endColor: '#071227' },
    animations: {
      shift: { enabled: true, duration: '0.949', phase: 0.414 },
      successive: {
        enabled: true, speed1: '9.295', speed2: '5', position1: 0.329, position2: 0.694,
        relative: 0.366, swapped: true, trigger: 0.05, midpoint: 0.0427, amplitude: 0.00365, period: '5', phase: 0.55,
      },
      rotation: { speed: 0.00733, phase: 0.396 },
    },
  }),

  'saver-sineflower': () => makeMorphDemo({
    mode: 'successive',
    from: flower,
    to: circle80,
    drawing: { startColor: '#eae7a9', endColor: '#9b5631', thickness: 15 },
    canvas: { startColor: '#201d4e', endColor: '#040810' },
    animations: {
      shift: { enabled: true, duration: '3.37', phase: 0.31 },
      successive: {
        enabled: true, speed1: '4.52', speed2: '5.60', position1: 0.798, position2: 0.501,
        relative: 0.703, swapped: false, trigger: 0.116, midpoint: 0.288, amplitude: 0.078, period: '5.25', phase: 0.74,
      },
      rotation: { speed: 0.0193, phase: 0.996 },
    },
  }),

  'saver-pentagram': () => makeMorphDemo({
    mode: 'successive',
    from: flower,
    to: pentagramEdge,
    drawing: { startColor: '#58abdf', endColor: '#81df94', thickness: 15 },
    canvas: { startColor: '#2c3a33', endColor: '#090c12' },
    animations: {
      shift: { enabled: true, duration: '3.98', phase: 0.036 },
      successive: {
        enabled: true, speed1: '5.87', speed2: '10.43', position1: 0.407, position2: 0.744,
        relative: 0.337, swapped: false, trigger: 0.0518, midpoint: 0.328, amplitude: 0.0563, period: '5.25', phase: 0.47,
      },
      rotation: { speed: 0, phase: 0 },
    },
  }),

  'saver-morph': () => makeMorphDemo({
    mode: 'simple',
    from: spiralLoop,
    to: spiralLoopBackwards,
    drawing: { startColor: '#eae7a9', endColor: '#9b5631', thickness: 15 },
    canvas: { startColor: '#201d4e', endColor: '#040810' },
    animations: {
      shift: { enabled: true, duration: '2.73', phase: 0.85 },
      morph: { enabled: true, duration: '14.83', phase: 0.115, min: 0, max: 1 },
      rotation: { speed: 0.0193, phase: 0.528 },
    },
  }),
};

// ------------------------------------------------ mount & lifecycle

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const instances = [];

function mountDemos() {
  const canvases = document.querySelectorAll('canvas[data-curve-demo]');
  for (const canvas of canvases) {
    const key = canvas.dataset.curveDemo;
    const factory = REGISTRY[key];
    if (!factory) continue;

    const demo = factory();
    const ctx = canvas.getContext('2d');
    const article = canvas.closest('article.chapter');
    const frame = canvas.closest('.curve-demo-frame');
    const btn = frame ? frame.querySelector('.curve-demo-toggle') : null;

    const entry = {
      canvas,
      ctx,
      demo,
      article,
      btn,
      inView: false,
      userPaused: reduceMotion,
      size: 0,
      lastTime: null,
    };

    const syncBtn = () => {
      if (!btn) return;
      btn.textContent = entry.userPaused ? 'Play' : 'Pause';
      btn.setAttribute('aria-pressed', String(entry.userPaused));
    };

    const toggle = () => {
      entry.userPaused = !entry.userPaused;
      entry.lastTime = null;
      syncBtn();
      if (!entry.userPaused) kickLoop();
    };

    if (btn) btn.addEventListener('click', toggle);
    canvas.addEventListener('click', toggle);
    syncBtn();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssSize = Math.round(rect.width);
      const px = Math.round(cssSize * dpr);
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }
      entry.size = cssSize;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      demo.draw(ctx, cssSize);
    };

    new ResizeObserver(resize).observe(canvas);
    instances.push(entry);
  }

  const io = new IntersectionObserver((entries) => {
    for (const item of entries) {
      const found = instances.find(x => x.canvas === item.target);
      if (!found) continue;
      found.inView = item.isIntersecting;
      if (found.inView) {
        found.lastTime = null;
        if (!found.size) {
          const rect = found.canvas.getBoundingClientRect();
          if (rect.width) {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            found.size = Math.round(rect.width);
            found.canvas.width = Math.round(found.size * dpr);
            found.canvas.height = Math.round(found.size * dpr);
            found.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          }
        }
        if (found.size) found.demo.draw(found.ctx, found.size);
        kickLoop();
      }
    }
  }, { threshold: 0.05 });

  for (const entry of instances) io.observe(entry.canvas);

  // Wake up / pause cleanly when blog chapters switch
  const mo = new MutationObserver(() => {
    for (const entry of instances) {
      if (entry.article && !entry.article.hidden) {
        entry.lastTime = null;
        const rect = entry.canvas.getBoundingClientRect();
        if (rect.width) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          entry.size = Math.round(rect.width);
          entry.canvas.width = Math.round(entry.size * dpr);
          entry.canvas.height = Math.round(entry.size * dpr);
          entry.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          entry.demo.draw(entry.ctx, entry.size);
        }
      }
    }
    kickLoop();
  });
  for (const art of document.querySelectorAll('article.chapter')) {
    mo.observe(art, { attributes: true, attributeFilter: ['hidden'] });
  }

  document.addEventListener('visibilitychange', () => {
    for (const entry of instances) entry.lastTime = null;
    if (document.visibilityState === 'visible') kickLoop();
  });

  kickLoop();
}

let rafId = 0;
function tick(now) {
  rafId = 0;
  let anyActive = false;
  for (const entry of instances) {
    const visible = entry.inView && (!entry.article || !entry.article.hidden) && document.visibilityState === 'visible';
    if (!visible || entry.userPaused || !entry.size) {
      entry.lastTime = null;
      continue;
    }
    anyActive = true;
    const dt = entry.lastTime === null ? 0 : Math.min((now - entry.lastTime) / 1000, 0.08);
    entry.lastTime = now;
    if (dt > 0) {
      let rem = dt;
      while (rem > 0) {
        const step = Math.min(rem, 1 / 60);
        entry.demo.update(step);
        rem -= step;
      }
    }
    entry.demo.draw(entry.ctx, entry.size);
  }
  if (anyActive) rafId = requestAnimationFrame(tick);
}

function kickLoop() {
  if (!rafId) rafId = requestAnimationFrame(tick);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountDemos);
} else {
  mountDemos();
}
