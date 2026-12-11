/**
 * Top-down 2D Canvas renderer for ParkingSkill.
 *
 * Features:
 * - Fixed 16:9 world displayed proportionally on any screen; automatically rotates 90 deg
 *   on tall portrait screens so phones get near-full-screen playability.
 * - Light Architectural (warm stone/concrete) & Dark Night Asphalt themes.
 * - Raised obstacles with subtle drop shadows for physical depth.
 * - Refined Red / Purple / Pink trajectory hierarchy, clipped at the first predicted
 *   obstacle collision with a crisp red X impact marker!
 * - Subtle "almost in" amber highlight on protruding car corners/wheels inside the bay.
 * - Optional swept-path breadcrumb trail behind the car.
 */

import {
  MOVE_STEP_M,
  ackermannState,
  advancePose,
  carMetrics,
  extremeTrajectories,
  localToWorld,
  worldToLocal,
} from './physics.mjs';
import { findFirstCollisionAlongArc, getParkingAlignmentHint } from './geometry.mjs';

const THEMES = {
  light: {
    backdrop: '#d6dce4',
    floor: '#eaece9',
    grid: '#dce0dc',
    wallFill: '#747f8d',
    wallStroke: '#505a66',
    wallShadow: 'rgba(15, 23, 42, 0.16)',
    wallHitStroke: '#dc2626',
    spotFill: '#195c34',
    spotFillComplete: '#1f7a44',
    spotStroke: '#103e22',
    spotText: '#a7f3be',
    carFill: 'rgba(116, 194, 248, 0.74)',
    carStroke: '#2265aa',
    carGlass: 'rgba(26, 56, 96, 0.34)',
    carShadow: 'rgba(15, 23, 42, 0.16)',
    wheelTrajectory: 'rgba(147, 104, 236, 0.62)',
    extremeTrajectory: '#e11d74',
    icrAxis: 'rgba(200, 30, 30, 0.8)',
    icrHaloBg: 'rgba(255, 255, 255, 0.92)',
    icrText: '#b91c1c',
    trailFill: 'rgba(56, 189, 248, 0.16)',
    trailStroke: 'rgba(14, 116, 184, 0.3)',
    amberHint: '#f59e0b',
  },
  dark: {
    backdrop: '#0f1621',
    floor: '#1c2430',
    grid: '#263142',
    wallFill: '#455266',
    wallStroke: '#64748b',
    wallShadow: 'rgba(0, 0, 0, 0.45)',
    wallHitStroke: '#f87171',
    spotFill: '#14532d',
    spotFillComplete: '#166534',
    spotStroke: '#22c55e',
    spotText: '#86efac',
    carFill: 'rgba(96, 186, 250, 0.78)',
    carStroke: '#7dd3fc',
    carGlass: 'rgba(15, 23, 42, 0.5)',
    carShadow: 'rgba(0, 0, 0, 0.45)',
    wheelTrajectory: 'rgba(192, 132, 252, 0.58)',
    extremeTrajectory: '#f472b6',
    icrAxis: 'rgba(248, 113, 113, 0.82)',
    icrHaloBg: 'rgba(15, 23, 42, 0.9)',
    icrText: '#fca5a5',
    trailFill: 'rgba(56, 189, 248, 0.16)',
    trailStroke: 'rgba(125, 211, 252, 0.3)',
    amberHint: '#fbbf24',
  },
};

