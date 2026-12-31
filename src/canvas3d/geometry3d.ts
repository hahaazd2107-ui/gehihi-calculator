import { formatCoordNum } from '../canvas2d/graphMath';
import type {
  Edge3D,
  Intersection3D,
  Line3D,
  Plane3D,
  Point3D,
  Scene3D,
  Solid3D,
  SolidKind,
  Sphere3D,
  Vec3,
} from './types';

/* ============================================================================
   Vector Math & Vietnamese THPT Oxyz ↔ Three.js Right-Handed Mapping
   Math Oxyz: Ox forward, Oy right, Oz straight UP
   Three.js:  X = mathY,  Y = mathZ, Z = mathX  (det = +1, strictly right-handed!)
   ============================================================================ */

export function mathToThreeTuple(p: Vec3): [number, number, number] {
  return [p.y, p.z, p.x];
}

export function vecAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vecScale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vecLen(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function vecNorm(v: Vec3): Vec3 | null {
  const l = vecLen(v);
  if (l < 1e-10) return null;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function formatVec3(p: Vec3): string {
  return `(${formatCoordNum(p.x)}, ${formatCoordNum(p.y)}, ${formatCoordNum(p.z)})`;
}

export function formatPlaneEq(p: Pick<Plane3D, 'a' | 'b' | 'c' | 'd'>): string {
  const terms: string[] = [];
  const pushTerm = (coeff: number, sym: string) => {
    if (Math.abs(coeff) < 1e-9) return;
    const neg = coeff < 0;
    const abs = Math.abs(coeff);
    const sign = terms.length === 0 ? (neg ? '-' : '') : neg ? ' - ' : ' + ';
    const numStr = sym && Math.abs(abs - 1) < 1e-7 ? '' : formatCoordNum(abs);
    terms.push(`${sign}${numStr}${sym}`);
  };
  pushTerm(p.a, 'x');
  pushTerm(p.b, 'y');
  pushTerm(p.c, 'z');
  pushTerm(p.d, '');
  return `${terms.length ? terms.join('') : '0'} = 0`;
}

export function formatSphereEq(s: Pick<Sphere3D, 'center' | 'radius'>): string {
  const part = (v: number, sym: string) => {
    if (Math.abs(v) < 1e-8) return `${sym}²`;
    return `(${sym} ${v > 0 ? '-' : '+'} ${formatCoordNum(Math.abs(v))})²`;
  };
  return `${part(s.center.x, 'x')} + ${part(s.center.y, 'y')} + ${part(s.center.z, 'z')} = ${formatCoordNum(s.radius * s.radius)}`;
}

/* ============================================================================
   Equation Parsers for Oxyz Analytic Geometry
   ============================================================================ */

/**
 * Parse plane equation like "x + y + z - 3 = 0", "2x - y + 3z = 6", "z = 2"
 * into { a, b, c, d } representing Ax + By + Cz + D = 0.
 */
export function parsePlaneEquation(raw: string): { a: number; b: number; c: number; d: number } | null {
  const s = raw.replace(/\s+/g, '').replace(/−/g, '-');
  if (!s) return null;
  const parts = s.split('=');
  if (parts.length > 2) return null;

  const parseSide = (side: string): { a: number; b: number; c: number; d: number } | null => {
    if (!side) return { a: 0, b: 0, c: 0, d: 0 };
    const normalized = side.startsWith('+') || side.startsWith('-') ? side : `+${side}`;
    const tokenRe = /([+-])(\d*(?:\.\d+)?)([xyzXYZ]?)/g;
    let a = 0;
    let b = 0;
    let c = 0;
    let d = 0;
    let consumed = 0;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(normalized)) !== null) {
      if (m[0].length === 0) break;
      consumed += m[0].length;
      const sign = m[1] === '-' ? -1 : 1;
      const numStr = m[2];
      const v = m[3].toLowerCase();
      if (!numStr && !v) return null;
      const val = numStr ? Number.parseFloat(numStr) : 1;
      if (!Number.isFinite(val)) return null;
      if (v === 'x') a += sign * val;
      else if (v === 'y') b += sign * val;
      else if (v === 'z') c += sign * val;
      else d += sign * val;
    }
    if (consumed !== normalized.length) return null;
    return { a, b, c, d };
  };

  const left = parseSide(parts[0]);
  const right = parts.length === 2 ? parseSide(parts[1]) : { a: 0, b: 0, c: 0, d: 0 };
  if (!left || !right) return null;

  const res = {
    a: left.a - right.a,
    b: left.b - right.b,
    c: left.c - right.c,
    d: left.d - right.d,
  };
  if (Math.hypot(res.a, res.b, res.c) < 1e-10) return null;
  return res;
}

