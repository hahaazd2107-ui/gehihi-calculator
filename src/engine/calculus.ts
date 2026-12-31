import type Decimal from 'decimal.js';
import { trySymbolicDerivativeAt } from './cas';
import {
  CalcDecimal,
  DEC_HALF,
  DEC_TWO,
  DEC_ZERO,
  assertFiniteDecimal,
  snapZero,
} from './decimalConfig';
import { MathError } from './types';

export type ScalarFn = (x: Decimal) => Decimal;

/* ============================================================================
   1. Adaptive Gauss–Kronrod 15-point Quadrature (G7-K15)
   32-digit QUADPACK abscissae and weights, tol = 1e-12, maxDepth = 50
   ============================================================================ */

const GK15_X: readonly Decimal[] = [
  new CalcDecimal('0'),
  new CalcDecimal('0.207784955007898467600689403773245'),
  new CalcDecimal('0.405845151377397166906606412076961'), // Gauss
  new CalcDecimal('0.586087235467691130294144838258730'),
  new CalcDecimal('0.741531185599394439863864773280788'), // Gauss
  new CalcDecimal('0.864864423359769072789712788640926'),
  new CalcDecimal('0.949107912342758524526189684047851'), // Gauss
  new CalcDecimal('0.991455371120812639206854697526329'),
];

const GK15_WK: readonly Decimal[] = [
  new CalcDecimal('0.209482141084727828012999174891714'),
  new CalcDecimal('0.204432940075298892414161999234649'),
  new CalcDecimal('0.190350578064785409913256402421014'),
  new CalcDecimal('0.169004726639267902826583426598550'),
  new CalcDecimal('0.140653259715525918745189590510238'),
  new CalcDecimal('0.104790010322250183839876322541518'),
  new CalcDecimal('0.063092092629978553290700663189204'),
  new CalcDecimal('0.022935322010529224963732008058970'),
];

// 7-point Gauss weights corresponding to indices 0, 2, 4, 6
const GK15_WG: ReadonlyMap<number, Decimal> = new Map([
  [0, new CalcDecimal('0.417959183673469387755102040816327')],
  [2, new CalcDecimal('0.381830050505118944950369775488975')],
  [4, new CalcDecimal('0.279705391489276667901467771423780')],
  [6, new CalcDecimal('0.129484966168869693270611432679082')],
]);

function evalG7K15Panel(
  f: ScalarFn,
  a: Decimal,
  b: Decimal
): { k15: Decimal; error: Decimal } {
  const center = a.add(b).mul(DEC_HALF);
  const halfLen = b.sub(a).mul(DEC_HALF);

  const fCenter = assertFiniteDecimal(f(center));
  let resK = fCenter.mul(GK15_WK[0]);
  let resG = fCenter.mul(GK15_WG.get(0)!);

  for (let i = 1; i < GK15_X.length; i++) {
    const dx = halfLen.mul(GK15_X[i]);
    const fLeft = assertFiniteDecimal(f(center.sub(dx)));
    const fRight = assertFiniteDecimal(f(center.add(dx)));
    const fSum = fLeft.add(fRight);
    resK = resK.add(fSum.mul(GK15_WK[i]));
    const wg = GK15_WG.get(i);
    if (wg) {
      resG = resG.add(fSum.mul(wg));
    }
  }

  const k15 = resK.mul(halfLen);
  const g7 = resG.mul(halfLen);
  const error = k15.sub(g7).abs();
  return { k15, error };
}

export interface IntegrateOptions {
  tol?: Decimal;
  maxDepth?: number;
}

export interface IntegrateResult {
  value: Decimal;
  errorEstimate: Decimal;
  evaluations: number;
}

/**
 * Adaptive Gauss–Kronrod 15-point definite integral ∫_a^b f(x) dx
 * - Default tol = 1e-12
 * - Max recursion depth = 50
 */