function traceRoundedRectPath(ctx, x, y, w, h, r) {
  const cr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.arcTo(x + w, y, x + w, y + cr, cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.arcTo(x + w, y + h, x + w - cr, y + h, cr);
  ctx.lineTo(x + cr, y + h);
  ctx.arcTo(x, y + h, x, y + h - cr, cr);
  ctx.lineTo(x, y + cr);
  ctx.arcTo(x, y, x + cr, y, cr);
  ctx.closePath();
}

export function computeViewport(canvasWidth, canvasHeight, world) {
  const availW = Math.max(40, canvasWidth);
  const availH = Math.max(40, canvasHeight);
  // Rotate canonical 16:9 lot by 90 deg on tall portrait screens so phones fill the display proportionally.
  const rotated = availH > availW * 1.15 && world.width > world.height;
  const effW = rotated ? world.height : world.width;
  const effH = rotated ? world.width : world.height;
  const scale = Math.min(availW / effW, availH / effH);
  const offsetX = (canvasWidth - effW * scale) / 2;
  const offsetY = (canvasHeight - effH * scale) / 2;
  return { scale, offsetX, offsetY, canvasWidth, canvasHeight, rotated, world };
}

function worldToScreen(wx, wy, vp) {
  if (!vp.rotated) {
    return {
      x: vp.offsetX + wx * vp.scale,
      y: vp.offsetY + wy * vp.scale,
    };
  }
  // Rotated 90 deg CW: (wx, wy) -> (world.height - wy, wx)
  return {
    x: vp.offsetX + (vp.world.height - wy) * vp.scale,
    y: vp.offsetY + wx * vp.scale,
  };
}

export function screenToWorld(sx, sy, vp) {
  if (!vp.rotated) {
    return {
      x: (sx - vp.offsetX) / vp.scale,
      y: (sy - vp.offsetY) / vp.scale,
    };
  }
  return {
    x: (sy - vp.offsetY) / vp.scale,
    y: vp.world.height - (sx - vp.offsetX) / vp.scale,
  };
}

export function screenDeltaToWorld(dx, dy, vp) {
  if (!vp.rotated) {
    return { x: dx / vp.scale, y: dy / vp.scale };
  }
  return { x: dy / vp.scale, y: -dx / vp.scale };
}

/**
 * Extra local rotation (0 or Math.PI) applied to the "PARK HERE" text inside
 * drawParkingSpot so that its final on-screen angle always stays upright in
 * [-pi/2, pi/2) in both landscape and 90-deg rotated portrait modes.
 */
export function spotLabelRotation(spotAngle, rotated = false) {
  const screenAngle = spotAngle + (rotated ? Math.PI / 2 : 0);
  const normScreen = Math.atan2(Math.sin(screenAngle), Math.cos(screenAngle));
  return normScreen > Math.PI / 2 - 1e-3 || normScreen < -Math.PI / 2 - 1e-3 ? Math.PI : 0;
}

/**
 * Hit-test whether a world-space point lies within the car's contour
 * (padded slightly for comfortable finger grabs on touch screens).
 */
export function isPointInCarContour(wx, wy, pose, carConfig, pad = 0.65) {
  const metrics = carMetrics(carConfig);
  const local = worldToLocal(pose, wx, wy);
  return (
    local.x >= metrics.xMin - pad &&
    local.x <= metrics.xMax + pad &&
    Math.abs(local.y) <= metrics.halfWidth + pad
  );
}

/**
 * Project a screen-space drag delta onto the car's on-screen right-hand vector
 * (the direction front wheels swivel and trajectories curve when steerDeg increases).
 * Positive result => steer right (+); negative result => steer left (-).
 */
export function computeSteerDragDelta(dxScreen, dyScreen, pose, vp) {
  const rWorldX = -Math.sin(pose.theta);
  const rWorldY = Math.cos(pose.theta);
  const rx = vp.rotated ? -rWorldY : rWorldX;
  const ry = vp.rotated ? rWorldX : rWorldY;
  return dxScreen * rx + dyScreen * ry;
}

/**
 * Project an incremental screen-space drag delta onto the exact 1-step Ackermann
 * displacement vector of the grabbed local point on the car in the selected travel
 * direction (+1 forward / -1 reverse).
 * Returns { alongMeters, stepMeters } where alongMeters > 0 advances the car 1:1
 * with the finger along straight or curved arcs, and <= 0 is ignored.
 */
export function computeGrabDragMeters(dxScreen, dyScreen, grabLocal, pose, steerDeg, direction, carConfig, vp) {
  const curPt = localToWorld(pose, grabLocal.x, grabLocal.y);
  const nextPose = advancePose(pose, steerDeg, direction * MOVE_STEP_M, carConfig);
  const nextPt = localToWorld(nextPose, grabLocal.x, grabLocal.y);
  const vx = nextPt.x - curPt.x;
  const vy = nextPt.y - curPt.y;
  const stepMeters = Math.hypot(vx, vy) || MOVE_STEP_M;
  const dw = screenDeltaToWorld(dxScreen, dyScreen, vp);
  const alongMeters = (dw.x * vx + dw.y * vy) / stepMeters;
  return { alongMeters, stepMeters };
}

function drawPolygon(ctx, points) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();
}

