import { describe, expect, it } from 'vitest';
import {
  buildSolidPreset,
  computeAllIntersections3D,
  getPolyhedronTopology,
  intersectLinePlane,
  intersectLineSphere,
  intersectPlanePlane,
  intersectPlaneSphere,
  parsePlaneEquation,
  vecDot,
} from './geometry3d';
import type { Line3D, Plane3D, Point3D, Scene3D, Sphere3D } from './types';

describe('Canvas 3D — Oxyz Solids, Plane Parser & Intersections', () => {
  it('parses Oxyz plane equations cleanly into Ax + By + Cz + D = 0', () => {
    expect(parsePlaneEquation('x + y + z - 3 = 0')).toEqual({ a: 1, b: 1, c: 1, d: -3 });
    expect(parsePlaneEquation('2x - y + 3z = 6')).toEqual({ a: 2, b: -1, c: 3, d: -6 });
    expect(parsePlaneEquation('z = 2')).toEqual({ a: 0, b: 0, c: 1, d: -2 });
  });

  it('generates textbook polyhedra presets with valid topology & vertex labels', () => {
    const pyr4 = buildSolidPreset('pyramid4');
    expect(pyr4.points.map((p) => p.name)).toEqual(['S', 'A', 'B', 'C', 'D']);
    expect(pyr4.edges.length).toBe(8);

    const map = new Map<string, Point3D>(pyr4.points.map((p) => [p.id, p]));
    const topo = getPolyhedronTopology(pyr4.solid, map);
    expect(topo?.triangles.length).toBe(6);

    const box = buildSolidPreset('box');
    expect(box.points.length).toBe(8);
    expect(box.edges.length).toBe(12);
  });

  it('computes exact Plane ∩ Plane intersection line lying on BOTH planes', () => {
    const p1: Plane3D = { id: 'p1', name: '(P)', a: 1, b: 1, c: 1, d: -3, color: '#3b82f6', visible: true };
    const p2: Plane3D = { id: 'p2', name: '(Q)', a: 1, b: -1, c: 0, d: 0, color: '#ef4444', visible: true };
    const line = intersectPlanePlane(p1, p2);
    expect(line).not.toBeNull();
    // Test point + t*dir for t=0 and t=2 satisfies both plane equations
    for (const t of [0, 2]) {
      const x = line!.point.x + t * line!.dir.x;
      const y = line!.point.y + t * line!.dir.y;
      const z = line!.point.z + t * line!.dir.z;
      expect(Math.abs(p1.a * x + p1.b * y + p1.c * z + p1.d)).toBeLessThan(1e-10);
      expect(Math.abs(p2.a * x + p2.b * y + p2.c * z + p2.d)).toBeLessThan(1e-10);
    }
    expect(Math.abs(vecDot({ x: p1.a, y: p1.b, z: p1.c }, line!.dir))).toBeLessThan(1e-10);
  });

  it('computes exact Plane ∩ Sphere circle (x^2+y^2+z^2=25 cut by z=3 -> center (0,0,3), r=4)', () => {
    const plane: Plane3D = { id: 'p', name: '(P)', a: 0, b: 0, c: 1, d: -3, color: '#3b82f6', visible: true };
    const sphere: Sphere3D = {
      id: 's',
      name: '(S)',
      center: { x: 0, y: 0, z: 0 },
      radius: 5,
      color: '#8b5cf6',
      visible: true,
    };
    const res = intersectPlaneSphere(plane, sphere);
    expect(res?.kind).toBe('circle');
    if (res?.kind === 'circle') {
      expect(res.center.x).toBeCloseTo(0, 8);
      expect(res.center.y).toBeCloseTo(0, 8);
      expect(res.center.z).toBeCloseTo(3, 8);
      expect(res.radius).toBeCloseTo(4, 8);
    }
  });

  it('computes exact Line ∩ Plane and Line ∩ Sphere intersections together', () => {
    const line: Line3D = {
      id: 'l',
      name: 'd',
      point: { x: 0, y: 0, z: 0 },
      dir: { x: 0, y: 0, z: 1 },
      color: '#10b981',
      visible: true,
    };
    const plane: Plane3D = { id: 'p', name: '(P)', a: 0, b: 0, c: 1, d: -3, color: '#3b82f6', visible: true };
    const sphere: Sphere3D = {
      id: 's',
      name: '(S)',
      center: { x: 0, y: 0, z: 0 },
      radius: 5,
      color: '#8b5cf6',
      visible: true,
    };
    const lp = intersectLinePlane(line, plane);
    expect(lp).toEqual({ x: 0, y: 0, z: 3 });

    const ls = intersectLineSphere(line, sphere);
    expect(ls.length).toBe(2);
    expect(ls.map((p) => p.z).sort((a, b) => a - b)).toEqual([-5, 5]);

    const scene: Scene3D = { solids: [], points: [], edges: [], planes: [plane], lines: [line], spheres: [sphere] };
    const all = computeAllIntersections3D(scene);
    // 1 Line∩Plane + 2 Line∩Sphere + 1 Plane∩Sphere circle = 4 intersections
    expect(all.length).toBe(4);
  });
});