export function integrateGK15(
  f: ScalarFn,
  a: Decimal,
  b: Decimal,
  options: IntegrateOptions = {}
): IntegrateResult {
  assertFiniteDecimal(a);
  assertFiniteDecimal(b);

  if (a.eq(b)) {
    return { value: DEC_ZERO, errorEstimate: DEC_ZERO, evaluations: 0 };
  }

  const sign = a.gt(b) ? -1 : 1;
  const lo = sign < 0 ? b : a;
  const hi = sign < 0 ? a : b;
  const tol = options.tol ?? new CalcDecimal('1e-12');
  const maxDepth = options.maxDepth ?? 50;

  let evalCount = 0;
  const countedF: ScalarFn = (x) => {
    evalCount++;
    return f(x);
  };

  const recurse = (
    left: Decimal,
    right: Decimal,
    localTol: Decimal,
    depth: number
  ): { val: Decimal; err: Decimal } => {
    const { k15, error } = evalG7K15Panel(countedF, left, right);

    // Stop when absolute or relative tolerance is met, interval collapsed, or depth hits maxDepth
    const relTol = k15.abs().mul(tol);
    const effectiveTol = localTol.gt(relTol) ? localTol : relTol;
    if (error.lte(effectiveTol) || depth >= maxDepth || right.sub(left).abs().lt('1e-26')) {
      return { val: k15, err: error };
    }

    const mid = left.add(right).mul(DEC_HALF);
    const halfTol = localTol.mul(DEC_HALF);
    const r1 = recurse(left, mid, halfTol, depth + 1);
    const r2 = recurse(mid, right, halfTol, depth + 1);
    return { val: r1.val.add(r2.val), err: r1.err.add(r2.err) };
  };

  const total = recurse(lo, hi, tol, 0);
  const signedVal = sign < 0 ? total.val.neg() : total.val;
  return {
    value: snapZero(signedVal),
    errorEstimate: total.err,
    evaluations: evalCount,
  };
}

/* ============================================================================
   2. Point Derivative (d/dx | x=x0)
   Priority 1: CAS symbolic differentiation (@cortex-js/compute-engine)
   Fallback:   5-point central difference + Richardson extrapolation on Decimal(30)
   ============================================================================ */

export interface DerivativeResult {
  value: Decimal;
  method: 'symbolic' | 'richardson';
  symbolicLatex?: string;
}

/**
 * 5-point central difference:
 * D(h) = (-f(x+2h) + 8f(x+h) - 8f(x-h) + f(x-2h)) / (12h)  [error O(h^4)]
 * Combined with Richardson extrapolation table (order 4, 6, 8, 10, ...) on 30-digit Decimal.
 */
export function numericalDerivativeRichardson(f: ScalarFn, x0: Decimal): Decimal {
  assertFiniteDecimal(x0);
  const scale = x0.abs().gt(1) ? x0.abs() : new CalcDecimal(1);
  let h = scale.mul(new CalcDecimal('1e-3'));

  const fivePoint = (step: Decimal): Decimal => {
    const twoH = step.mul(DEC_TWO);
    const fP2 = assertFiniteDecimal(f(x0.add(twoH)));
    const fP1 = assertFiniteDecimal(f(x0.add(step)));
    const fM1 = assertFiniteDecimal(f(x0.sub(step)));
    const fM2 = assertFiniteDecimal(f(x0.sub(twoH)));
    return fP2.neg().add(fP1.mul(8)).sub(fM1.mul(8)).add(fM2).div(step.mul(12));
  };

  const maxLevels = 8;
  const table: Decimal[][] = [];
  let best = DEC_ZERO;
  let bestErr = new CalcDecimal('1e30');

  for (let i = 0; i < maxLevels; i++) {
    const row: Decimal[] = [fivePoint(h)];
    table.push(row);

    // 5-point central difference error expansion contains h^4, h^6, h^8, ...
    // So factor for column j (1-indexed) is 2^(2*(j+1)) = 4^(j+1)
    let factor = new CalcDecimal(4);
    for (let j = 1; j <= i; j++) {
      factor = factor.mul(4); // j=1 -> 16 (eliminates O(h^4)), j=2 -> 64 (O(h^6)), ...
      const prevRow = table[i - 1];
      const extrap = row[j - 1].mul(factor).sub(prevRow[j - 1]).div(factor.sub(1));
      row.push(extrap);

      const err = extrap.sub(prevRow[j - 1]).abs();
      if (err.lt(bestErr)) {
        bestErr = err;
        best = extrap;
      }
      if (err.lt('1e-18')) {
        return snapZero(extrap);
      }
    }

    if (i === 0) {
      best = row[0];
    }
    h = h.mul(DEC_HALF);
  }

  return snapZero(best);
}

