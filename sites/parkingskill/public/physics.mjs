/**
 * Ackermann steering kinematics and vehicle geometry for ParkingSkill.
 *
 * Coordinate convention:
 * - World coordinates are in meters, +x right, +y down (canvas-aligned).
 * - Car pose `{ x, y, theta }` places the origin at the midpoint of the rear axle,
 *   with heading `theta` in radians (0 = +x, +pi/2 = +y).
 * - Car-local coordinates: +x forward (rear axle -> front axle), +y right (starboard).
 * - Steering angle `steerDeg`: negative = left turn (CCW), positive = right turn (CW).
 * - Each front wheel pivots ideally around its own center `(wheelbase, +-halfTrack)`.
 */

export const DEFAULT_CAR_CONFIG = Object.freeze({
  length: 4.5,
  width: 1.85,
  frontOverhang: 0.85,
  rearOverhang: 0.95,
  wheelDiameter: 0.66,
  wheelWidth: 0.24,
});

export const CAR_CONFIG_LIMITS = Object.freeze({
  length: { min: 2.4, max: 6.5, step: 0.05 },
  width: { min: 1.2, max: 2.6, step: 0.05 },
  frontOverhang: { min: 0.35, max: 1.8, step: 0.05 },
  rearOverhang: { min: 0.35, max: 1.8, step: 0.05 },
  wheelDiameter: { min: 0.35, max: 1.1, step: 0.02 },
  wheelWidth: { min: 0.12, max: 0.45, step: 0.02 },
});

export const STEER_STEP_DEG = 0.5;
export const BASE_MAX_STEER_DEG = 36;
export const MOVE_STEP_M = 0.05;
export const PARKING_MARGIN_FACTOR = 1.1;
export const DEFAULT_PARKING_TOLERANCE = 0.05;
export const PARKING_TOLERANCE_LIMITS = Object.freeze({ min: 0, max: 0.5, step: 0.01 });

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function sanitizeParkingTolerance(raw) {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_PARKING_TOLERANCE;
  return Number(clamp(parsed, PARKING_TOLERANCE_LIMITS.min, PARKING_TOLERANCE_LIMITS.max).toFixed(3));
}

export function sanitizeCarConfig(raw = {}) {
  const cfg = { ...DEFAULT_CAR_CONFIG };
  for (const [key, limits] of Object.entries(CAR_CONFIG_LIMITS)) {
    const parsed = Number(raw[key]);
    if (Number.isFinite(parsed)) {
      cfg[key] = Number(clamp(parsed, limits.min, limits.max).toFixed(3));
    }
  }
  // Ensure wheelbase remains physically reasonable (>= 1.0 m).
  const minWheelbase = Math.max(1.0, cfg.wheelDiameter + 0.3);
  const maxOverhangSum = cfg.length - minWheelbase;
  if (cfg.frontOverhang + cfg.rearOverhang > maxOverhangSum) {
    const scale = maxOverhangSum / (cfg.frontOverhang + cfg.rearOverhang);
    cfg.frontOverhang = Number(Math.max(CAR_CONFIG_LIMITS.frontOverhang.min, cfg.frontOverhang * scale).toFixed(3));
    cfg.rearOverhang = Number(Math.max(CAR_CONFIG_LIMITS.rearOverhang.min, cfg.rearOverhang * scale).toFixed(3));
    if (cfg.frontOverhang + cfg.rearOverhang > cfg.length - 0.8) {
      cfg.length = Number((cfg.frontOverhang + cfg.rearOverhang + minWheelbase).toFixed(3));
    }
  }
  // Keep wheel width strictly less than half the car width.
  if (cfg.wheelWidth > cfg.width * 0.35) {
    cfg.wheelWidth = Number((cfg.width * 0.35).toFixed(3));
  }
  return cfg;
}

export function carMetrics(cfg) {
  const wheelbase = cfg.length - cfg.frontOverhang - cfg.rearOverhang;
  const halfWidth = cfg.width / 2;
  // Outer face of straight tires sits flush with the car frame, so angling a front
  // wheel around its center naturally lets the tire protrude beyond the car body.
  const halfTrack = Math.max(0.2, (cfg.width - cfg.wheelWidth) / 2);
  const xMin = -cfg.rearOverhang;
  const xMax = wheelbase + cfg.frontOverhang;
  const bodyCenterX = (xMin + xMax) / 2;
  const bodyCornerRadius = Math.max(
    0.06,
    Math.min(0.28, cfg.width * 0.16, cfg.frontOverhang * 0.45, cfg.rearOverhang * 0.45)
  );
  const wheelCornerRadius = Math.max(
    0.02,
    Math.min(0.06, cfg.wheelWidth * 0.28, cfg.wheelDiameter * 0.12)
  );
  return {
    wheelbase,
    halfWidth,
    halfTrack,
    xMin,
    xMax,
    bodyCenterX,
    bodyCornerRadius,
    wheelCornerRadius,
  };
}