/* ============================================================================
   Solid Geometry Mesh & Textbook Vertex Generator (with Outward CCW Winding)
   ============================================================================ */

export interface PolyhedronMeshData {
  vertices: Vec3[];
  /** Edge pairs as index tuples into vertices */
  edges: Array<[number, number]>;
  /** Outward CCW triangles as index triples into vertices */
  triangles: Array<[number, number, number]>;
}

/**
 * Guarantees every triangle of a convex solid has outward-facing CCW winding
 * relative to centroid, ensuring WebGL FrontSide depth prepass works 100% accurately.
 */
export function ensureOutwardWinding(
  vertices: readonly Vec3[],
  triangles: ReadonlyArray<[number, number, number]>
): Array<[number, number, number]> {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const v of vertices) {
    cx += v.x;
    cy += v.y;
    cz += v.z;
  }
  const centroid: Vec3 = {
    x: cx / Math.max(1, vertices.length),
    y: cy / Math.max(1, vertices.length),
    z: cz / Math.max(1, vertices.length),
  };

  return triangles.map(([i0, i1, i2]) => {
    const a = vertices[i0];
    const b = vertices[i1];
    const c = vertices[i2];
    const n = vecCross(vecSub(b, a), vecSub(c, a));
    const faceMid = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 };
    const outward = vecSub(faceMid, centroid);
    return vecDot(n, outward) < 0 ? [i0, i2, i1] : [i0, i1, i2];
  });
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function getPolyhedronTopology(solid: Solid3D, pointMap: ReadonlyMap<string, Point3D>): PolyhedronMeshData | null {
  const verts = solid.vertexIds
    .map((id) => pointMap.get(id))
    .filter((p): p is Point3D => Boolean(p))
    .map((p) => ({ x: p.x, y: p.y, z: p.z }));

  if (solid.kind === 'pyramid3' && verts.length === 4) {
    // 0:S, 1:A, 2:B, 3:C
    return {
      vertices: verts,
      edges: [
        [0, 1],
        [0, 2],
        [0, 3],
        [1, 2],
        [2, 3],
        [3, 1],
      ],
      triangles: ensureOutwardWinding(verts, [
        [1, 3, 2],
        [0, 1, 2],
        [0, 2, 3],
        [0, 3, 1],
      ]),
    };
  }

  if (solid.kind === 'pyramid4' && verts.length === 5) {
    // 0:S, 1:A, 2:B, 3:C, 4:D
    return {
      vertices: verts,
      edges: [
        [0, 1],
        [0, 2],
        [0, 3],
        [0, 4],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 1],
      ],
      triangles: ensureOutwardWinding(verts, [
        [1, 4, 3],
        [1, 3, 2],
        [0, 1, 2],
        [0, 2, 3],
        [0, 3, 4],
        [0, 4, 1],
      ]),
    };
  }

  if (solid.kind === 'prism3' && verts.length === 6) {
    // 0:A, 1:B, 2:C, 3:A', 4:B', 5:C'
    return {
      vertices: verts,
      edges: [
        [0, 1],
        [1, 2],
        [2, 0],
        [3, 4],
        [4, 5],
        [5, 3],
        [0, 3],
        [1, 4],
        [2, 5],
      ],
      triangles: ensureOutwardWinding(verts, [
        [0, 2, 1],
        [3, 4, 5],
        [0, 1, 4],
        [0, 4, 3],
        [1, 2, 5],
        [1, 5, 4],
        [2, 0, 3],
        [2, 3, 5],
      ]),
    };
  }

  if (solid.kind === 'box' && verts.length === 8) {
    // 0:A, 1:B, 2:C, 3:D, 4:A', 5:B', 6:C', 7:D'
    return {
      vertices: verts,
      edges: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [4, 5],
        [5, 6],
        [6, 7],
        [7, 4],
        [0, 4],
        [1, 5],
        [2, 6],
        [3, 7],
      ],
      triangles: ensureOutwardWinding(verts, [
        [0, 3, 2],
        [0, 2, 1],
        [4, 5, 6],
        [4, 6, 7],
        [0, 1, 5],
        [0, 5, 4],
        [1, 2, 6],
        [1, 6, 5],
        [2, 3, 7],
        [2, 7, 6],
        [3, 0, 4],
        [3, 4, 7],
      ]),
    };
  }

  return null;
}

const SOLID_COLORS: Record<SolidKind, string> = {
  pyramid3: '#3b82f6',
  pyramid4: '#2563eb',
  prism3: '#0ea5e9',
  box: '#10b981',
  sphere: '#8b5cf6',
  cone: '#f59e0b',
  cylinder: '#06b6d4',
};