function drawFloorAndPerimeter(ctx, level, vp, theme) {
  const { width, height } = level.world;
  const wt = level.wallThickness;

  ctx.fillStyle = theme.floor;
  ctx.fillRect(0, 0, width, height);

  // Subtle 1 m architectural grid
  ctx.save();
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1 / vp.scale;
  ctx.beginPath();
  for (let x = Math.ceil(wt); x < width - wt; x += 1) {
    ctx.moveTo(x, wt);
    ctx.lineTo(x, height - wt);
  }
  for (let y = Math.ceil(wt); y < height - wt; y += 1) {
    ctx.moveTo(wt, y);
    ctx.lineTo(width - wt, y);
  }
  ctx.stroke();
  ctx.restore();

  // Enclosing perimeter frame
  ctx.save();
  ctx.fillStyle = theme.wallFill;
  ctx.fillRect(0, 0, width, wt);
  ctx.fillRect(0, height - wt, width, wt);
  ctx.fillRect(0, wt, wt, height - wt * 2);
  ctx.fillRect(width - wt, wt, wt, height - wt * 2);

  ctx.strokeStyle = theme.wallStroke;
  ctx.lineWidth = 1.5 / vp.scale;
  ctx.strokeRect(wt, wt, width - wt * 2, height - wt * 2);
  ctx.restore();
}

function drawParkingSpot(ctx, spot, parked, vp, theme) {
  ctx.save();
  ctx.translate(spot.x, spot.y);
  ctx.rotate(spot.angle);

  const hl = spot.length / 2;
  const hw = spot.width / 2;

  ctx.fillStyle = parked ? theme.spotFillComplete : theme.spotFill;
  ctx.fillRect(-hl, -hw, spot.length, spot.width);

  const strokeW = (parked ? 3 : 2) / vp.scale;
  const inset = strokeW / 2;
  ctx.lineWidth = strokeW;
  ctx.strokeStyle = parked ? '#86efac' : theme.spotStroke;
  ctx.strokeRect(-hl + inset, -hw + inset, spot.length - strokeW, spot.width - strokeW);

  // Keep "PARK HERE" upright in both landscape and rotated portrait views,
  // and gently faded when the car is parked inside so it doesn't clash.
  const labelFlip = spotLabelRotation(spot.angle, vp.rotated);
  if (labelFlip) {
    ctx.rotate(labelFlip);
  }
  const fontSize = Math.min(spot.width * 0.34, spot.length * 0.17);
  ctx.fillStyle = theme.spotText;
  ctx.globalAlpha = parked ? 0.32 : 0.95;
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PARK HERE', 0, 0);

  ctx.restore();
}

function drawSweptTrail(ctx, trail, cfg, vp, theme) {
  if (!trail || trail.length < 2) return;
  ctx.save();
  ctx.strokeStyle = theme.trailStroke;
  ctx.lineWidth = 2.2 / vp.scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(trail[0].x, trail[0].y);
  for (let i = 1; i < trail.length; i++) {
    ctx.lineTo(trail[i].x, trail[i].y);
  }
  ctx.stroke();

  // Faint wide swept ribbon
  ctx.strokeStyle = theme.trailFill;
  ctx.lineWidth = cfg.width * 0.85;
  ctx.stroke();
  ctx.restore();
}