/**
 * Maximum virtual center steering angle (quantized to STEER_STEP_DEG)
 * keeping the ICR safely outside the track and the inner wheel under ~58 deg.
 */
export function maxSteerDeg(cfg) {
  const { wheelbase, halfTrack } = carMetrics(cfg);
  const minR = halfTrack + Math.max(0.4, cfg.wheelDiameter * 0.7);
  const geomLimitDeg = Math.atan(wheelbase / minR) * RAD_TO_DEG;
  const capped = Math.min(BASE_MAX_STEER_DEG, geomLimitDeg);
  return Math.max(STEER_STEP_DEG, Math.floor(capped / STEER_STEP_DEG) * STEER_STEP_DEG);
}

export function localToWorld(pose, lx, ly) {
  const cos = Math.cos(pose.theta);
  const sin = Math.sin(pose.theta);
  return {
    x: pose.x + lx * cos - ly * sin,
    y: pose.y + lx * sin + ly * cos,
  };
}

export function worldToLocal(pose, wx, wy) {
  const dx = wx - pose.x;
  const dy = wy - pose.y;
  const cos = Math.cos(pose.theta);
  const sin = Math.sin(pose.theta);
  return {
    x: dx * cos + dy * sin,
    y: -dx * sin + dy * cos,
  };
}

/**
 * Compute full Ackermann steering state for a given pose, steering angle, and car config.
 */
export function ackermannState(pose, steerDeg, cfg) {
  const metrics = carMetrics(cfg);
  const { wheelbase, halfTrack } = metrics;
  const straight = Math.abs(steerDeg) < 1e-6;

  let R = Infinity;
  let icrLocal = null;
  let icrWorld = null;
  let flAngle = 0;
  let frAngle = 0;

  if (!straight) {
    const delta = steerDeg * DEG_TO_RAD;
    R = wheelbase / Math.tan(delta);
    icrLocal = { x: 0, y: R };
    icrWorld = localToWorld(pose, 0, R);
    // Exact Ackermann condition: wheel axle line through (wheelbase, y_w) passes through (0, R).
    // (-wheelbase) * cos(a) + (R - y_w) * sin(a) = 0  =>  tan(a) = wheelbase / (R - y_w).
    flAngle = Math.atan(wheelbase / (R - (-halfTrack)));
    frAngle = Math.atan(wheelbase / (R - halfTrack));
  }

  const wheels = [
    { id: 'RL', isFront: false, lx: 0, ly: -halfTrack, angle: 0 },
    { id: 'RR', isFront: false, lx: 0, ly: halfTrack, angle: 0 },
    { id: 'FL', isFront: true, lx: wheelbase, ly: -halfTrack, angle: flAngle },
    { id: 'FR', isFront: true, lx: wheelbase, ly: halfTrack, angle: frAngle },
  ].map((w) => {
    const world = localToWorld(pose, w.lx, w.ly);
    const radius = straight ? Infinity : Math.hypot(w.lx - 0, w.ly - R);
    return {
      ...w,
      world,
      worldAngle: pose.theta + w.angle,
      radius,
    };
  });

  return {
    straight,
    steerDeg,
    R,
    icrLocal,
    icrWorld,
    wheels,
    metrics,
  };
}

/**
 * Advance car pose along its exact Ackermann path by signed distance `ds` (m)
 * measured at the rear-axle midpoint (+forward, -reverse).
 */
export function advancePose(pose, steerDeg, ds, cfg) {
  if (Math.abs(ds) < 1e-12) return { ...pose };
  if (Math.abs(steerDeg) < 1e-6) {
    return {
      x: pose.x + ds * Math.cos(pose.theta),
      y: pose.y + ds * Math.sin(pose.theta),
      theta: pose.theta,
    };
  }
  const { wheelbase } = carMetrics(cfg);
  const delta = steerDeg * DEG_TO_RAD;
  const R = wheelbase / Math.tan(delta);
  const dTheta = ds / R;
  const icrX = pose.x - R * Math.sin(pose.theta);
  const icrY = pose.y + R * Math.cos(pose.theta);
  const nextTheta = pose.theta + dTheta;
  return {
    x: icrX + R * Math.sin(nextTheta),
    y: icrY - R * Math.cos(nextTheta),
    theta: nextTheta,
  };
}