/**
 * Evaluate d/dx(f) at x0:
 * Tries symbolic CAS derivative first when `exprLatex` is provided & angle mode is radians (or non-trig),
 * otherwise falls back cleanly to 5-point central difference + Richardson extrapolation.
 */
export function differentiateAtPoint(
  f: ScalarFn,
  x0: Decimal,
  options?: { exprLatex?: string; variable?: string; allowSymbolic?: boolean }
): DerivativeResult {
  if (options?.allowSymbolic && options.exprLatex) {
    const sym = trySymbolicDerivativeAt(options.exprLatex, options.variable ?? 'x', x0);
    if (sym && sym.numericValue !== null && sym.numericValue.isFinite()) {
      // Cross-check symbolically evaluated value against 5-point numeric estimate to guard
      // against any CAS domain/convention discrepancy (e.g. log base or angle units)
      try {
        const numCheck = numericalDerivativeRichardson(f, x0);
        const scale = numCheck.abs().gt(1) ? numCheck.abs() : new CalcDecimal(1);
        if (sym.numericValue.sub(numCheck).abs().lte(scale.mul('1e-8'))) {
          return {
            value: snapZero(sym.numericValue),
            method: 'symbolic',
            symbolicLatex: sym.latex,
          };
        }
      } catch {
        return {
          value: snapZero(sym.numericValue),
          method: 'symbolic',
          symbolicLatex: sym.latex,
        };
      }
    }
  }

  return {
    value: numericalDerivativeRichardson(f, x0),
    method: 'richardson',
  };
}

/* ============================================================================
   3. SOLVE (SHIFT + CALC): Hybrid Newton–Raphson + Brent's Method + Secant
   Returns both root `x` and verification residual `L - R`.
   ============================================================================ */

export interface SolveOptions {
  initialGuess?: Decimal;
  tol?: Decimal;
  maxIterations?: number;
}

export interface SolveResult {
  root: Decimal;
  leftMinusRight: Decimal;
  iterations: number;
  method: 'newton' | 'brent' | 'secant';
  converged: boolean;
}

function tryEvalSafe(g: ScalarFn, x: Decimal): Decimal | null {
  try {
    const v = g(x);
    return v.isFinite() && !v.isNaN() ? v : null;
  } catch {
    return null;
  }
}

