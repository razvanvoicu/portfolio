/**
 * Exact 2D collision detection and parking-spot containment for ParkingSkill.
 *
 * Every car part (body + 4 wheels) is represented as a rounded rectangle, i.e.
 * the Minkowski sum of an inner oriented quad `verts[0..3]` and a disk of radius `r`.
 * Obstacles may be arbitrary simple polygons (including rounded walls, corner fillets,
 * and freehand pillars) or circles, plus the enclosing playfield boundary.
 */

import { ackermannState, advancePose, localToWorld } from './physics.mjs';

export function buildRoundedRect(centerX, centerY, angle, length, width, cornerRadius) {
  const r = Math.max(0, Math.min(cornerRadius, length / 2, width / 2));
  const hx = Math.max(0, length / 2 - r);
  const hy = Math.max(0, width / 2 - r);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const localCorners = [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ];
  const verts = localCorners.map(([lx, ly]) => ({
    x: centerX + lx * cos - ly * sin,
    y: centerY + lx * sin + ly * cos,
  }));

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const v of verts) {
    if (v.x < minX) minX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.x > maxX) maxX = v.x;
    if (v.y > maxY) maxY = v.y;
  }
  return {
    verts,
    r,
    aabb: { minX: minX - r, minY: minY - r, maxX: maxX + r, maxY: maxY + r },
  };
}

/**
 * Returns the 5 rounded-rectangle collision primitives of the car (body + 4 wheels).
 */
export function carCollisionParts(pose, steerDeg, cfg) {
  const state = ackermannState(pose, steerDeg, cfg);
  const { metrics, wheels } = state;
  const bodyWorldCenter = localToWorld(pose, metrics.bodyCenterX, 0);
  const parts = [
    {
      id: 'body',
      ...buildRoundedRect(
        bodyWorldCenter.x,
        bodyWorldCenter.y,
        pose.theta,
        cfg.length,
        cfg.width,
        metrics.bodyCornerRadius
      ),
    },
  ];
  for (const w of wheels) {
    parts.push({
      id: w.id,
      ...buildRoundedRect(
        w.world.x,
        w.world.y,
        w.worldAngle,
        cfg.wheelDiameter,
        cfg.wheelWidth,
        metrics.wheelCornerRadius
      ),
    });
  }
  return parts;
}

export function computePolygonAABB(points) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function aabbOverlap(a, b, margin = 0) {
  return (
    a.minX - margin <= b.maxX &&
    a.maxX + margin >= b.minX &&
    a.minY - margin <= b.maxY &&
    a.maxY + margin >= b.minY
  );
}

/**
 * Exact check whether two obstacle shapes (polygon or circle) overlap or come
 * closer than `minGap` meters.
 */
export function obstaclesOverlap(obsA, obsB, minGap = 0.08) {
  const boxA = obsA.kind === 'circle'
    ? { minX: obsA.x - obsA.radius, minY: obsA.y - obsA.radius, maxX: obsA.x + obsA.radius, maxY: obsA.y + obsA.radius }
    : (obsA.aabb || computePolygonAABB(obsA.points));
  const boxB = obsB.kind === 'circle'
    ? { minX: obsB.x - obsB.radius, minY: obsB.y - obsB.radius, maxX: obsB.x + obsB.radius, maxY: obsB.y + obsB.radius }
    : (obsB.aabb || computePolygonAABB(obsB.points));

  if (!aabbOverlap(boxA, boxB, minGap)) return false;

  if (obsA.kind === 'circle' && obsB.kind === 'circle') {
    const minDist = obsA.radius + obsB.radius + minGap;
    return Math.hypot(obsA.x - obsB.x, obsA.y - obsB.y) < minDist;
  }

  if (obsA.kind === 'polygon' && obsB.kind === 'polygon') {
    const pA = obsA.points;
    const pB = obsB.points;
    for (const p of pA) {
      if (pointInPolygon(p.x, p.y, pB)) return true;
    }
    for (const p of pB) {
      if (pointInPolygon(p.x, p.y, pA)) return true;
    }
    for (let i = 0; i < pA.length; i++) {
      const a1 = pA[i], a2 = pA[(i + 1) % pA.length];
      for (let j = 0; j < pB.length; j++) {
        const b1 = pB[j], b2 = pB[(j + 1) % pB.length];
        if (segmentsIntersect(a1, a2, b1, b2)) return true;
      }
    }
    if (minGap > 0) {
      const gapSq = minGap * minGap;
      for (const p of pA) {
        for (let j = 0; j < pB.length; j++) {
          const b1 = pB[j], b2 = pB[(j + 1) % pB.length];
          if (pointToSegmentDistSq(p.x, p.y, b1.x, b1.y, b2.x, b2.y) < gapSq) return true;
        }
      }
      for (const p of pB) {
        for (let i = 0; i < pA.length; i++) {
          const a1 = pA[i], a2 = pA[(i + 1) % pA.length];
          if (pointToSegmentDistSq(p.x, p.y, a1.x, a1.y, a2.x, a2.y) < gapSq) return true;
        }
      }
    }
    return false;
  }

  // Circle vs polygon
  const circ = obsA.kind === 'circle' ? obsA : obsB;
  const poly = obsA.kind === 'polygon' ? obsA.points : obsB.points;
  if (pointInPolygon(circ.x, circ.y, poly)) return true;
  const rSq = (circ.radius + minGap) ** 2;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (pointToSegmentDistSq(circ.x, circ.y, a.x, a.y, b.x, b.y) < rSq) return true;
  }
  return false;
}

