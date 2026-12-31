import { formatCoordNum } from './graphMath';
import type { GeoPoint, OxyQuickCalcResult, WorldPoint } from './types';

export function dist2D(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Standard form a*x + b*y + c = 0 through two distinct points */
export function lineThroughPoints(
  p1: WorldPoint,
  p2: WorldPoint
): { a: number; b: number; c: number } | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  // Normal vector (-dy, dx)
  const a = -dy;
  const b = dx;
  const c = -(a * p1.x + b * p1.y);
  return { a, b, c };
}

/** Format general equation ax + by + c = 0 and slope-intercept form y = kx + m */
export function describeLineEquation(p1: WorldPoint, p2: WorldPoint): OxyQuickCalcResult | null {
  const eq = lineThroughPoints(p1, p2);
  if (!eq) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;

  // Normalize general form nicely
  const scale = Math.max(Math.abs(eq.a), Math.abs(eq.b));
  let a = eq.a / scale;
  let b = eq.b / scale;
  let c = eq.c / scale;
  if (a < -1e-9 || (Math.abs(a) < 1e-9 && b < 0)) {
    a = -a;
    b = -b;
    c = -c;
  }

  const parts: string[] = [];
  if (Math.abs(a) > 1e-7) {
    parts.push(`${Math.abs(a - 1) < 1e-5 ? '' : formatCoordNum(a)}x`);
  }
  if (Math.abs(b) > 1e-7) {
    const sign = parts.length === 0 ? (b < 0 ? '-' : '') : b < 0 ? ' - ' : ' + ';
    const absB = Math.abs(b);
    parts.push(`${sign}${Math.abs(absB - 1) < 1e-5 ? '' : formatCoordNum(absB)}y`);
  }
  if (Math.abs(c) > 1e-7) {
    const sign = c < 0 ? ' - ' : ' + ';
    parts.push(`${sign}${formatCoordNum(Math.abs(c))}`);
  }
  const generalForm = `${parts.join('')} = 0`;

  let slopeForm: string;
  if (Math.abs(dx) < 1e-8) {
    slopeForm = `x = ${formatCoordNum(p1.x)}`;
  } else {
    const k = dy / dx;
    const m = p1.y - k * p1.x;
    if (Math.abs(k) < 1e-7) {
      slopeForm = `y = ${formatCoordNum(m)}`;
    } else {
      const kStr = Math.abs(k - 1) < 1e-5 ? '' : Math.abs(k + 1) < 1e-5 ? '-' : formatCoordNum(k);
      const mStr = Math.abs(m) < 1e-7 ? '' : m > 0 ? ` + ${formatCoordNum(m)}` : ` - ${formatCoordNum(Math.abs(m))}`;
      slopeForm = `y = ${kStr}x${mStr}`;
    }
  }

  return {
    title: 'Phương trình đường thẳng',
    formula: generalForm,
    valueText: slopeForm,
    extraText: `Độ dài đoạn = ${formatCoordNum(dist2D(p1, p2))}`,
  };
}

/** Distance from point P to line through L1, L2 + foot of perpendicular H */
export function distancePointToLine(
  p: WorldPoint,
  l1: WorldPoint,
  l2: WorldPoint
): OxyQuickCalcResult | null {
  const dx = l2.x - l1.x;
  const dy = l2.y - l1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return null;
  const t = ((p.x - l1.x) * dx + (p.y - l1.y) * dy) / lenSq;
  const foot: WorldPoint = { x: l1.x + t * dx, y: l1.y + t * dy };
  const d = dist2D(p, foot);
  return {
    title: 'Khoảng cách điểm → đường thẳng',
    formula: `d(P, Δ) = ${formatCoordNum(d)}`,
    valueText: `Chân đường cao H(${formatCoordNum(foot.x)}, ${formatCoordNum(foot.y)})`,
    highlightSegment: { p1: p, p2: foot },
  };
}