const SOLID_NAMES: Record<SolidKind, string> = {
  pyramid3: 'Hình chóp S.ABC',
  pyramid4: 'Hình chóp S.ABCD',
  prism3: 'Lăng trụ ABC.A\'B\'C\'',
  box: 'Hình hộp ABCD.A\'B\'C\'D\'',
  sphere: 'Mặt cầu tâm I',
  cone: 'Hình nón S.O',
  cylinder: 'Hình trụ O.O\'',
};

/** Build a preset 3D solid together with its labeled vertices and edges */
export function buildSolidPreset(
  kind: SolidKind,
  center: Vec3 = { x: 0, y: 0, z: 0 },
  size = 2,
  height = 3.2
): { solid: Solid3D; points: Point3D[]; edges: Edge3D[] } {
  const solidId = makeId('sol');
  const color = SOLID_COLORS[kind];
  const points: Point3D[] = [];
  const edges: Edge3D[] = [];

  const addPt = (name: string, x: number, y: number, z: number): string => {
    const id = makeId('p3');
    points.push({
      id,
      name,
      x: Number((center.x + x).toFixed(3)),
      y: Number((center.y + y).toFixed(3)),
      z: Number((center.z + z).toFixed(3)),
      color,
      solidId,
    });
    return id;
  };

  const addEdge = (i1: number, i2: number) => {
    edges.push({
      id: makeId('e3'),
      p1Id: points[i1].id,
      p2Id: points[i2].id,
      color,
      solidId,
    });
  };

  if (kind === 'pyramid3') {
    const r = size;
    addPt('S', 0, 0, height);
    addPt('A', r, 0, 0);
    addPt('B', -r * 0.5, r * 0.866, 0);
    addPt('C', -r * 0.5, -r * 0.866, 0);
    [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [2, 3],
      [3, 1],
    ].forEach(([a, b]) => addEdge(a, b));
  } else if (kind === 'pyramid4') {
    const h = size * 0.85;
    addPt('S', 0, 0, height);
    addPt('A', h, -h, 0);
    addPt('B', h, h, 0);
    addPt('C', -h, h, 0);
    addPt('D', -h, -h, 0);
    [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 1],
    ].forEach(([a, b]) => addEdge(a, b));
  } else if (kind === 'prism3') {
    const r = size * 0.9;
    addPt('A', r, 0, 0);
    addPt('B', -r * 0.5, r * 0.866, 0);
    addPt('C', -r * 0.5, -r * 0.866, 0);
    addPt("A'", r, 0, height);
    addPt("B'", -r * 0.5, r * 0.866, height);
    addPt("C'", -r * 0.5, -r * 0.866, height);
    [
      [0, 1],
      [1, 2],
      [2, 0],
      [3, 4],
      [4, 5],
      [5, 3],
      [0, 3],
      [1, 4],
      [2, 5],
    ].forEach(([a, b]) => addEdge(a, b));
  } else if (kind === 'box') {
    const h = size * 0.85;
    const zTop = height * 0.85;
    addPt('A', h, -h, 0);
    addPt('B', h, h, 0);
    addPt('C', -h, h, 0);
    addPt('D', -h, -h, 0);
    addPt("A'", h, -h, zTop);
    addPt("B'", h, h, zTop);
    addPt("C'", -h, h, zTop);
    addPt("D'", -h, -h, zTop);
    [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 4],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ].forEach(([a, b]) => addEdge(a, b));
  } else if (kind === 'sphere') {
    addPt('I', 0, 0, size);
  } else if (kind === 'cone') {
    addPt('S', 0, 0, height);
    addPt('O', 0, 0, 0);
    addEdge(0, 1); // Altitude SO (naturally dashed inside cone!)
  } else if (kind === 'cylinder') {
    addPt('O', 0, 0, 0);
    addPt("O'", 0, 0, height);
    addEdge(0, 1); // Central axis OO' (naturally dashed inside cylinder!)
  }

  const solid: Solid3D = {
    id: solidId,
    kind,
    name: SOLID_NAMES[kind],
    center,
    size,
    height,
    color,
    visible: true,
    vertexIds: points.map((p) => p.id),
  };

  return { solid, points, edges };
}

/* ============================================================================
   Analytic Geometry 3D Intersection Engine (Oxyz)
   ============================================================================ */

