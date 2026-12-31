import type { AstNode } from '../engine/ast';
import { parseExpression } from '../engine/ast';
import type { EngineAngleUnit } from '../engine/types';
import type { AsymptoteInfo, FeaturePoint, GraphFunction } from './types';

export type CompiledRealFn = (x: number) => number;

const RAD_PER_DEG = Math.PI / 180;
const RAD_PER_GRAD = Math.PI / 200;

function toRad(v: number, unit: EngineAngleUnit): number {
  if (unit === 'D') return v * RAD_PER_DEG;
  if (unit === 'G') return v * RAD_PER_GRAD;
  return v;
}

function fromRad(v: number, unit: EngineAngleUnit): number {
  if (unit === 'D') return v / RAD_PER_DEG;
  if (unit === 'G') return v / RAD_PER_GRAD;
  return v;
}

function evalNodeFast(node: AstNode, x: number, unit: EngineAngleUnit): number {
  switch (node.type) {
    case 'Number':
      return Number.parseFloat(node.raw);
    case 'Constant':
      if (node.name === 'pi') return Math.PI;
      if (node.name === 'e') return Math.E;
      return Number.NaN;
    case 'Variable': {
      const lower = node.name.toLowerCase();
      if (lower === 'x' || lower === 't') return x;
      return Number.NaN;
    }
    case 'Unary': {
      const v = evalNodeFast(node.operand, x, unit);
      return node.op === '-' ? -v : v;
    }
    case 'Postfix': {
      const v = evalNodeFast(node.operand, x, unit);
      switch (node.op) {
        case 'sq':
          return v * v;
        case 'cube':
          return v * v * v;
        case 'inv':
          return v === 0 ? Number.NaN : 1 / v;
        case '%':
          return v / 100;
        case 'deg':
          if (unit === 'D') return v;
          if (unit === 'R') return v * RAD_PER_DEG;
          return (v * 10) / 9;
        case '!': {
          if (!Number.isInteger(v) || v < 0 || v > 170) return Number.NaN;
          let r = 1;
          for (let i = 2; i <= v; i++) r *= i;
          return r;
        }
      }
      return Number.NaN;
    }
    case 'Binary': {
      const l = evalNodeFast(node.left, x, unit);
      const r = evalNodeFast(node.right, x, unit);
      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          return Math.abs(r) < 1e-14 ? Number.NaN : l / r;
        case '^': {
          if (l < 0 && !Number.isInteger(r)) {
            // Handle odd-denominator fractional powers like x^(1/3) cleanly
            const inv = 1 / r;
            if (Math.abs(inv - Math.round(inv)) < 1e-9 && Math.round(inv) % 2 !== 0) {
              return -Math.pow(-l, r);
            }
            return Number.NaN;
          }
          return Math.pow(l, r);
        }
        default:
          return Number.NaN;
      }
    }
    case 'Call': {
      const a0 = node.args[0] ? evalNodeFast(node.args[0], x, unit) : Number.NaN;
      const a1 = node.args[1] ? evalNodeFast(node.args[1], x, unit) : Number.NaN;
      switch (node.name) {
        case 'sin':
          return Math.sin(toRad(a0, unit));
        case 'cos':
          return Math.cos(toRad(a0, unit));
        case 'tan': {
          const rad = toRad(a0, unit);
          const c = Math.cos(rad);
          return Math.abs(c) < 1e-12 ? Number.NaN : Math.sin(rad) / c;
        }
        case 'asin':
        case 'arcsin':
          return Math.abs(a0) > 1 ? Number.NaN : fromRad(Math.asin(a0), unit);
        case 'acos':
        case 'arccos':
          return Math.abs(a0) > 1 ? Number.NaN : fromRad(Math.acos(a0), unit);
        case 'atan':
        case 'arctan':
          return fromRad(Math.atan(a0), unit);
        case 'sinh':
          return Math.sinh(a0);
        case 'cosh':
          return Math.cosh(a0);
        case 'tanh':
          return Math.tanh(a0);
        case 'sqrt':
          return a0 < 0 ? Number.NaN : Math.sqrt(a0);
        case 'cbrt':
          return Math.cbrt(a0);
        case 'nthroot':
          return a0 === 0 ? Number.NaN : a1 < 0 && Math.round(a0) % 2 !== 0 ? -Math.pow(-a1, 1 / a0) : Math.pow(a1, 1 / a0);
        case 'ln':
          return a0 <= 0 ? Number.NaN : Math.log(a0);
        case 'log':
          if (node.args.length === 2) {
            return a0 <= 0 || a0 === 1 || a1 <= 0 ? Number.NaN : Math.log(a1) / Math.log(a0);
          }
          return a0 <= 0 ? Number.NaN : Math.log10(a0);
        case 'logbase':
          return a0 <= 0 || a0 === 1 || a1 <= 0 ? Number.NaN : Math.log(a1) / Math.log(a0);
        case 'exp':
          return Math.exp(a0);
        case 'abs':
          return Math.abs(a0);
        case 'int':
          return Math.trunc(a0);
        case 'intg':
          return Math.floor(a0);
        default:
          return Number.NaN;
      }
    }
    default:
      return Number.NaN;
  }
}