export function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-12) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  const cx = ax + t * vx;
  const cy = ay + t * vy;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function cross2(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment(px, py, ax, ay, bx, by) {
  return (
    px >= Math.min(ax, bx) - 1e-9 &&
    px <= Math.max(ax, bx) + 1e-9 &&
    py >= Math.min(ay, by) - 1e-9 &&
    py <= Math.max(ay, by) + 1e-9
  );
}

export function segmentsIntersect(a, b, c, d) {
  const d1 = cross2(c.x, c.y, d.x, d.y, a.x, a.y);
  const d2 = cross2(c.x, c.y, d.x, d.y, b.x, b.y);
  const d3 = cross2(a.x, a.y, b.x, b.y, c.x, c.y);
  const d4 = cross2(a.x, a.y, b.x, b.y, d.x, d.y);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
      ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (Math.abs(d1) < 1e-9 && onSegment(a.x, a.y, c.x, c.y, d.x, d.y)) return true;
  if (Math.abs(d2) < 1e-9 && onSegment(b.x, b.y, c.x, c.y, d.x, d.y)) return true;
  if (Math.abs(d3) < 1e-9 && onSegment(c.x, c.y, a.x, a.y, b.x, b.y)) return true;
  if (Math.abs(d4) < 1e-9 && onSegment(d.x, d.y, a.x, a.y, b.x, b.y)) return true;
  return false;
}

export function roundedRectHitsPolygon(rr, poly, polyAABB = null) {
  const box = polyAABB || computePolygonAABB(poly);
  if (!aabbOverlap(rr.aabb, box)) return false;

  const verts = rr.verts;
  // 1. Any vertex of inner quad inside obstacle polygon?
  for (const v of verts) {
    if (pointInPolygon(v.x, v.y, poly)) return true;
  }
  // 2. Any vertex of obstacle polygon inside inner quad?
  for (const p of poly) {
    if (pointInPolygon(p.x, p.y, verts)) return true;
  }
  // 3. Any edge intersection between inner quad and obstacle polygon?
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    for (let j = 0; j < poly.length; j++) {
      const c = poly[j];
      const d = poly[(j + 1) % poly.length];
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  // 4. Minimum distance between inner quad and polygon < rr.r?
  if (rr.r > 0) {
    const rSq = rr.r * rr.r;
    for (const v of verts) {
      for (let j = 0; j < poly.length; j++) {
        const c = poly[j];
        const d = poly[(j + 1) % poly.length];
        if (pointToSegmentDistSq(v.x, v.y, c.x, c.y, d.x, d.y) < rSq) return true;
      }
    }
    for (const p of poly) {
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % verts.length];
        if (pointToSegmentDistSq(p.x, p.y, a.x, a.y, b.x, b.y) < rSq) return true;
      }
    }
  }
  return false;
}