/**
 * Nearest and furthest points on a rounded rectangle (centered at (cx, cy), rotated by `rot`)
 * relative to a query point `Q = (qx, qy)` in the same coordinate frame.
 */
function roundedRectExtremesFromPoint(cx, cy, rot, halfL, halfW, cornerR, qx, qy) {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  // Transform Q into the rectangle's centered local frame.
  const dx = qx - cx;
  const dy = qy - cy;
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;

  const ix = Math.max(0, halfL - cornerR);
  const iy = Math.max(0, halfW - cornerR);

  // Nearest point: clamp Q to inner core box, then step `cornerR` toward Q.
  const clx = clamp(lx, -ix, ix);
  const cly = clamp(ly, -iy, iy);
  const ndx = lx - clx;
  const ndy = ly - cly;
  const nd = Math.hypot(ndx, ndy);
  let nearLx, nearLy, nearDist;
  if (nd <= cornerR) {
    nearLx = lx;
    nearLy = ly;
    nearDist = 0;
  } else {
    nearLx = clx + (ndx / nd) * cornerR;
    nearLy = cly + (ndy / nd) * cornerR;
    nearDist = nd - cornerR;
  }

  // Furthest point: check the 4 inner corner centers and extend outward by `cornerR`.
  let farDist = -1;
  let farLx = 0;
  let farLy = 0;
  const corners = [
    [-ix, -iy],
    [ix, -iy],
    [ix, iy],
    [-ix, iy],
  ];
  for (const [kx, ky] of corners) {
    const vx = kx - lx;
    const vy = ky - ly;
    const vd = Math.hypot(vx, vy);
    const total = vd + cornerR;
    if (total > farDist) {
      farDist = total;
      if (vd > 1e-9) {
        farLx = kx + (vx / vd) * cornerR;
        farLy = ky + (vy / vd) * cornerR;
      } else {
        farLx = kx + cornerR;
        farLy = ky;
      }
    }
  }

  const toOuter = (px, py) => ({
    x: cx + px * cos - py * sin,
    y: cy + px * sin + py * cos,
  });

  return {
    nearest: { point: toOuter(nearLx, nearLy), dist: nearDist },
    furthest: { point: toOuter(farLx, farLy), dist: farDist },
  };
}

/**
 * Find the nearest and furthest points on the entire car (body + all 4 wheels)
 * relative to the ICR (when angled), or the leading left/right body edges (when straight).
 */
export function extremeTrajectories(pose, steerDeg, direction, cfg) {
  const state = ackermannState(pose, steerDeg, cfg);
  const { metrics, wheels, straight, icrLocal } = state;

  if (straight) {
    const leadX = direction >= 0 ? metrics.xMax : metrics.xMin;
    const leftLocal = { x: leadX, y: -metrics.halfWidth };
    const rightLocal = { x: leadX, y: metrics.halfWidth };
    return {
      straight: true,
      edges: [
        { local: leftLocal, world: localToWorld(pose, leftLocal.x, leftLocal.y) },
        { local: rightLocal, world: localToWorld(pose, rightLocal.x, rightLocal.y) },
      ],
    };
  }

  const bodyExt = roundedRectExtremesFromPoint(
    metrics.bodyCenterX,
    0,
    0,
    cfg.length / 2,
    metrics.halfWidth,
    metrics.bodyCornerRadius,
    icrLocal.x,
    icrLocal.y
  );

  let nearest = bodyExt.nearest;
  let furthest = bodyExt.furthest;

  for (const w of wheels) {
    const wExt = roundedRectExtremesFromPoint(
      w.lx,
      w.ly,
      w.angle,
      cfg.wheelDiameter / 2,
      cfg.wheelWidth / 2,
      metrics.wheelCornerRadius,
      icrLocal.x,
      icrLocal.y
    );
    if (wExt.nearest.dist < nearest.dist) nearest = wExt.nearest;
    if (wExt.furthest.dist > furthest.dist) furthest = wExt.furthest;
  }

  return {
    straight: false,
    nearest: {
      local: nearest.point,
      world: localToWorld(pose, nearest.point.x, nearest.point.y),
      radius: nearest.dist,
    },
    furthest: {
      local: furthest.point,
      world: localToWorld(pose, furthest.point.x, furthest.point.y),
      radius: furthest.dist,
    },
  };
}

/**
 * Parking spot dimensions (~10% larger than the configured car on each dimension).
 */
export function parkingSpotDimensions(cfg) {
  return {
    length: Number((cfg.length * PARKING_MARGIN_FACTOR).toFixed(3)),
    width: Number((cfg.width * PARKING_MARGIN_FACTOR).toFixed(3)),
  };
}