/**
 * Compile a Casio expression (allowing optional leading "y =" or "f(x) =")
 * into a 60fps real-valued evaluator using our AST parser (zero eval!).
 */
export function compileGraphFunction(
  rawExpr: string,
  angleUnit: EngineAngleUnit = 'R'
): CompiledRealFn | null {
  let cleaned = rawExpr.trim();
  if (!cleaned) return null;
  cleaned = cleaned.replace(/^(?:y|[a-zA-Z]\s*\(\s*x\s*\))\s*=\s*/i, '');
  try {
    const ast = parseExpression(cleaned);
    return (x: number) => {
      const y = evalNodeFast(ast, x, angleUnit);
      return Number.isFinite(y) ? y : Number.NaN;
    };
  } catch {
    return null;
  }
}

export function formatCoordNum(v: number): string {
  const clean = Math.abs(v) < 1e-8 ? 0 : v;
  if (Math.abs(clean - Math.round(clean)) < 1e-5) {
    return Math.round(clean).toString();
  }
  return Number(clean.toFixed(3)).toString();
}

/** Refine a root of g(x) = 0 on [a, b] where g(a)*g(b) <= 0 via Brent-style bisection + secant */
function refineRoot(g: CompiledRealFn, aInit: number, bInit: number): number | null {
  let a = aInit;
  let b = bInit;
  let fa = g(a);
  let fb = g(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null;
  if (Math.abs(fa) < 1e-11) return a;
  if (Math.abs(fb) < 1e-11) return b;
  if (fa * fb > 0) return null;

  for (let i = 0; i < 42; i++) {
    const mid = 0.5 * (a + b);
    const fm = g(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) < 1e-11 || Math.abs(b - a) < 1e-11) {
      // Guard against vertical asymptote masquerading as sign change
      return Math.abs(fm) < 1e-3 ? mid : null;
    }
    if (fa * fm <= 0) {
      b = mid;
      fb = fm;
    } else {
      a = mid;
      fa = fm;
    }
  }
  const mid = 0.5 * (a + b);
  const fm = g(mid);
  return Number.isFinite(fm) && Math.abs(fm) < 1e-3 ? mid : null;
}