/** Plane ∩ Plane -> Intersection Line (Giao tuyến) */
export function intersectPlanePlane(
  p1: Plane3D,
  p2: Plane3D
): { point: Vec3; dir: Vec3 } | null {
  const n1: Vec3 = { x: p1.a, y: p1.b, z: p1.c };
  const n2: Vec3 = { x: p2.a, y: p2.b, z: p2.c };
  const cross = vecCross(n1, n2);
  const crossLenSq = vecDot(cross, cross);
  if (crossLenSq < 1e-12) return null; // parallel or coincident

  // Minimum-norm point on both planes:
  // p = ((-d1 * n2 + d2 * n1) × cross) / |cross|^2
  // Wait: verify standard formula: n1·p = -d1, n2·p = -d2, cross·p = 0
  // Let p = α*n1 + β*n2:
  // α(n1·n1) + β(n1·n2) = -d1
  // α(n1·n2) + β(n2·n2) = -d2
  const n11 = vecDot(n1, n1);
  const n12 = vecDot(n1, n2);
  const n22 = vecDot(n2, n2);
  const det = n11 * n22 - n12 * n12;
  if (Math.abs(det) < 1e-12) return null;

  const alpha = (-p1.d * n22 + p2.d * n12) / det;
  const beta = (-p2.d * n11 + p1.d * n12) / det;
  const point = vecAdd(vecScale(n1, alpha), vecScale(n2, beta));
  const dir = vecNorm(cross)!;
  return { point, dir };
}

/** Line ∩ Plane -> Intersection Point (Giao điểm) */
export function intersectLinePlane(line: Line3D, plane: Plane3D): Vec3 | null {
  const n: Vec3 = { x: plane.a, y: plane.b, z: plane.c };
  const denom = vecDot(n, line.dir);
  if (Math.abs(denom) < 1e-10) return null; // parallel or contained
  const t = -(vecDot(n, line.point) + plane.d) / denom;
  return vecAdd(line.point, vecScale(line.dir, t));
}

/** Line ∩ Sphere -> 0, 1 (tangent), or 2 intersection points */
export function intersectLineSphere(line: Line3D, sphere: Sphere3D): Vec3[] {
  const oc = vecSub(line.point, sphere.center);
  const a = vecDot(line.dir, line.dir);
  if (a < 1e-12) return [];
  const b = 2 * vecDot(oc, line.dir);
  const c = vecDot(oc, oc) - sphere.radius * sphere.radius;
  const disc = b * b - 4 * a * c;
  if (disc < -1e-8) return [];
  if (Math.abs(disc) <= 1e-8) {
    const t = -b / (2 * a);
    return [vecAdd(line.point, vecScale(line.dir, t))];
  }
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  return [vecAdd(line.point, vecScale(line.dir, t1)), vecAdd(line.point, vecScale(line.dir, t2))];
}

/** Plane ∩ Sphere -> Intersection Circle (or tangent point) */
export function intersectPlaneSphere(
  plane: Plane3D,
  sphere: Sphere3D
): { kind: 'circle'; center: Vec3; normal: Vec3; radius: number } | { kind: 'point'; position: Vec3 } | null {
  const n: Vec3 = { x: plane.a, y: plane.b, z: plane.c };
  const nLenSq = vecDot(n, n);
  if (nLenSq < 1e-12) return null;
  const nLen = Math.sqrt(nLenSq);
  const signedVal = vecDot(n, sphere.center) + plane.d;
  const dist = Math.abs(signedVal) / nLen;
  if (dist > sphere.radius + 1e-6) return null;

  const foot = vecSub(sphere.center, vecScale(n, signedVal / nLenSq));
  if (Math.abs(dist - sphere.radius) <= 1e-6) {
    return { kind: 'point', position: foot };
  }
  const r = Math.sqrt(Math.max(0, sphere.radius * sphere.radius - dist * dist));
  return {
    kind: 'circle',
    center: foot,
    normal: vecScale(n, 1 / nLen),
    radius: r,
  };
}

/** Sphere ∩ Sphere -> Intersection Circle (or tangent point) */
export function intersectSphereSphere(
  s1: Sphere3D,
  s2: Sphere3D
): { kind: 'circle'; center: Vec3; normal: Vec3; radius: number } | { kind: 'point'; position: Vec3 } | null {
  const delta = vecSub(s2.center, s1.center);
  const d = vecLen(delta);
  if (d < 1e-9) return null;
  if (d > s1.radius + s2.radius + 1e-6) return null;
  if (d < Math.abs(s1.radius - s2.radius) - 1e-6) return null;

  const normal = vecScale(delta, 1 / d);
  const a = (s1.radius * s1.radius - s2.radius * s2.radius + d * d) / (2 * d);
  const center = vecAdd(s1.center, vecScale(normal, a));
  const hSq = s1.radius * s1.radius - a * a;
  if (hSq <= 1e-7) {
    return { kind: 'point', position: center };
  }
  return { kind: 'circle', center, normal, radius: Math.sqrt(hSq) };
}