function drawObstacles(ctx, level, lastHit, vp, theme) {
  ctx.save();
  for (let i = 0; i < level.obstacles.length; i++) {
    const obs = level.obstacles[i];
    const isHit = lastHit && lastHit.obstacleIndex === i;

    // Soft physical drop shadow beneath walls & pillars
    ctx.save();
    ctx.shadowColor = theme.wallShadow;
    ctx.shadowBlur = 5;
    ctx.shadowOffsetX = vp.rotated ? -2 : 2;
    ctx.shadowOffsetY = 2.5;
    if (obs.kind === 'polygon') {
      drawPolygon(ctx, obs.points);
    } else if (obs.kind === 'circle') {
      ctx.beginPath();
      ctx.arc(obs.x, obs.y, obs.radius, 0, Math.PI * 2);
    } else {
      ctx.restore();
      continue;
    }
    ctx.fillStyle = theme.wallFill;
    ctx.fill();
    ctx.restore();

    ctx.lineWidth = (isHit ? 2.8 : 1.5) / vp.scale;
    ctx.strokeStyle = isHit ? theme.wallHitStroke : theme.wallStroke;
    ctx.stroke();
  }
  ctx.restore();
}

function drawWheel(ctx, wheel, cfg, cornerRadius, highlightColor, vp) {
  const halfL = cfg.wheelDiameter / 2;
  const halfW = cfg.wheelWidth / 2;

  ctx.save();
  ctx.translate(wheel.world.x, wheel.world.y);
  ctx.rotate(wheel.worldAngle);

  const grad = ctx.createLinearGradient(-halfL, 0, halfL, 0);
  grad.addColorStop(0, '#1e2329');
  grad.addColorStop(0.22, '#3a424d');
  grad.addColorStop(0.5, '#4b5563');
  grad.addColorStop(0.78, '#3a424d');
  grad.addColorStop(1, '#1e2329');

  traceRoundedRectPath(ctx, -halfL, -halfW, cfg.wheelDiameter, cfg.wheelWidth, cornerRadius);
  ctx.fillStyle = grad;
  ctx.fill();

  const sideGrad = ctx.createLinearGradient(0, -halfW, 0, halfW);
  sideGrad.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
  sideGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.12)');
  sideGrad.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
  ctx.fillStyle = sideGrad;
  ctx.fill();

  ctx.save();
  traceRoundedRectPath(ctx, -halfL, -halfW, cfg.wheelDiameter, cfg.wheelWidth, cornerRadius);
  ctx.clip();

  ctx.strokeStyle = 'rgba(15, 18, 22, 0.65)';
  ctx.lineWidth = Math.max(0.015, 1.1 / vp.scale);
  for (const frac of [-0.26, 0.26]) {
    ctx.beginPath();
    ctx.moveTo(-halfL, halfW * frac * 2);
    ctx.lineTo(halfL, halfW * frac * 2);
    ctx.stroke();
  }

  const grooveCount = Math.max(5, Math.round(cfg.wheelDiameter / 0.11));
  ctx.strokeStyle = 'rgba(15, 18, 22, 0.55)';
  ctx.lineWidth = Math.max(0.014, 1.0 / vp.scale);
  for (let i = 1; i < grooveCount; i++) {
    const gx = -halfL + (cfg.wheelDiameter * i) / grooveCount;
    ctx.beginPath();
    ctx.moveTo(gx, -halfW);
    ctx.lineTo(gx, halfW);
    ctx.stroke();
  }
  ctx.restore();

  traceRoundedRectPath(ctx, -halfL, -halfW, cfg.wheelDiameter, cfg.wheelWidth, cornerRadius);
  ctx.lineWidth = (highlightColor ? 2.6 : 1.2) / vp.scale;
  ctx.strokeStyle = highlightColor || '#11161b';
  ctx.stroke();

  ctx.restore();
}