/** Refine vertical asymptote x_v on [a, b] where |f(x)| blows up */
function refinePole(f: CompiledRealFn, aInit: number, bInit: number): number | null {
  let a = aInit;
  let b = bInit;
  for (let i = 0; i < 36; i++) {
    const mid = 0.5 * (a + b);
    const fa = Math.abs(f(a));
    const fb = Math.abs(f(b));
    const fm = f(mid);
    if (!Number.isFinite(fm)) {
      // Refine around NaN gap
      const l = f(0.5 * (a + mid));
      const r = f(0.5 * (mid + b));
      if (!Number.isFinite(l)) b = mid;
      else if (!Number.isFinite(r)) a = mid;
      else return mid;
      continue;
    }
    if (fa > fb) {
      b = mid;
    } else {
      a = mid;
    }
    if (Math.abs(b - a) < 1e-8) break;
  }
  const xv = 0.5 * (a + b);
  const leftVal = f(xv - 1e-5);
  const rightVal = f(xv + 1e-5);
  const maxMag = Math.max(
    Number.isFinite(leftVal) ? Math.abs(leftVal) : 1e9,
    Number.isFinite(rightVal) ? Math.abs(rightVal) : 1e9
  );
  return maxMag > 80 ? xv : null;
}

/** Golden-section refinement for local min or max on [a, b] */
function refineExtremum(f: CompiledRealFn, aInit: number, bInit: number, isMax: boolean): number | null {
  const phi = (Math.sqrt(5) - 1) / 2;
  let a = aInit;
  let b = bInit;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = f(c);
  let fd = f(d);
  if (!Number.isFinite(fc) || !Number.isFinite(fd)) return null;

  for (let i = 0; i < 42; i++) {
    const betterLeft = isMax ? fc > fd : fc < fd;
    if (betterLeft) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = f(d);
    }
    if (!Number.isFinite(fc) || !Number.isFinite(fd)) return null;
    if (Math.abs(b - a) < 1e-9) break;
  }
  const x = 0.5 * (a + b);
  const y = f(x);
  if (!Number.isFinite(y)) return null;
  // Verify smoothness (not a jump discontinuity)
  const h = 1e-5;
  const yl = f(x - h);
  const yr = f(x + h);
  if (!Number.isFinite(yl) || !Number.isFinite(yr)) return null;
  if (Math.abs(yl - yr) > 1e-2) return null;
  return x;
}