/** Compute ALL active Oxyz intersections for planes, lines, and spheres */
export function computeAllIntersections3D(scene: Scene3D): Intersection3D[] {
  const out: Intersection3D[] = [];
  const planes = scene.planes.filter((p) => p.visible);
  const lines = scene.lines.filter((l) => l.visible);
  const spheres = scene.spheres.filter((s) => s.visible);

  // 1. Plane ∩ Plane (Giao tuyến)
  for (let i = 0; i < planes.length; i++) {
    for (let j = i + 1; j < planes.length; j++) {
      const res = intersectPlanePlane(planes[i], planes[j]);
      if (res) {
        out.push({
          id: `pp-${planes[i].id}-${planes[j].id}`,
          kind: 'line',
          point: res.point,
          dir: res.dir,
          label: `${planes[i].name} ∩ ${planes[j].name}`,
          detail: `Giao tuyến qua ${formatVec3(res.point)}, u=${formatVec3(res.dir)}`,
          color: '#f59e0b',
        });
      }
    }
  }

  // 2. Line ∩ Plane (Giao điểm)
  for (const line of lines) {
    for (const plane of planes) {
      const pt = intersectLinePlane(line, plane);
      if (pt) {
        out.push({
          id: `lp-${line.id}-${plane.id}`,
          kind: 'point',
          position: pt,
          label: `${line.name}∩${plane.name}${formatVec3(pt)}`,
          detail: `Giao điểm ${line.name} ∩ ${plane.name} = ${formatVec3(pt)}`,
          color: '#ef4444',
        });
      }
    }
  }

  // 3. Line ∩ Sphere (Giao điểm)
  for (const line of lines) {
    for (const sphere of spheres) {
      const pts = intersectLineSphere(line, sphere);
      pts.forEach((pt, idx) => {
        out.push({
          id: `ls-${line.id}-${sphere.id}-${idx}`,
          kind: 'point',
          position: pt,
          label: `M${idx + 1}${formatVec3(pt)}`,
          detail: `Giao ${line.name} ∩ ${sphere.name} = ${formatVec3(pt)}`,
          color: '#ef4444',
        });
      });
    }
  }

  // 4. Plane ∩ Sphere (Đường tròn giao tuyến / Tiếp điểm)
  for (const plane of planes) {
    for (const sphere of spheres) {
      const res = intersectPlaneSphere(plane, sphere);
      if (!res) continue;
      if (res.kind === 'point') {
        out.push({
          id: `ps-${plane.id}-${sphere.id}`,
          kind: 'point',
          position: res.position,
          label: `H${formatVec3(res.position)}`,
          detail: `Tiếp điểm ${plane.name} ∩ ${sphere.name} = ${formatVec3(res.position)}`,
          color: '#f59e0b',
        });
      } else {
        out.push({
          id: `ps-${plane.id}-${sphere.id}`,
          kind: 'circle',
          center: res.center,
          normal: res.normal,
          radius: res.radius,
          label: `${plane.name} ∩ ${sphere.name}`,
          detail: `Đường tròn tâm H${formatVec3(res.center)}, r = ${formatCoordNum(res.radius)}`,
          color: '#f59e0b',
        });
      }
    }
  }

  // 5. Sphere ∩ Sphere
  for (let i = 0; i < spheres.length; i++) {
    for (let j = i + 1; j < spheres.length; j++) {
      const res = intersectSphereSphere(spheres[i], spheres[j]);
      if (!res) continue;
      if (res.kind === 'point') {
        out.push({
          id: `ss-${spheres[i].id}-${spheres[j].id}`,
          kind: 'point',
          position: res.position,
          label: `T${formatVec3(res.position)}`,
          detail: `Tiếp điểm ${spheres[i].name} ∩ ${spheres[j].name} = ${formatVec3(res.position)}`,
          color: '#f59e0b',
        });
      } else {
        out.push({
          id: `ss-${spheres[i].id}-${spheres[j].id}`,
          kind: 'circle',
          center: res.center,
          normal: res.normal,
          radius: res.radius,
          label: `${spheres[i].name} ∩ ${spheres[j].name}`,
          detail: `Đường tròn giao tâm ${formatVec3(res.center)}, r = ${formatCoordNum(res.radius)}`,
          color: '#f59e0b',
        });
      }
    }
  }

  return out;
}