/** Acute angle (0°..90°) between two lines (a1, b1) and (a2, b2) */
export function angleBetweenTwoLines(
  p1: WorldPoint,
  p2: WorldPoint,
  q1: WorldPoint,
  q2: WorldPoint
): OxyQuickCalcResult | null {
  const u = { x: p2.x - p1.x, y: p2.y - p1.y };
  const v = { x: q2.x - q1.x, y: q2.y - q1.y };
  const nu = Math.hypot(u.x, u.y);
  const nv = Math.hypot(v.x, v.y);
  if (nu < 1e-9 || nv < 1e-9) return null;
  const cosTheta = Math.min(1, Math.abs(u.x * v.x + u.y * v.y) / (nu * nv));
  const deg = (Math.acos(cosTheta) * 180) / Math.PI;
  return {
    title: 'Góc giữa 2 đường thẳng',
    formula: `φ = ${formatCoordNum(deg)}°`,
    valueText: `cos(φ) = ${formatCoordNum(cosTheta)}`,
  };
}

/** Measure angle ∠ABC in degrees (0°..180°) */
export function measureAngleDeg(a: WorldPoint, b: WorldPoint, c: WorldPoint): number {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const nu = Math.hypot(u.x, u.y);
  const nv = Math.hypot(v.x, v.y);
  if (nu < 1e-9 || nv < 1e-9) return 0;
  const cos = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (nu * nv)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Perpendicular bisector of segment P1-P2 as point + unit direction vector */
export function computePerpBisector(
  p1: WorldPoint,
  p2: WorldPoint
): { mid: WorldPoint; dir: WorldPoint } | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  return {
    mid: { x: 0.5 * (p1.x + p2.x), y: 0.5 * (p1.y + p2.y) },
    dir: { x: -dy / len, y: dx / len },
  };
}

/** Internal angle bisector of ∠ABC starting at vertex B */
export function computeAngleBisector(
  a: WorldPoint,
  b: WorldPoint,
  c: WorldPoint
): { origin: WorldPoint; dir: WorldPoint } | null {
  const uLen = dist2D(b, a);
  const vLen = dist2D(b, c);
  if (uLen < 1e-9 || vLen < 1e-9) return null;
  const ux = (a.x - b.x) / uLen;
  const uy = (a.y - b.y) / uLen;
  const vx = (c.x - b.x) / vLen;
  const vy = (c.y - b.y) / vLen;
  const sx = ux + vx;
  const sy = uy + vy;
  const sLen = Math.hypot(sx, sy);
  if (sLen < 1e-9) {
    // 180° straight angle -> perpendicular to BA
    return { origin: b, dir: { x: -uy, y: ux } };
  }
  return { origin: b, dir: { x: sx / sLen, y: sy / sLen } };
}

/**
 * Tangent line(s) to circle (center O, radius r) from point P:
 * - If |OP| ≈ r: 1 tangent through P perpendicular to OP
 * - If |OP| > r: 2 tangent lines through P touching circle at T1 and T2
 * - If |OP| < r: no real tangent (returns [])
 */
export function computeCircleTangents(
  center: WorldPoint,
  radius: number,
  p: WorldPoint
): Array<{ anchor: WorldPoint; dir: WorldPoint; touchPoint: WorldPoint }> {
  if (radius < 1e-9) return [];
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  const d = Math.hypot(dx, dy);

  // Point lies on circle
  if (Math.abs(d - radius) <= Math.max(0.06, radius * 0.03)) {
    const ux = dx / d;
    const uy = dy / d;
    const touch: WorldPoint = { x: center.x + ux * radius, y: center.y + uy * radius };
    return [{ anchor: touch, dir: { x: -uy, y: ux }, touchPoint: touch }];
  }

  // Point strictly inside circle -> no real tangents
  if (d < radius) return [];

  // External point -> 2 tangents via exact angle α = acos(r / d)
  const baseAngle = Math.atan2(dy, dx);
  const alpha = Math.acos(radius / d);
  const results: Array<{ anchor: WorldPoint; dir: WorldPoint; touchPoint: WorldPoint }> = [];
  for (const sign of [1, -1]) {
    const theta = baseAngle + sign * alpha;
    const touch: WorldPoint = {
      x: center.x + radius * Math.cos(theta),
      y: center.y + radius * Math.sin(theta),
    };
    const tdx = touch.x - p.x;
    const tdy = touch.y - p.y;
    const tLen = Math.hypot(tdx, tdy);
    if (tLen > 1e-9) {
      results.push({ anchor: p, dir: { x: tdx / tLen, y: tdy / tLen }, touchPoint: touch });
    }
  }
  return results;
}