/** Detect vertical and horizontal/oblique asymptotes within [minX, maxX] */
export function detectAsymptotes(
  f: CompiledRealFn,
  minX: number,
  maxX: number,
  viewHeightWorld: number
): AsymptoteInfo {
  const verticals: number[] = [];
  const samples = 320;
  const dx = (maxX - minX) / samples;
  const jumpThreshold = Math.max(20, viewHeightWorld * 3.5);

  let prevX = minX;
  let prevY = f(prevX);

  for (let i = 1; i <= samples; i++) {
    const x = minX + i * dx;
    const y = f(x);
    const jump =
      (!Number.isFinite(y) && Number.isFinite(prevY) && Math.abs(prevY) > 15) ||
      (!Number.isFinite(prevY) && Number.isFinite(y) && Math.abs(y) > 15) ||
      (Number.isFinite(prevY) &&
        Number.isFinite(y) &&
        Math.sign(prevY) !== Math.sign(y) &&
        Math.abs(y - prevY) > jumpThreshold);

    if (jump) {
      const pole = refinePole(f, prevX, x);
      if (
        pole !== null &&
        pole > minX &&
        pole < maxX &&
        !verticals.some((v) => Math.abs(v - pole) < dx * 1.5)
      ) {
        // Snap near clean numbers like 1, -1, 0, pi/2
        const nearestInt = Math.round(pole);
        const cleanPole = Math.abs(pole - nearestInt) < 1e-4 ? nearestInt : pole;
        verticals.push(cleanPole);
      }
    }
    prevX = x;
    prevY = y;
  }

  // Detect horizontal / oblique asymptotes at ±∞ (y = m*x + b)
  const obliques: Array<{ m: number; b: number; label: string }> = [];
  const probeOblique = (sign: 1 | -1) => {
    const x1 = sign * 2500;
    const x2 = sign * 5000;
    const x3 = sign * 10000;
    const y1 = f(x1);
    const y2 = f(x2);
    const y3 = f(x3);
    if (!Number.isFinite(y1) || !Number.isFinite(y2) || !Number.isFinite(y3)) return;
    const m1 = (y2 - y1) / (x2 - x1);
    const m2 = (y3 - y2) / (x3 - x2);
    if (!Number.isFinite(m1) || !Number.isFinite(m2)) return;
    if (Math.abs(m2 - m1) > 1e-3 || Math.abs(m2) > 50) return;

    const b1 = y2 - m2 * x2;
    const b2 = y3 - m2 * x3;
    if (!Number.isFinite(b1) || !Number.isFinite(b2) || Math.abs(b2 - b1) > 0.05) return;

    // Avoid marking linear functions y = m*x + b as their own asymptote!
    const testMid = f(sign * 2.345);
    const lineMid = m2 * (sign * 2.345) + b2;
    const testMid2 = f(sign * 5.678);
    const lineMid2 = m2 * (sign * 5.678) + b2;
    if (
      Number.isFinite(testMid) &&
      Number.isFinite(testMid2) &&
      Math.abs(testMid - lineMid) < 1e-5 &&
      Math.abs(testMid2 - lineMid2) < 1e-5
    ) {
      return;
    }

    const m = Math.abs(m2) < 1e-4 ? 0 : Math.abs(m2 - Math.round(m2)) < 1e-3 ? Math.round(m2) : m2;
    const b = Math.abs(b2) < 1e-4 ? 0 : Math.abs(b2 - Math.round(b2)) < 1e-3 ? Math.round(b2) : b2;
    if (obliques.some((o) => Math.abs(o.m - m) < 1e-2 && Math.abs(o.b - b) < 1e-2)) return;

    const label =
      m === 0
        ? `y = ${formatCoordNum(b)}`
        : b === 0
          ? `y = ${m === 1 ? '' : m === -1 ? '-' : formatCoordNum(m)}x`
          : `y = ${m === 1 ? '' : m === -1 ? '-' : formatCoordNum(m)}x ${b > 0 ? '+' : '-'} ${formatCoordNum(Math.abs(b))}`;
    obliques.push({ m, b, label });
  };

  probeOblique(1);
  probeOblique(-1);

  return { verticals, obliques };
}

/**
 * Compute all smart feature points visible in [minX, maxX] × [minY, maxY]:
 * - Oy intercepts
 * - Ox roots
 * - Local maxima & minima (cực đại, cực tiểu)
 * - Pairwise intersections between visible functions
 */