/** Brent's Method on a guaranteed sign-change bracket [a, b] */
function brentSolve(
  g: ScalarFn,
  aInit: Decimal,
  bInit: Decimal,
  tol: Decimal,
  maxIter: number
): SolveResult | null {
  let a = aInit;
  let b = bInit;
  let fa = tryEvalSafe(g, a);
  let fb = tryEvalSafe(g, b);
  if (!fa || !fb) return null;
  if (fa.isZero()) {
    return { root: snapZero(a), leftMinusRight: DEC_ZERO, iterations: 0, method: 'brent', converged: true };
  }
  if (fb.isZero()) {
    return { root: snapZero(b), leftMinusRight: DEC_ZERO, iterations: 0, method: 'brent', converged: true };
  }
  if (fa.mul(fb).gt(0)) return null;

  let c = a;
  let fc = fa;
  let d = b.sub(a);
  let e = d;
  const eps = new CalcDecimal('1e-26');

  for (let iter = 1; iter <= maxIter; iter++) {
    if ((fb.gt(0) && fc.gt(0)) || (fb.lt(0) && fc.lt(0))) {
      c = a;
      fc = fa;
      d = b.sub(a);
      e = d;
    }
    if (fc.abs().lt(fb.abs())) {
      a = b;
      b = c;
      c = a;
      fa = fb;
      fb = fc;
      fc = fa;
    }

    const tol1 = eps.mul(2).mul(b.abs()).add(tol.mul(DEC_HALF));
    const xm = c.sub(b).mul(DEC_HALF);

    if (xm.abs().lte(tol1) || fb.abs().lte(tol)) {
      const root = snapZero(b);
      const resid = snapZero(tryEvalSafe(g, root) ?? fb);
      return { root, leftMinusRight: resid, iterations: iter, method: 'brent', converged: true };
    }

    if (e.abs().gte(tol1) && fa.abs().gt(fb.abs())) {
      let s = fb.div(fa);
      let p: Decimal;
      let q: Decimal;
      if (a.eq(c)) {
        // Secant step
        p = xm.mul(2).mul(s);
        q = new CalcDecimal(1).sub(s);
      } else {
        // Inverse quadratic interpolation
        q = fa.div(fc);
        const r = fb.div(fc);
        p = s.mul(
          xm.mul(2).mul(q).mul(q.sub(r)).sub(b.sub(a).mul(r.sub(1)))
        );
        q = q.sub(1).mul(r.sub(1)).mul(s.sub(1));
      }
      if (p.gt(0)) q = q.neg();
      p = p.abs();

      const min1 = xm.mul(3).mul(q).sub(tol1.mul(q).abs());
      const min2 = e.mul(q).abs();
      if (p.mul(2).lt(min1.lt(min2) ? min1 : min2)) {
        e = d;
        d = p.div(q);
      } else {
        d = xm;
        e = d;
      }
    } else {
      d = xm;
      e = d;
    }

    a = b;
    fa = fb;
    if (d.abs().gt(tol1)) {
      b = b.add(d);
    } else {
      b = b.add(xm.gte(0) ? tol1 : tol1.neg());
    }
    const nextFb = tryEvalSafe(g, b);
    if (!nextFb) return null;
    fb = nextFb;
  }

  const root = snapZero(b);
  const resid = snapZero(tryEvalSafe(g, root) ?? fb);
  return {
    root,
    leftMinusRight: resid,
    iterations: maxIter,
    method: 'brent',
    converged: resid.abs().lt('1e-10'),
  };
}

/** Damped Newton–Raphson solver on 30-digit Decimal */
function newtonSolve(
  g: ScalarFn,
  x0: Decimal,
  tol: Decimal,
  maxIter: number
): SolveResult | null {
  let x = x0;
  for (let iter = 1; iter <= maxIter; iter++) {
    const fx = tryEvalSafe(g, x);
    if (!fx) return null;
    if (fx.abs().lte(tol)) {
      return {
        root: snapZero(x),
        leftMinusRight: snapZero(fx),
        iterations: iter,
        method: 'newton',
        converged: true,
      };
    }

    let dfx: Decimal;
    try {
      dfx = numericalDerivativeRichardson(g, x);
    } catch {
      return null;
    }
    if (!dfx.isFinite() || dfx.abs().lt('1e-26')) {
      return null;
    }

    const rawStep = fx.div(dfx);
    // Backtracking line search to prevent overshoot
    let lambda = new CalcDecimal(1);
    let nextX = x.sub(rawStep);
    let nextFx = tryEvalSafe(g, nextX);
    let tries = 0;
    while ((!nextFx || nextFx.abs().gt(fx.abs().mul(10))) && tries < 8) {
      lambda = lambda.mul(DEC_HALF);
      nextX = x.sub(rawStep.mul(lambda));
      nextFx = tryEvalSafe(g, nextX);
      tries++;
    }
    if (!nextFx) return null;

    const stepDiff = nextX.sub(x).abs();
    x = nextX;
    if (nextFx.abs().lte(tol) || (stepDiff.lte(tol.mul(x.abs().add(1))) && nextFx.abs().lt('1e-12'))) {
      return {
        root: snapZero(x),
        leftMinusRight: snapZero(nextFx),
        iterations: iter,
        method: 'newton',
        converged: true,
      };
    }
  }
  const finalFx = tryEvalSafe(g, x);
  if (finalFx && finalFx.abs().lt('1e-10')) {
    return {
      root: snapZero(x),
      leftMinusRight: snapZero(finalFx),
      iterations: maxIter,
      method: 'newton',
      converged: true,
    };
  }
  return null;
}