function drawCarBody(ctx, pose, cfg, metrics, direction, bodyHighlightColor, vp, theme) {
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.theta);

  const x0 = metrics.xMin;
  const y0 = -metrics.halfWidth;
  const L = cfg.length;
  const W = cfg.width;

  // Soft ground shadow
  ctx.save();
  ctx.shadowColor = theme.carShadow;
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;
  traceRoundedRectPath(ctx, x0, y0, L, W, metrics.bodyCornerRadius);
  ctx.fillStyle = theme.carFill;
  ctx.fill();
  ctx.restore();

  traceRoundedRectPath(ctx, x0, y0, L, W, metrics.bodyCornerRadius);
  ctx.lineWidth = (bodyHighlightColor ? 2.7 : 1.8) / vp.scale;
  ctx.strokeStyle = bodyHighlightColor || theme.carStroke;
  ctx.stroke();

  // Cabin glass
  const frontGlassX = x0 + L * 0.62;
  const rearGlassX = x0 + L * 0.2;
  const glassW = W * 0.72;
  ctx.fillStyle = theme.carGlass;
  traceRoundedRectPath(ctx, frontGlassX, -glassW / 2, L * 0.14, glassW, Math.min(0.1, W * 0.08));
  ctx.fill();
  traceRoundedRectPath(ctx, rearGlassX, -glassW * 0.45, L * 0.09, glassW * 0.9, Math.min(0.08, W * 0.06));
  ctx.fill();

  // Headlights & reverse lamps
  const lampW = Math.min(0.12, L * 0.03);
  const lampH = Math.min(0.32, W * 0.18);
  const lampY = W * 0.3;
  ctx.fillStyle = direction >= 0 ? '#fef08a' : 'rgba(254, 240, 138, 0.45)';
  ctx.fillRect(x0 + L - lampW - 0.03, -lampY - lampH / 2, lampW, lampH);
  ctx.fillRect(x0 + L - lampW - 0.03, lampY - lampH / 2, lampW, lampH);

  ctx.fillStyle = direction < 0 ? '#ffffff' : 'rgba(239, 68, 68, 0.78)';
  ctx.fillRect(x0 + 0.03, -lampY - lampH / 2, lampW, lampH);
  ctx.fillRect(x0 + 0.03, lampY - lampH / 2, lampW, lampH);

  // Direction chevron on roof
  const cx = metrics.bodyCenterX;
  const chevSize = Math.min(0.34, W * 0.2);
  ctx.strokeStyle = 'rgba(18, 52, 92, 0.72)';
  ctx.lineWidth = 2 / vp.scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (direction >= 0) {
    ctx.moveTo(cx - chevSize * 0.5, -chevSize * 0.7);
    ctx.lineTo(cx + chevSize * 0.6, 0);
    ctx.lineTo(cx - chevSize * 0.5, chevSize * 0.7);
  } else {
    ctx.moveTo(cx + chevSize * 0.5, -chevSize * 0.7);
    ctx.lineTo(cx - chevSize * 0.6, 0);
    ctx.lineTo(cx + chevSize * 0.5, chevSize * 0.7);
  }
  ctx.stroke();

  ctx.restore();
}

function drawDirectionalArc(ctx, icr, point, radius, sweepSign, sweepAngle, vp) {
  if (radius < 1e-4 || sweepAngle < 1e-4) return;
  const startAngle = Math.atan2(point.y - icr.y, point.x - icr.x);
  const endAngle = startAngle + sweepSign * sweepAngle;

  ctx.beginPath();
  ctx.arc(icr.x, icr.y, radius, startAngle, endAngle, sweepSign < 0);
  ctx.stroke();

  if (radius * sweepAngle > 0.75) {
    const arrowDist = Math.min(1.8, radius * sweepAngle * 0.55);
    const arrowAngle = startAngle + sweepSign * (arrowDist / radius);
    const ax = icr.x + Math.cos(arrowAngle) * radius;
    const ay = icr.y + Math.sin(arrowAngle) * radius;
    const tangentAngle = arrowAngle + (sweepSign > 0 ? Math.PI / 2 : -Math.PI / 2);
    const headLen = 6.5 / vp.scale;

    ctx.save();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - Math.cos(tangentAngle - 0.5) * headLen, ay - Math.sin(tangentAngle - 0.5) * headLen);
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - Math.cos(tangentAngle + 0.5) * headLen, ay - Math.sin(tangentAngle + 0.5) * headLen);
    ctx.stroke();
    ctx.restore();
  }
}