export function roundedRectHitsCircle(rr, cx, cy, radius) {
  const totalR = rr.r + radius;
  if (
    cx + radius < rr.aabb.minX ||
    cx - radius > rr.aabb.maxX ||
    cy + radius < rr.aabb.minY ||
    cy - radius > rr.aabb.maxY
  ) {
    return false;
  }
  if (pointInPolygon(cx, cy, rr.verts)) return true;
  const totalRSq = totalR * totalR;
  for (let i = 0; i < rr.verts.length; i++) {
    const a = rr.verts[i];
    const b = rr.verts[(i + 1) % rr.verts.length];
    if (pointToSegmentDistSq(cx, cy, a.x, a.y, b.x, b.y) < totalRSq) return true;
  }
  return false;
}

/**
 * Checks whether the car (body + all 4 wheels) collides with any obstacle or leaves world bounds.
 * Returns null if clear, or `{ partId, obstacleIndex }` on collision.
 */
export function checkCarCollision(pose, steerDeg, cfg, level) {
  const parts = carCollisionParts(pose, steerDeg, cfg);
  const { width, height } = level.world;
  const pad = level.wallThickness || 0;

  for (const part of parts) {
    if (
      part.aabb.minX < pad ||
      part.aabb.maxX > width - pad ||
      part.aabb.minY < pad ||
      part.aabb.maxY > height - pad
    ) {
      return { partId: part.id, obstacleIndex: -1 };
    }
    for (let i = 0; i < level.obstacles.length; i++) {
      const obs = level.obstacles[i];
      if (obs.kind === 'circle') {
        if (roundedRectHitsCircle(part, obs.x, obs.y, obs.radius)) {
          return { partId: part.id, obstacleIndex: i };
        }
      } else if (obs.kind === 'polygon') {
        if (roundedRectHitsPolygon(part, obs.points, obs.aabb)) {
          return { partId: part.id, obstacleIndex: i };
        }
      }
    }
  }
  return null;
}

/**
 * Attempts to move the car by `ds` along its Ackermann arc, subdividing the step
 * so thin obstacles are never skipped and stopping flush on contact.
 */
export function sweepCarMove(pose, steerDeg, ds, cfg, level, substeps = 5) {
  let lastSafeT = 0;
  let lastSafePose = { ...pose };

  for (let i = 1; i <= substeps; i++) {
    const t = i / substeps;
    const candidate = advancePose(pose, steerDeg, ds * t, cfg);
    const hit = checkCarCollision(candidate, steerDeg, cfg, level);
    if (hit) {
      // Binary search for closest safe contact point between lastSafeT and t.
      let lo = lastSafeT;
      let hi = t;
      for (let iter = 0; iter < 6; iter++) {
        const mid = (lo + hi) / 2;
        const midPose = advancePose(pose, steerDeg, ds * mid, cfg);
        if (checkCarCollision(midPose, steerDeg, cfg, level)) {
          hi = mid;
        } else {
          lo = mid;
          lastSafePose = midPose;
        }
      }
      return {
        pose: lastSafePose,
        collided: true,
        hit,
        fractionMoved: lo,
      };
    }
    lastSafeT = t;
    lastSafePose = candidate;
  }

  return {
    pose: lastSafePose,
    collided: false,
    hit: null,
    fractionMoved: 1,
  };
}

/**
 * Exact check that the entire car (body rounded rectangle + all 4 angled wheels)
 * lies completely inside the designated parking spot oriented rectangle,
 * expanded by `tolerance` (meters) on each dimension.
 */
export function isCarInParkingSpot(pose, steerDeg, cfg, spot, tolerance = 0) {
  const parts = carCollisionParts(pose, steerDeg, cfg);
  const cos = Math.cos(-spot.angle);
  const sin = Math.sin(-spot.angle);
  const tol = Math.max(0, Number(tolerance) || 0);
  const halfL = (spot.length + tol) / 2;
  const halfW = (spot.width + tol) / 2;
  const eps = 1e-4;

  for (const part of parts) {
    for (const v of part.verts) {
      const dx = v.x - spot.x;
      const dy = v.y - spot.y;
      const ux = dx * cos - dy * sin;
      const uy = dx * sin + dy * cos;
      if (Math.abs(ux) + part.r > halfL + eps) return false;
      if (Math.abs(uy) + part.r > halfW + eps) return false;
    }
  }
  return true;
}