/** Generate next Casio/GeoGebra alphabet point label: A, B, ..., Z, A1, B1, ... */
export function nextPointLabel(existing: readonly GeoPoint[]): string {
  const used = new Set(existing.map((p) => p.name));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let suffix = 0; suffix < 20; suffix++) {
    for (let i = 0; i < letters.length; i++) {
      const candidate = suffix === 0 ? letters[i] : `${letters[i]}${suffix}`;
      if (!used.has(candidate)) return candidate;
    }
  }
  return `P${existing.length + 1}`;
}

/* ============================================================================
   StarNote-style Snap-to-Shape Recognizer (Line / Circle / Triangle)
   ============================================================================ */

export type RecognizedShape =
  | { kind: 'segment'; p1: WorldPoint; p2: WorldPoint }
  | { kind: 'circle'; center: WorldPoint; edge: WorldPoint; radius: number }
  | { kind: 'triangle'; p1: WorldPoint; p2: WorldPoint; p3: WorldPoint }
  | { kind: 'freehand'; stroke: WorldPoint[] };

function pointToSegmentDistance(p: WorldPoint, a: WorldPoint, b: WorldPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return dist2D(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdpSimplify(pts: readonly WorldPoint[], epsilon: number): WorldPoint[] {
  if (pts.length <= 2) return [...pts];
  let maxDist = 0;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointToSegmentDistance(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = rdpSimplify(pts.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function snapWorldCoord(pt: WorldPoint, snapGrid: boolean): WorldPoint {
  if (!snapGrid) return pt;
  const rx = Math.round(pt.x * 2) / 2;
  const ry = Math.round(pt.y * 2) / 2;
  return {
    x: Math.abs(pt.x - rx) < 0.16 ? rx : pt.x,
    y: Math.abs(pt.y - ry) < 0.16 ? ry : pt.y,
  };
}

/**
 * Analyze a stylus/touch freehand stroke and auto-snap to:
 * 1. Straight Segment
 * 2. Exact Circle
 * 3. Exact Triangle
 * Falls back cleanly to smooth freehand stroke if ambiguous.
 */
export function recognizeSmartShape(
  stroke: readonly WorldPoint[],
  snapGrid: boolean
): RecognizedShape {
  if (stroke.length < 3) {
    return { kind: 'freehand', stroke: [...stroke] };
  }

  let pathLen = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < stroke.length; i++) {
    const p = stroke[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) pathLen += dist2D(stroke[i - 1], p);
  }

  const bboxDiag = Math.hypot(maxX - minX, maxY - minY);
  if (bboxDiag < 1e-4) {
    return { kind: 'freehand', stroke: [...stroke] };
  }

  const start = stroke[0];
  const end = stroke[stroke.length - 1];
  const chordLen = dist2D(start, end);

  // 1. STRAIGHT LINE / SEGMENT check
  if (chordLen > bboxDiag * 0.72 && pathLen / chordLen < 1.15) {
    let maxDev = 0;
    for (const p of stroke) {
      const d = pointToSegmentDistance(p, start, end);
      if (d > maxDev) maxDev = d;
    }
    if (maxDev / chordLen < 0.08) {
      return {
        kind: 'segment',
        p1: snapWorldCoord(start, snapGrid),
        p2: snapWorldCoord(end, snapGrid),
      };
    }
  }

  // Closed shape check (circle or triangle)
  const isClosed = chordLen < bboxDiag * 0.36 && pathLen > bboxDiag * 1.9;
  if (isClosed) {
    // 2. CIRCLE check via algebraic centroid + radial variance
    let cx = 0;
    let cy = 0;
    for (const p of stroke) {
      cx += p.x;
      cy += p.y;
    }
    cx /= stroke.length;
    cy /= stroke.length;

    // One-step Kasa algebraic circle refinement for better center accuracy on uneven sampling
    let suu = 0;
    let suv = 0;
    let svv = 0;
    let suuu = 0;
    let svvv = 0;
    let suvv = 0;
    let svuu = 0;
    for (const p of stroke) {
      const u = p.x - cx;
      const v = p.y - cy;
      suu += u * u;
      suv += u * v;
      svv += v * v;
      suuu += u * u * u;
      svvv += v * v * v;
      suvv += u * v * v;
      svuu += v * u * u;
    }
    const det = suu * svv - suv * suv;
    if (Math.abs(det) > 1e-10) {
      const rhs1 = 0.5 * (suuu + suvv);
      const rhs2 = 0.5 * (svvv + svuu);
      const uc = (rhs1 * svv - rhs2 * suv) / det;
      const vc = (suu * rhs2 - suv * rhs1) / det;
      if (Math.hypot(uc, vc) < bboxDiag * 0.45) {
        cx += uc;
        cy += vc;
      }
    }

    const radii = stroke.map((p) => Math.hypot(p.x - cx, p.y - cy));
    const meanR = radii.reduce((acc, v) => acc + v, 0) / radii.length;
    const variance = radii.reduce((acc, v) => acc + (v - meanR) ** 2, 0) / radii.length;
    const cv = Math.sqrt(variance) / Math.max(meanR, 1e-6);

    // Also check aspect ratio (not a skinny ellipse) and perimeter proximity to 2πr
    const aspect = Math.min(maxX - minX, maxY - minY) / Math.max(maxX - minX, maxY - minY, 1e-6);
    const perimeterRatio = pathLen / (2 * Math.PI * meanR);

    if (cv < 0.145 && aspect > 0.72 && perimeterRatio > 0.78 && perimeterRatio < 1.32) {
      const center = snapWorldCoord({ x: cx, y: cy }, snapGrid);
      const rClean = snapGrid && Math.abs(meanR - Math.round(meanR * 2) / 2) < 0.18
        ? Math.max(0.5, Math.round(meanR * 2) / 2)
        : meanR;
      return {
        kind: 'circle',
        center,
        edge: { x: center.x + rClean, y: center.y },
        radius: rClean,
      };
    }

    // 3. TRIANGLE check via RDP corner extraction on closed loop
    const simplified = rdpSimplify(stroke, bboxDiag * 0.085);
    // Drop closing duplicate vertex if close to first vertex
    const verts = [...simplified];
    if (verts.length >= 2 && dist2D(verts[0], verts[verts.length - 1]) < bboxDiag * 0.25) {
      verts.pop();
    }

    // If RDP produced 4 vertices due to start/end mid-edge split, merge the softest corner
    while (verts.length === 4) {
      let flattestIdx = -1;
      let flattestAngle = 0;
      for (let i = 0; i < verts.length; i++) {
        const prev = verts[(i - 1 + verts.length) % verts.length];
        const curr = verts[i];
        const next = verts[(i + 1) % verts.length];
        const ang = measureAngleDeg(prev, curr, next);
        if (ang > flattestAngle) {
          flattestAngle = ang;
          flattestIdx = i;
        }
      }
      if (flattestAngle > 145 && flattestIdx >= 0) {
        verts.splice(flattestIdx, 1);
      } else {
        break;
      }
    }

    if (verts.length === 3) {
      const [p1, p2, p3] = verts;
      const area2 = Math.abs((p2.x - p1.x) * (p3.y - p1.y) - (p3.x - p1.x) * (p2.y - p1.y));
      // Verify stroke hugs the 3 edges of the triangle
      let edgeErrSum = 0;
      for (const p of stroke) {
        const d1 = pointToSegmentDistance(p, p1, p2);
        const d2 = pointToSegmentDistance(p, p2, p3);
        const d3 = pointToSegmentDistance(p, p3, p1);
        edgeErrSum += Math.min(d1, d2, d3);
      }
      const meanEdgeErr = edgeErrSum / stroke.length;
      if (area2 > bboxDiag * bboxDiag * 0.08 && meanEdgeErr < bboxDiag * 0.08) {
        return {
          kind: 'triangle',
          p1: snapWorldCoord(p1, snapGrid),
          p2: snapWorldCoord(p2, snapGrid),
          p3: snapWorldCoord(p3, snapGrid),
        };
      }
    }
  }

  return { kind: 'freehand', stroke: [...stroke] };
}
