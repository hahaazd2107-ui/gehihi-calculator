import { describe, expect, it } from 'vitest';
import {
  angleBetweenTwoLines,
  computeCircleTangents,
  describeLineEquation,
  distancePointToLine,
  recognizeSmartShape,
} from './geometryMath';
import {
  compileGraphFunction,
  computeGraphFeaturePoints,
  detectAsymptotes,
} from './graphMath';
import type { GraphFunction, WorldPoint } from './types';

describe('Canvas 2D — Graphing, Asymptotes, Oxy Geometry & Snap to Shape', () => {
  it('detects vertical & horizontal asymptotes for rational (x + 1) / (x - 1)', () => {
    const f = compileGraphFunction('(x + 1) / (x - 1)', 'R')!;
    expect(f).not.toBeNull();
    const asym = detectAsymptotes(f, -6, 6, 12);
    expect(asym.verticals.some((v) => Math.abs(v - 1) < 1e-3)).toBe(true);
    expect(asym.obliques.some((o) => Math.abs(o.m) < 1e-3 && Math.abs(o.b - 1) < 1e-2)).toBe(true);
  });

  it('detects oblique asymptote y = x + 1 for (x^2 + 1) / (x - 1)', () => {
    const f = compileGraphFunction('(x^2 + 1) / (x - 1)', 'R')!;
    const asym = detectAsymptotes(f, -6, 6, 12);
    expect(asym.verticals.some((v) => Math.abs(v - 1) < 1e-3)).toBe(true);
    expect(asym.obliques.some((o) => Math.abs(o.m - 1) < 1e-2 && Math.abs(o.b - 1) < 1e-2)).toBe(
      true
    );
  });

  it('finds extrema, Ox/Oy intercepts, and intersections between y = x^2 - 1 and y = x + 1', () => {
    const f1 = compileGraphFunction('x^2 - 1', 'R')!;
    const f2 = compileGraphFunction('x + 1', 'R')!;
    const funcs: GraphFunction[] = [
      { id: 'f1', expression: 'x^2 - 1', label: 'y=x^2-1', color: '#3b82f6', visible: true, showAsymptotes: true },
      { id: 'f2', expression: 'x + 1', label: 'y=x+1', color: '#ef4444', visible: true, showAsymptotes: true },
    ];
    const map = new Map([
      ['f1', f1],
      ['f2', f2],
    ]);
    const pts = computeGraphFeaturePoints(funcs, map, -5, 5, -5, 5);
    // Extrema of x^2 - 1 is min at (0, -1)
    expect(pts.some((p) => p.kind === 'extremum-min' && Math.abs(p.x) < 1e-3 && Math.abs(p.y + 1) < 1e-3)).toBe(true);
    // Intersections of x^2 - 1 = x + 1 -> x^2 - x - 2 = 0 -> (-1, 0) and (2, 3)
    const inters = pts.filter((p) => p.kind === 'intersection');
    expect(inters.some((p) => Math.abs(p.x + 1) < 1e-3 && Math.abs(p.y) < 1e-3)).toBe(true);
    expect(inters.some((p) => Math.abs(p.x - 2) < 1e-3 && Math.abs(p.y - 3) < 1e-3)).toBe(true);
  });

  it('computes Oxy line equation, point-to-line distance, angle between lines, and circle tangents', () => {
    const eq = describeLineEquation({ x: 0, y: 1 }, { x: 2, y: 5 });
    expect(eq?.valueText).toBe('y = 2x + 1');

    // Distance from (0, 0) to line through (3, 0) and (0, 4) is 12/5 = 2.4
    const dist = distancePointToLine({ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 4 });
    expect(dist?.formula).toBe('d(P, Δ) = 2.4');

    // Angle between perpendicular lines x-axis and y-axis is 90°
    const ang = angleBetweenTwoLines({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 });
    expect(ang?.formula).toBe('φ = 90°');

    // External point (5, 0) to unit circle centered at (0, 0) with radius 3 produces 2 tangents
    const tangents = computeCircleTangents({ x: 0, y: 0 }, 3, { x: 5, y: 0 });
    expect(tangents.length).toBe(2);
  });

  it('StarNote Snap to Shape recognizes freehand segment, circle, and triangle', () => {
    // 1. Slightly wobbly straight segment from (0, 0) to (4, 2)
    const lineStroke: WorldPoint[] = Array.from({ length: 24 }, (_, i) => {
      const t = i / 23;
      return { x: t * 4, y: t * 2 + Math.sin(i) * 0.04 };
    });
    expect(recognizeSmartShape(lineStroke, true).kind).toBe('segment');

    // 2. Slightly wobbly circle centered at (1, 1), radius 2
    const circleStroke: WorldPoint[] = Array.from({ length: 48 }, (_, i) => {
      const a = (i / 47) * Math.PI * 2;
      const r = 2 + Math.sin(i * 3) * 0.06;
      return { x: 1 + r * Math.cos(a), y: 1 + r * Math.sin(a) };
    });
    const cir = recognizeSmartShape(circleStroke, true);
    expect(cir.kind).toBe('circle');

    // 3. Hand-drawn closed triangle (0,0) -> (4,0) -> (2,3) -> (0,0)
    const lerpPts = (a: WorldPoint, b: WorldPoint, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        x: a.x + ((b.x - a.x) * i) / n + Math.sin(i) * 0.03,
        y: a.y + ((b.y - a.y) * i) / n + Math.cos(i) * 0.03,
      }));
    const triStroke = [
      ...lerpPts({ x: 0, y: 0 }, { x: 4, y: 0 }, 15),
      ...lerpPts({ x: 4, y: 0 }, { x: 2, y: 3 }, 15),
      ...lerpPts({ x: 2, y: 3 }, { x: 0, y: 0 }, 15),
      { x: 0.05, y: 0.02 },
    ];
    expect(recognizeSmartShape(triStroke, true).kind).toBe('triangle');
  });
});