/**
 * Computes which car parts (body or specific wheels) protrude outside the parking spot
 * when the car is overlapping the spot (for the subtle "almost in" amber alignment hint).
 */
export function getParkingAlignmentHint(pose, steerDeg, cfg, spot, tolerance = 0) {
  const parts = carCollisionParts(pose, steerDeg, cfg);
  const cos = Math.cos(-spot.angle);
  const sin = Math.sin(-spot.angle);
  const tol = Math.max(0, Number(tolerance) || 0);
  const halfL = (spot.length + tol) / 2;
  const halfW = (spot.width + tol) / 2;
  const eps = 1e-4;

  // Check if the car body's center lies reasonably near/inside the spot before hinting.
  const body = parts[0];
  let bcx = 0, bcy = 0;
  for (const v of body.verts) { bcx += v.x; bcy += v.y; }
  bcx /= 4; bcy /= 4;
  const bdx = bcx - spot.x, bdy = bcy - spot.y;
  const bux = bdx * cos - bdy * sin;
  const buy = bdx * sin + bdy * cos;
  if (Math.abs(bux) > halfL * 0.85 || Math.abs(buy) > halfW * 0.95) {
    return { nearSpot: false, protrudingParts: [] };
  }

  const protrudingParts = [];
  for (const part of parts) {
    let out = false;
    for (const v of part.verts) {
      const dx = v.x - spot.x;
      const dy = v.y - spot.y;
      const ux = dx * cos - dy * sin;
      const uy = dx * sin + dy * cos;
      if (Math.abs(ux) + part.r > halfL + eps || Math.abs(uy) + part.r > halfW + eps) {
        out = true;
        break;
      }
    }
    if (out) protrudingParts.push(part.id);
  }
  return { nearSpot: true, protrudingParts };
}

/**
 * Ray/arc lookahead along the car's exact current Ackermann trajectory to find the
 * first distance `ds` (at rear-axle midpoint) where the car or any angled wheel hits an obstacle.
 * Returns `{ hit: boolean, distance: number, partId: string | null, contactPoint: {x,y} | null }`.
 */
export function findFirstCollisionAlongArc(pose, steerDeg, direction, cfg, level, maxDist = 14) {
  const step = 0.25;
  let prevSafe = 0;
  const dir = direction >= 0 ? 1 : -1;

  for (let d = step; d <= maxDist; d += step) {
    const cand = advancePose(pose, steerDeg, dir * d, cfg);
    const hit = checkCarCollision(cand, steerDeg, cfg, level);
    if (hit) {
      // Binary search for accurate first-contact distance.
      let lo = prevSafe;
      let hi = d;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        if (checkCarCollision(advancePose(pose, steerDeg, dir * mid, cfg), steerDeg, cfg, level)) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      const hitPose = advancePose(pose, steerDeg, dir * hi, cfg);
      const hitParts = carCollisionParts(hitPose, steerDeg, cfg);
      const hitPart = hitParts.find((p) => p.id === hit.partId) || hitParts[0];
      // Approximate contact point as the vertex of the colliding part closest to the hit obstacle or wall.
      let contactPoint = hitPart.verts[0];
      if (hit.obstacleIndex >= 0) {
        const obs = level.obstacles[hit.obstacleIndex];
        let bestDist = Infinity;
        for (const v of hitPart.verts) {
          for (let j = 0; j < obs.points.length; j++) {
            const a = obs.points[j], b = obs.points[(j + 1) % obs.points.length];
            const dSq = pointToSegmentDistSq(v.x, v.y, a.x, a.y, b.x, b.y);
            if (dSq < bestDist) {
              bestDist = dSq;
              contactPoint = v;
            }
          }
        }
      } else {
        // Perimeter wall contact: pick vertex closest to any outer border.
        const wt = level.wallThickness || 0;
        let bestEdge = Infinity;
        for (const v of hitPart.verts) {
          const m = Math.min(v.x - wt, level.world.width - wt - v.x, v.y - wt, level.world.height - wt - v.y);
          if (m < bestEdge) {
            bestEdge = m;
            contactPoint = v;
          }
        }
      }
      return {
        hit: true,
        distance: lo,
        partId: hit.partId,
        obstacleIndex: hit.obstacleIndex,
        contactPoint,
      };
    }
    prevSafe = d;
  }

  return { hit: false, distance: maxDist, partId: null, obstacleIndex: -1, contactPoint: null };
}