function drawDirectionalRay(ctx, origin, dirAngle, length, vp) {
  if (length < 0.02) return;
  const ex = origin.x + Math.cos(dirAngle) * length;
  const ey = origin.y + Math.sin(dirAngle) * length;
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  if (length > 0.8) {
    const arrowDist = Math.min(2.0, length * 0.45);
    const ax = origin.x + Math.cos(dirAngle) * arrowDist;
    const ay = origin.y + Math.sin(dirAngle) * arrowDist;
    const headLen = 6.5 / vp.scale;

    ctx.save();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - Math.cos(dirAngle - 0.5) * headLen, ay - Math.sin(dirAngle - 0.5) * headLen);
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - Math.cos(dirAngle + 0.5) * headLen, ay - Math.sin(dirAngle + 0.5) * headLen);
    ctx.stroke();
    ctx.restore();
  }
}

function drawImpactMarker(ctx, pt, vp) {
  if (!pt) return;
  const r = 6 / vp.scale;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, r * 1.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 2.2 / vp.scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pt.x - r * 0.65, pt.y - r * 0.65);
  ctx.lineTo(pt.x + r * 0.65, pt.y + r * 0.65);
  ctx.moveTo(pt.x + r * 0.65, pt.y - r * 0.65);
  ctx.lineTo(pt.x - r * 0.65, pt.y + r * 0.65);
  ctx.stroke();
  ctx.restore();
}