export function computeGraphFeaturePoints(
  funcs: readonly GraphFunction[],
  compiledMap: ReadonlyMap<string, CompiledRealFn>,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): FeaturePoint[] {
  const points: FeaturePoint[] = [];
  const samples = 260;
  const dx = (maxX - minX) / samples;
  const ySpan = Math.max(1, maxY - minY);

  const pushUnique = (pt: FeaturePoint) => {
    if (pt.x < minX || pt.x > maxX || pt.y < minY - ySpan * 0.1 || pt.y > maxY + ySpan * 0.1) {
      return;
    }
    const dup = points.some(
      (p) => p.kind === pt.kind && Math.hypot(p.x - pt.x, p.y - pt.y) < dx * 1.2
    );
    if (!dup) points.push(pt);
  };

  const visible = funcs.filter((fn) => fn.visible && compiledMap.has(fn.id));

  for (const fn of visible) {
    const f = compiledMap.get(fn.id)!;

    // 1. Oy intercept (0, f(0))
    if (minX <= 0 && maxX >= 0) {
      const y0 = f(0);
      if (Number.isFinite(y0) && y0 >= minY && y0 <= maxY) {
        pushUnique({
          x: 0,
          y: y0,
          kind: 'intercept-oy',
          label: `Giao Oy (0, ${formatCoordNum(y0)})`,
          color: fn.color,
        });
      }
    }

    // 2. Sample along [minX, maxX] for roots & extrema
    const xs: number[] = new Array(samples + 1);
    const ys: number[] = new Array(samples + 1);
    for (let i = 0; i <= samples; i++) {
      xs[i] = minX + i * dx;
      ys[i] = f(xs[i]);
    }

    for (let i = 1; i <= samples; i++) {
      const yPrev = ys[i - 1];
      const yCurr = ys[i];
      // Ox root via sign change (skip huge asymptote jumps)
      if (
        Number.isFinite(yPrev) &&
        Number.isFinite(yCurr) &&
        Math.abs(yCurr - yPrev) < ySpan * 2.5
      ) {
        if (yPrev === 0) {
          pushUnique({
            x: xs[i - 1],
            y: 0,
            kind: 'root-ox',
            label: `Giao Ox (${formatCoordNum(xs[i - 1])}, 0)`,
            color: fn.color,
          });
        } else if (yPrev * yCurr < 0) {
          const r = refineRoot(f, xs[i - 1], xs[i]);
          if (r !== null) {
            pushUnique({
              x: r,
              y: 0,
              kind: 'root-ox',
              label: `Giao Ox (${formatCoordNum(r)}, 0)`,
              color: fn.color,
            });
          }
        }
      }

      // Local extrema via 3-point stencil
      if (i >= 2) {
        const y0 = ys[i - 2];
        const y1 = ys[i - 1];
        const y2 = ys[i];
        if (
          Number.isFinite(y0) &&
          Number.isFinite(y1) &&
          Number.isFinite(y2) &&
          Math.abs(y1 - y0) < ySpan * 1.5 &&
          Math.abs(y2 - y1) < ySpan * 1.5
        ) {
          const isLocalMax = y1 > y0 && y1 >= y2 && (y1 > y2 || y1 > y0);
          const isLocalMin = y1 < y0 && y1 <= y2 && (y1 < y2 || y1 < y0);
          if (isLocalMax || isLocalMin) {
            const xExt = refineExtremum(f, xs[i - 2], xs[i], isLocalMax);
            if (xExt !== null) {
              const yExt = f(xExt);
              if (Number.isFinite(yExt)) {
                pushUnique({
                  x: xExt,
                  y: yExt,
                  kind: isLocalMax ? 'extremum-max' : 'extremum-min',
                  label: `${isLocalMax ? 'Cực đại' : 'Cực tiểu'} (${formatCoordNum(xExt)}, ${formatCoordNum(yExt)})`,
                  color: fn.color,
                });
                // Touching tangent root (e.g. (x - 2)^2 = 0)
                if (Math.abs(yExt) < 1e-4) {
                  pushUnique({
                    x: xExt,
                    y: 0,
                    kind: 'root-ox',
                    label: `Giao Ox (${formatCoordNum(xExt)}, 0)`,
                    color: fn.color,
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  // 3. Intersections between pairs of visible functions
  for (let a = 0; a < visible.length; a++) {
    for (let b = a + 1; b < visible.length; b++) {
      const f1 = compiledMap.get(visible[a].id)!;
      const f2 = compiledMap.get(visible[b].id)!;
      const diff: CompiledRealFn = (x) => f1(x) - f2(x);
      let prevX = minX;
      let prevD = diff(prevX);
      for (let i = 1; i <= samples; i++) {
        const x = minX + i * dx;
        const d = diff(x);
        if (
          Number.isFinite(prevD) &&
          Number.isFinite(d) &&
          Math.abs(d - prevD) < ySpan * 2.5 &&
          prevD * d <= 0
        ) {
          const xi = refineRoot(diff, prevX, x);
          if (xi !== null) {
            const yi = f1(xi);
            if (Number.isFinite(yi) && Math.abs(yi - f2(xi)) < 1e-2) {
              pushUnique({
                x: xi,
                y: yi,
                kind: 'intersection',
                label: `Giao điểm (${formatCoordNum(xi)}, ${formatCoordNum(yi)})`,
                color: '#f59e0b',
              });
            }
          }
        }
        prevX = x;
        prevD = d;
      }
    }
  }

  return points;
}