/**
 * Helper to create a rounded-rectangle polygon with per-corner arbitrary radii.
 * radii: [topLeft, topRight, bottomRight, bottomLeft] or single number.
 */
export function makeRoundedRectPolygon(x, y, width, height, radii = 0, arcSegments = 7) {
  const rArr = Array.isArray(radii) ? radii : [radii, radii, radii, radii];
  const maxR = Math.min(width, height) / 2;
  const [rTL, rTR, rBR, rBL] = rArr.map((r) => Math.max(0, Math.min(r, maxR)));
  const pts = [];

  const addCorner = (cx, cy, r, startA, endA) => {
    if (r < 1e-4) {
      pts.push({ x: cx, y: cy });
      return;
    }
    for (let i = 0; i <= arcSegments; i++) {
      const a = startA + ((endA - startA) * i) / arcSegments;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  };

  addCorner(x + rTL, y + rTL, rTL, Math.PI, Math.PI * 1.5);
  addCorner(x + width - rTR, y + rTR, rTR, -Math.PI / 2, 0);
  addCorner(x + width - rBR, y + height - rBR, rBR, 0, Math.PI / 2);
  addCorner(x + rBL, y + height - rBL, rBL, Math.PI / 2, Math.PI);

  return {
    kind: 'polygon',
    points: pts,
    aabb: computePolygonAABB(pts),
  };
}

/**
 * Helper to create a concave corner wall fillet at a rectangular boundary corner.
 * corner: 'TL' | 'TR' | 'BR' | 'BL'
 */
export function makeCornerFilletPolygon(cornerX, cornerY, radius, corner, arcSegments = 10) {
  const pts = [{ x: cornerX, y: cornerY }];
  let cx, cy, startA, endA;
  if (corner === 'TL') {
    cx = cornerX + radius; cy = cornerY + radius;
    startA = Math.PI; endA = Math.PI * 1.5;
  } else if (corner === 'TR') {
    cx = cornerX - radius; cy = cornerY + radius;
    startA = -Math.PI / 2; endA = 0;
  } else if (corner === 'BR') {
    cx = cornerX - radius; cy = cornerY - radius;
    startA = 0; endA = Math.PI / 2;
  } else {
    cx = cornerX + radius; cy = cornerY - radius;
    startA = Math.PI / 2; endA = Math.PI;
  }
  for (let i = 0; i <= arcSegments; i++) {
    const a = startA + ((endA - startA) * i) / arcSegments;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return {
    kind: 'polygon',
    points: pts,
    aabb: computePolygonAABB(pts),
  };
}

/**
 * Helper to create a smooth freehand / organic pillar polygon using harmonic radial modulation.
 */
export function makeFreehandPillarPolygon(cx, cy, baseRadius, rng, vertexCount = 28) {
  const a2 = (rng() * 0.24 + 0.06) * (rng() < 0.5 ? 1 : -1);
  const p2 = rng() * Math.PI * 2;
  const a3 = (rng() * 0.18 + 0.04) * (rng() < 0.5 ? 1 : -1);
  const p3 = rng() * Math.PI * 2;
  const a4 = (rng() * 0.1 + 0.02) * (rng() < 0.5 ? 1 : -1);
  const p4 = rng() * Math.PI * 2;
  const stretchX = 0.8 + rng() * 0.55;
  const stretchY = 0.8 + rng() * 0.55;
  const rot = rng() * Math.PI * 2;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);

  const pts = [];
  for (let i = 0; i < vertexCount; i++) {
    const t = (i / vertexCount) * Math.PI * 2;
    const mod = 1 + a2 * Math.cos(2 * t + p2) + a3 * Math.cos(3 * t + p3) + a4 * Math.cos(4 * t + p4);
    const lx = Math.cos(t) * baseRadius * mod * stretchX;
    const ly = Math.sin(t) * baseRadius * mod * stretchY;
    pts.push({
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    });
  }
  return {
    kind: 'polygon',
    points: pts,
    aabb: computePolygonAABB(pts),
    freehand: true,
  };
}