function drawTrajectoriesAndICR(ctx, pose, steerDeg, direction, cfg, level, vp, theme) {
  const state = ackermannState(pose, steerDeg, cfg);
  const extremes = extremeTrajectories(pose, steerDeg, direction, cfg);
  const maxDim = Math.hypot(level.world.width, level.world.height);

  // Predict first obstacle collision along current trajectory so arcs stop cleanly at contact!
  const lookahead = findFirstCollisionAlongArc(pose, steerDeg, direction, cfg, level, Math.min(maxDim, 18));

  ctx.save();
  ctx.beginPath();
  ctx.rect(
    level.wallThickness,
    level.wallThickness,
    level.world.width - level.wallThickness * 2,
    level.world.height - level.wallThickness * 2
  );
  ctx.clip();

  if (state.straight) {
    const dirAngle = direction >= 0 ? pose.theta : pose.theta + Math.PI;
    const travelLen = lookahead.distance;

    // Wheel paths: softer dotted lavender-purple
    ctx.save();
    ctx.strokeStyle = theme.wheelTrajectory;
    ctx.lineWidth = 1.5 / vp.scale;
    ctx.setLineDash([4 / vp.scale, 5 / vp.scale]);
    for (const w of state.wheels) {
      drawDirectionalRay(ctx, w.world, dirAngle, travelLen, vp);
    }
    ctx.restore();

    // Extreme boundary paths: vivid pink
    ctx.save();
    ctx.strokeStyle = theme.extremeTrajectory;
    ctx.lineWidth = 2.2 / vp.scale;
    ctx.setLineDash([]);
    for (const edge of extremes.edges) {
      drawDirectionalRay(ctx, edge.world, dirAngle, travelLen, vp);
    }
    ctx.restore();
  } else {
    const icr = state.icrWorld;
    const sweepSign = Math.sign(direction * state.R);
    const maxSweepAngle = Math.min(Math.PI * 1.15, lookahead.distance / Math.max(0.4, Math.abs(state.R)));

    // 1. 4 wheel trajectories (softer dotted light purple)
    ctx.save();
    ctx.strokeStyle = theme.wheelTrajectory;
    ctx.lineWidth = 1.5 / vp.scale;
    ctx.setLineDash([4 / vp.scale, 5 / vp.scale]);
    for (const w of state.wheels) {
      drawDirectionalArc(ctx, icr, w.world, w.radius, sweepSign, maxSweepAngle, vp);
    }
    ctx.restore();

    // 2. Extreme-point clearance trajectories (vivid pink)
    ctx.save();
    ctx.strokeStyle = theme.extremeTrajectory;
    ctx.lineWidth = 2.3 / vp.scale;
    ctx.setLineDash([]);
    drawDirectionalArc(ctx, icr, extremes.nearest.world, extremes.nearest.radius, sweepSign, maxSweepAngle, vp);
    drawDirectionalArc(ctx, icr, extremes.furthest.world, extremes.furthest.radius, sweepSign, maxSweepAngle, vp);

    ctx.fillStyle = theme.extremeTrajectory;
    for (const pt of [extremes.nearest.world, extremes.furthest.world]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.6 / vp.scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();

  // Draw crisp red X at first predicted obstacle contact point (if within lookahead)
  if (lookahead.hit && lookahead.contactPoint) {
    drawImpactMarker(ctx, lookahead.contactPoint, vp);
  }

  // 3. Dotted red concurrent wheel axes + ICR pill when ICR falls inside visible canvas
  if (!state.straight && state.icrWorld) {
    const icrScreen = worldToScreen(state.icrWorld.x, state.icrWorld.y, vp);
    const icrOnScreen =
      icrScreen.x >= 0 &&
      icrScreen.x <= vp.canvasWidth &&
      icrScreen.y >= 0 &&
      icrScreen.y <= vp.canvasHeight;

    if (icrOnScreen) {
      const icr = state.icrWorld;
      ctx.save();
      ctx.strokeStyle = theme.icrAxis;
      ctx.lineWidth = 1.55 / vp.scale;
      ctx.setLineDash([4 / vp.scale, 4 / vp.scale]);

      for (const w of state.wheels) {
        const dx = icr.x - w.world.x;
        const dy = icr.y - w.world.y;
        const len = Math.hypot(dx, dy) || 1;
        const ext = 0.4;
        ctx.beginPath();
        ctx.moveTo(w.world.x - (dx / len) * ext, w.world.y - (dy / len) * ext);
        ctx.lineTo(icr.x, icr.y);
        ctx.stroke();
      }

      // ICR ring & center dot
      ctx.setLineDash([]);
      const rDot = 5 / vp.scale;
      ctx.fillStyle = theme.icrHaloBg;
      ctx.beginPath();
      ctx.arc(icr.x, icr.y, rDot, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2 / vp.scale;
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();

      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(icr.x, icr.y, 2.2 / vp.scale, 0, Math.PI * 2);
      ctx.fill();

      // Upright haloed "ICR" badge (always upright even if portrait-rotated)
      ctx.save();
      ctx.translate(icr.x, icr.y);
      if (vp.rotated) ctx.rotate(-Math.PI / 2);
      const labelFont = 11 / vp.scale;
      ctx.font = `700 ${labelFont}px system-ui, -apple-system, Segoe UI, sans-serif`;
      const tw = ctx.measureText('ICR').width;
      const padX = 4 / vp.scale;
      const padY = 2.5 / vp.scale;
      const bx = 7 / vp.scale;
      const by = -16 / vp.scale;
      traceRoundedRectPath(ctx, bx - padX, by - padY, tw + padX * 2, labelFont + padY * 2, 4 / vp.scale);
      ctx.fillStyle = theme.icrHaloBg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.45)';
      ctx.lineWidth = 1 / vp.scale;
      ctx.stroke();
      ctx.fillStyle = theme.icrText;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('ICR', bx, by);
      ctx.restore();

      ctx.restore();
    }
  }
}

export function renderGame(
  canvas,
  {
    level,
    pose,
    steerDeg,
    direction,
    carConfig,
    parked,
    lastHit,
    parkingTolerance = 0.05,
    themeName = 'light',
    showTrail = false,
    trail = [],
  }
) {
  const theme = THEMES[themeName] || THEMES.light;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 800;
  const cssH = canvas.clientHeight || 450;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  ctx.fillStyle = theme.backdrop;
  ctx.fillRect(0, 0, cssW, cssH);

  const vp = computeViewport(cssW, cssH, level.world);
  ctx.translate(vp.offsetX, vp.offsetY);
  if (vp.rotated) {
    // Rotate 90 deg clockwise around top-left of fitted box
    ctx.translate(level.world.height * vp.scale, 0);
    ctx.rotate(Math.PI / 2);
  }
  ctx.scale(vp.scale, vp.scale);

  drawFloorAndPerimeter(ctx, level, vp, theme);
  drawParkingSpot(ctx, level.spot, parked, vp, theme);
  if (showTrail) {
    drawSweptTrail(ctx, trail, carConfig, vp, theme);
  }
  drawObstacles(ctx, level, lastHit, vp, theme);

  drawTrajectoriesAndICR(ctx, pose, steerDeg, direction, carConfig, level, vp, theme);

  // Subtle amber "almost in" hint when overlapping the spot but specific corner/wheel still protrudes
  const alignHint = !parked
    ? getParkingAlignmentHint(pose, steerDeg, carConfig, level.spot, parkingTolerance)
    : { nearSpot: false, protrudingParts: [] };
  const protrudingSet = new Set(alignHint.protrudingParts);

  const state = ackermannState(pose, steerDeg, carConfig);
  for (const w of state.wheels) {
    const isHit = lastHit && lastHit.partId === w.id;
    const isAmber = !isHit && protrudingSet.has(w.id);
    const hl = isHit ? '#ef4444' : isAmber ? theme.amberHint : null;
    drawWheel(ctx, w, carConfig, state.metrics.wheelCornerRadius, hl, vp);
  }

  const isBodyHit = lastHit && lastHit.partId === 'body';
  const isBodyAmber = !isBodyHit && protrudingSet.has('body');
  const bodyHl = isBodyHit ? '#dc2626' : isBodyAmber ? theme.amberHint : null;
  drawCarBody(ctx, pose, carConfig, state.metrics, direction, bodyHl, vp, theme);

  // Crisp red wheel pivot dots on top when ICR is on-screen
  if (!state.straight && state.icrWorld) {
    const icrScreen = worldToScreen(state.icrWorld.x, state.icrWorld.y, vp);
    if (icrScreen.x >= 0 && icrScreen.x <= cssW && icrScreen.y >= 0 && icrScreen.y <= cssH) {
      ctx.fillStyle = '#dc2626';
      for (const w of state.wheels) {
        ctx.beginPath();
        ctx.arc(w.world.x, w.world.y, 2.4 / vp.scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

/**
 * Recognizes double-tap (toggle direction) and triple-tap (straighten wheels)
 * gestures outside the car contour without triggering an unwanted direction
 * toggle on the 2nd tap of a triple-tap.
 */
export class OutsideTapRecognizer {
  constructor({
    onDoubleTap,
    onTripleTap,
    tapWindowMs = 300,
    maxDistancePx = 56,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancelSchedule = (id) => clearTimeout(id),
  } = {}) {
    this.onDoubleTap = onDoubleTap;
    this.onTripleTap = onTripleTap;
    this.tapWindowMs = tapWindowMs;
    this.maxDistancePx = maxDistancePx;
    this.schedule = schedule;
    this.cancelSchedule = cancelSchedule;
    this.count = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.lastTime = -Infinity;
    this.timer = null;
  }

  _clearTimer() {
    if (this.timer !== null) {
      this.cancelSchedule(this.timer);
      this.timer = null;
    }
  }

  cancel() {
    this._clearTimer();
    this.count = 0;
    this.lastTime = -Infinity;
  }

  flushPendingDoubleTap() {
    if (this.count === 2 && this.timer !== null) {
      this._clearTimer();
      this.count = 0;
      this.lastTime = -Infinity;
      this.onDoubleTap?.();
      return true;
    }
    this.cancel();
    return false;
  }

  registerTap(x, y, now = Date.now()) {
    const withinTime = now - this.lastTime <= this.tapWindowMs;
    const withinDist = Math.hypot(x - this.lastX, y - this.lastY) <= this.maxDistancePx;

    if (this.count > 0 && withinTime && withinDist) {
      this.count += 1;
    } else {
      this._clearTimer();
      this.count = 1;
    }

    this.lastX = x;
    this.lastY = y;
    this.lastTime = now;

    if (this.count === 1) {
      this._clearTimer();
      this.timer = this.schedule(() => {
        this.timer = null;
        this.count = 0;
      }, this.tapWindowMs);
      return 'single';
    }

    if (this.count === 2) {
      this._clearTimer();
      this.timer = this.schedule(() => {
        this.timer = null;
        this.count = 0;
        this.onDoubleTap?.();
      }, this.tapWindowMs);
      return 'pending-double';
    }

    this._clearTimer();
    this.count = 0;
    this.lastTime = -Infinity;
    this.onTripleTap?.();
    return 'triple';
  }
}