/** Secant solver fallback (especially helpful if derivative sampling hits a domain edge) */
function secantSolve(
  g: ScalarFn,
  x0: Decimal,
  x1: Decimal,
  tol: Decimal,
  maxIter: number
): SolveResult | null {
  let prev = x0;
  let curr = x1;
  let fPrev = tryEvalSafe(g, prev);
  let fCurr = tryEvalSafe(g, curr);
  if (!fPrev || !fCurr) return null;

  for (let iter = 1; iter <= maxIter; iter++) {
    if (fCurr.abs().lte(tol)) {
      return {
        root: snapZero(curr),
        leftMinusRight: snapZero(fCurr),
        iterations: iter,
        method: 'secant',
        converged: true,
      };
    }
    const denom = fCurr.sub(fPrev);
    if (denom.abs().lt('1e-28')) break;
    const next = curr.sub(fCurr.mul(curr.sub(prev)).div(denom));
    const fNext = tryEvalSafe(g, next);
    if (!fNext) break;
    prev = curr;
    fPrev = fCurr;
    curr = next;
    fCurr = fNext;
    if (fCurr.abs().lte(tol)) {
      return {
        root: snapZero(curr),
        leftMinusRight: snapZero(fCurr),
        iterations: iter,
        method: 'secant',
        converged: true,
      };
    }
  }
  if (fCurr.abs().lt('1e-10')) {
    return {
      root: snapZero(curr),
      leftMinusRight: snapZero(fCurr),
      iterations: maxIter,
      method: 'secant',
      converged: true,
    };
  }
  return null;
}

/**
 * SOLVE equation g(x) = L(x) - R(x) = 0 using hybrid Newton–Raphson + Brent + Secant.
 */
export function solveEquation(g: ScalarFn, options: SolveOptions = {}): SolveResult {
  const x0 = options.initialGuess ?? DEC_ZERO;
  const tol = options.tol ?? new CalcDecimal('1e-20');
  const maxIter = options.maxIterations ?? 80;

  // 1. Check initial guess directly
  const f0 = tryEvalSafe(g, x0);
  if (f0 && f0.abs().lte(tol)) {
    return {
      root: snapZero(x0),
      leftMinusRight: snapZero(f0),
      iterations: 0,
      method: 'newton',
      converged: true,
    };
  }

  // 2. Try damped Newton–Raphson from initial guess
  const newtonRes = newtonSolve(g, x0, tol, maxIter);
  if (newtonRes && newtonRes.converged && newtonRes.leftMinusRight.abs().lt('1e-12')) {
    return newtonRes;
  }

  // 3. Search outward for a sign-change bracket around x0 and solve with Brent's Method
  const offsets = [
    '0.05',
    '0.2',
    '0.5',
    '1',
    '2',
    '4',
    '8',
    '16',
    '32',
    '64',
    '128',
    '512',
    '2048',
    '10000',
  ];
  const samplePoints: Decimal[] = [x0];
  for (const off of offsets) {
    const d = new CalcDecimal(off);
    samplePoints.push(x0.add(d));
    samplePoints.push(x0.sub(d));
  }
  // Sort samples ascending to inspect adjacent pairs for sign changes
  samplePoints.sort((u, v) => u.cmp(v));

  let prevX: Decimal | null = null;
  let prevF: Decimal | null = null;
  for (const pt of samplePoints) {
    const val = tryEvalSafe(g, pt);
    if (!val) continue;
    if (val.abs().lte(tol)) {
      return {
        root: snapZero(pt),
        leftMinusRight: snapZero(val),
        iterations: 1,
        method: 'brent',
        converged: true,
      };
    }
    if (prevX !== null && prevF !== null && prevF.mul(val).lt(0)) {
      const brentRes = brentSolve(g, prevX, pt, tol, maxIter);
      if (brentRes && brentRes.converged) {
        return brentRes;
      }
    }
    prevX = pt;
    prevF = val;
  }

  // 4. Fallback: Secant & multi-seed Newton around x0
  const seeds = [x0.add(1), x0.sub(1), new CalcDecimal('0.5'), new CalcDecimal('2'), new CalcDecimal('-2')];
  for (const s of seeds) {
    const sec = secantSolve(g, x0, s, tol, maxIter);
    if (sec && sec.converged) return sec;
    const nw = newtonSolve(g, s, tol, maxIter);
    if (nw && nw.converged) return nw;
  }

  if (newtonRes) return newtonRes;
  throw new MathError('Can\'t Solve (Math ERROR)');
}
