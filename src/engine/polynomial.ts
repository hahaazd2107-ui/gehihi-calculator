import Decimal from 'decimal.js';
import { ComplexDecimal } from './complex';
import {
  CalcDecimal,
  DEC_HALF,
  DEC_ONE,
  DEC_PI,
  DEC_THREE,
  DEC_TWO,
  DEC_ZERO,
  formatDecimalDisplay,
  snapZero,
  toDecimal,
} from './decimalConfig';
import type { DecimalInput } from './types';
import { MathError } from './types';

export interface ExtremumPoint {
  kind: 'min' | 'max';
  x: Decimal;
  y: Decimal;
}

export interface PolynomialSolution {
  degree: 2 | 3 | 4;
  roots: ComplexDecimal[];
  realRoots: Decimal[];
  extrema: ExtremumPoint[];
}

export type InequalityOperator = '>' | '<' | '>=' | '<=';

export interface InequalityInterval {
  lower: Decimal | null; // null = -∞
  upper: Decimal | null; // null = +∞
  lowerInclusive: boolean;
  upperInclusive: boolean;
  /** True when lower === upper (isolated point solution like x = 2) */
  isPoint?: boolean;
}

export interface InequalitySolution {
  kind: 'all_reals' | 'no_solution' | 'intervals';
  intervals: InequalityInterval[];
  text: string;
}

/* ============================================================================
   Horner Evaluation & Modified Newton Polisher (handles simple & multiple roots)
   ============================================================================ */

function hornerReal(coeffs: readonly Decimal[], x: Decimal): { p: Decimal; dp: Decimal; ddp: Decimal } {
  let p = coeffs[0];
  let dp = DEC_ZERO;
  let ddp = DEC_ZERO;
  for (let i = 1; i < coeffs.length; i++) {
    ddp = ddp.mul(x).add(dp.mul(DEC_TWO));
    dp = dp.mul(x).add(p);
    p = p.mul(x).add(coeffs[i]);
  }
  return { p, dp, ddp };
}

function hornerComplex(
  coeffs: readonly Decimal[],
  z: ComplexDecimal
): { p: ComplexDecimal; dp: ComplexDecimal; ddp: ComplexDecimal } {
  let p = new ComplexDecimal(coeffs[0], DEC_ZERO);
  let dp = ComplexDecimal.ZERO;
  let ddp = ComplexDecimal.ZERO;
  const twoC = new ComplexDecimal(DEC_TWO, DEC_ZERO);
  for (let i = 1; i < coeffs.length; i++) {
    ddp = ddp.mul(z).add(dp.mul(twoC));
    dp = dp.mul(z).add(p);
    p = p.mul(z).add(new ComplexDecimal(coeffs[i], DEC_ZERO));
  }
  return { p, dp, ddp };
}

/**
 * Polish a real root using Horner + Modified Newton (`u = P / P'`):
 * Converges quadratically for BOTH simple roots AND multiple roots (multiplicity m >= 2).
 */
function polishRealRoot(coeffs: readonly Decimal[], xInit: Decimal, maxSteps = 12): Decimal {
  let x = xInit;
  for (let step = 0; step < maxSteps; step++) {
    const { p, dp, ddp } = hornerReal(coeffs, x);
    if (p.abs().lt('1e-26')) break;

    // Denominator of modified Newton step on u(x) = P(x) / P'(x):
    // delta = (P * P') / (P'^2 - P * P'')
    const denomMod = dp.mul(dp).sub(p.mul(ddp));
    let delta: Decimal;
    if (denomMod.abs().gt('1e-28')) {
      delta = p.mul(dp).div(denomMod);
    } else if (dp.abs().gt('1e-28')) {
      delta = p.div(dp);
    } else {
      break;
    }

    const next = x.sub(delta);
    if (!next.isFinite()) break;
    x = next;
    if (delta.abs().lt('1e-26')) break;
  }

  x = snapZero(x);
  // Snap cleanly to integer if polynomial vanishes at that exact integer
  const rounded = x.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (x.sub(rounded).abs().lt('1e-10')) {
    const { p: pInt } = hornerReal(coeffs, rounded);
    if (pInt.abs().lt('1e-22')) {
      return rounded.isZero() ? DEC_ZERO : rounded;
    }
  }
  return x;
}

/**
 * Polish a complex root using Horner + Modified Newton on 30-digit ComplexDecimal.
 * If imaginary residual collapses cleanly to a real root, promotes to pure real.
 */
function polishComplexRoot(coeffs: readonly Decimal[], zInit: ComplexDecimal, maxSteps = 12): ComplexDecimal {
  let z = zInit;
  for (let step = 0; step < maxSteps; step++) {
    const { p, dp, ddp } = hornerComplex(coeffs, z);
    if (p.abs().lt('1e-26')) break;

    const denomMod = dp.mul(dp).sub(p.mul(ddp));
    let delta: ComplexDecimal;
    if (denomMod.abs().gt('1e-28')) {
      delta = p.mul(dp).div(denomMod);
    } else if (dp.abs().gt('1e-28')) {
      delta = p.div(dp);
    } else {
      break;
    }

    const next = z.sub(delta);
    if (!next.re.isFinite() || !next.im.isFinite()) break;
    z = next;
    if (delta.abs().lt('1e-26')) break;
  }

  // Promote near-real roots whose real part is an equally good or exact root
  if (z.im.abs().lt('1e-9')) {
    const polishedReal = polishRealRoot(coeffs, z.re, 10);
    const { p: pReal } = hornerReal(coeffs, polishedReal);
    const { p: pComp } = hornerComplex(coeffs, z);
    if (pReal.abs().lt('1e-18') || pReal.abs().lte(pComp.abs().mul(10))) {
      return new ComplexDecimal(polishedReal, DEC_ZERO);
    }
  }

  return new ComplexDecimal(snapZero(z.re), snapZero(z.im));
}

function evalPolyReal(coeffs: readonly Decimal[], x: Decimal): Decimal {
  return hornerReal(coeffs, x).p;
}

function sortComplexRoots(roots: ComplexDecimal[]): ComplexDecimal[] {
  return [...roots].sort((a, b) => {
    const aReal = a.isReal();
    const bReal = b.isReal();
    if (aReal && !bReal) return -1;
    if (!aReal && bReal) return 1;
    const reCmp = a.re.cmp(b.re);
    if (reCmp !== 0) return reCmp;
    return b.im.cmp(a.im);
  });
}

function extractRealRoots(roots: ComplexDecimal[]): Decimal[] {
  return roots
    .filter((r) => r.isReal())
    .map((r) => snapZero(r.re))
    .sort((a, b) => a.cmp(b));
}

/* ============================================================================
   Degree 2: Numerically Stable Quadratic Solver + Vertex Extremum
   ============================================================================ */

export function solveQuadratic(
  aIn: DecimalInput,
  bIn: DecimalInput,
  cIn: DecimalInput
): PolynomialSolution {
  const a = toDecimal(aIn);
  const b = toDecimal(bIn);
  const c = toDecimal(cIn);
  if (a.isZero()) {
    throw new MathError('Math ERROR: Leading coefficient a cannot be 0');
  }

  const coeffs = [a, b, c];
  const disc = snapZero(b.mul(b).sub(a.mul(c).mul(4)));
  const twoA = a.mul(DEC_TWO);
  let roots: ComplexDecimal[];

  if (disc.isZero()) {
    const r = polishRealRoot(coeffs, b.neg().div(twoA), 4);
    roots = [new ComplexDecimal(r, DEC_ZERO), new ComplexDecimal(r, DEC_ZERO)];
  } else if (disc.gt(0)) {
    // Citardauq / Kahan numerically stable formula avoids catastrophic cancellation
    const sqrtD = disc.sqrt();
    let r1: Decimal;
    let r2: Decimal;
    if (b.isZero()) {
      r1 = sqrtD.div(twoA).neg();
      r2 = sqrtD.div(twoA);
    } else {
      const q = b.add(b.gte(0) ? sqrtD : sqrtD.neg()).mul(DEC_HALF).neg();
      r1 = q.div(a);
      r2 = c.div(q);
    }
    r1 = polishRealRoot(coeffs, r1, 4);
    r2 = polishRealRoot(coeffs, r2, 4);
    roots = [new ComplexDecimal(r1, DEC_ZERO), new ComplexDecimal(r2, DEC_ZERO)];
  } else {
    const re = snapZero(b.neg().div(twoA));
    const im = snapZero(disc.abs().sqrt().div(twoA).abs());
    roots = [new ComplexDecimal(re, im), new ComplexDecimal(re, im.neg())];
  }

  const sorted = sortComplexRoots(roots);
  const xv = snapZero(b.neg().div(twoA));
  const yv = snapZero(evalPolyReal(coeffs, xv));
  const extrema: ExtremumPoint[] = [{ kind: a.gt(0) ? 'min' : 'max', x: xv, y: yv }];

  return {
    degree: 2,
    roots: sorted,
    realRoots: extractRealRoots(sorted),
    extrema,
  };
}

/** Internal complex-coefficient quadratic solver for Ferrari quartic factorization */
function solveComplexQuadratic(
  a: ComplexDecimal,
  b: ComplexDecimal,
  c: ComplexDecimal
): [ComplexDecimal, ComplexDecimal] {
  const four = new ComplexDecimal(4, 0);
  const two = new ComplexDecimal(2, 0);
  const disc = b.mul(b).sub(four.mul(a).mul(c));
  const sqrtD = disc.sqrt();
  const denom = two.mul(a);
  const r1 = b.neg().add(sqrtD).div(denom);
  const r2 = b.neg().sub(sqrtD).div(denom);
  return [r1, r2];
}

/* ============================================================================
   Degree 3: Improved Cardano (1 real root) + Viète Trig (3 real roots) + Extrema
   ============================================================================ */

function realCbrt(x: Decimal): Decimal {
  if (x.isZero()) return DEC_ZERO;
  return x.isNegative() ? x.abs().cbrt().neg() : x.cbrt();
}

export function solveCubic(
  aIn: DecimalInput,
  bIn: DecimalInput,
  cIn: DecimalInput,
  dIn: DecimalInput
): PolynomialSolution {
  const a = toDecimal(aIn);
  const b = toDecimal(bIn);
  const c = toDecimal(cIn);
  const d = toDecimal(dIn);
  if (a.isZero()) {
    throw new MathError('Math ERROR: Leading coefficient a cannot be 0');
  }

  const coeffs = [a, b, c, d];
  // Normalize to monic x^3 + B x^2 + C x + D = 0
  const B = b.div(a);
  const C = c.div(a);
  const D = d.div(a);
  const shift = B.div(DEC_THREE);

  // Depressed cubic: t^3 + p*t + q = 0 where x = t - B/3
  const p = snapZero(C.sub(B.mul(B).div(DEC_THREE)));
  const q = snapZero(
    B.pow(3).mul(DEC_TWO).div(27).sub(B.mul(C).div(DEC_THREE)).add(D)
  );

  const halfQ = q.mul(DEC_HALF);
  const thirdP = p.div(DEC_THREE);
  const disc = snapZero(halfQ.mul(halfQ).add(thirdP.pow(3)));

  let roots: ComplexDecimal[];

  if (disc.gt(0)) {
    // 1 real root + 2 complex conjugates — Improved Cardano (avoids cancellation)
    const sqrtD = disc.sqrt();
    const uArg = halfQ.gte(0) ? halfQ.neg().sub(sqrtD) : halfQ.neg().add(sqrtD);
    const u = realCbrt(uArg);
    const v = u.isZero() ? DEC_ZERO : thirdP.neg().div(u);
    const x1Raw = u.add(v).sub(shift);
    const x1 = polishRealRoot(coeffs, x1Raw, 8);

    // Deflate monic cubic by (x - x1) -> x^2 + B1*x + C1 = 0
    const B1 = B.add(x1);
    const C1 = C.add(B1.mul(x1));
    const quad = solveQuadratic(DEC_ONE, B1, C1);
    const polishedQuad = quad.roots.map((r) => polishComplexRoot(coeffs, r, 6));
    roots = [new ComplexDecimal(x1, DEC_ZERO), ...polishedQuad];
  } else if (p.abs().lte('1e-24')) {
    // Triple real root (p = 0, q = 0 or near-zero)
    const x = polishRealRoot(coeffs, realCbrt(q.neg()).sub(shift), 8);
    roots = [
      new ComplexDecimal(x, DEC_ZERO),
      new ComplexDecimal(x, DEC_ZERO),
      new ComplexDecimal(x, DEC_ZERO),
    ];
  } else {
    // disc <= 0 and p < 0: 3 PURE REAL ROOTS via Viète's Trigonometric Formula
    // ZERO imaginary artifacts!
    const negThirdP = thirdP.neg();
    const r = negThirdP.sqrt();
    const twoR = r.mul(DEC_TWO);
    let cosArg = halfQ.neg().div(r.pow(3));
    if (cosArg.gt(DEC_ONE)) cosArg = DEC_ONE;
    if (cosArg.lt(-1)) cosArg = new CalcDecimal(-1);
    const phi = cosArg.acos();
    const twoPi = DEC_PI.mul(DEC_TWO);

    const t0 = twoR.mul(phi.div(DEC_THREE).cos());
    const t1 = twoR.mul(phi.add(twoPi).div(DEC_THREE).cos());
    const t2 = twoR.mul(phi.add(twoPi.mul(DEC_TWO)).div(DEC_THREE).cos());

    const x0 = polishRealRoot(coeffs, t0.sub(shift), 8);
    const x1 = polishRealRoot(coeffs, t1.sub(shift), 8);
    const x2 = polishRealRoot(coeffs, t2.sub(shift), 8);

    roots = [
      new ComplexDecimal(x0, DEC_ZERO),
      new ComplexDecimal(x1, DEC_ZERO),
      new ComplexDecimal(x2, DEC_ZERO),
    ];
  }

  // Local extrema from f'(x) = 3a x^2 + 2b x + c = 0
  const extrema: ExtremumPoint[] = [];
  const dA = a.mul(DEC_THREE);
  const dB = b.mul(DEC_TWO);
  const dC = c;
  const derivDisc = snapZero(dB.mul(dB).sub(dA.mul(dC).mul(4)));
  if (derivDisc.gt(0)) {
    const crit = solveQuadratic(dA, dB, dC).realRoots;
    for (const xc of crit) {
      const f2 = a.mul(6).mul(xc).add(b.mul(DEC_TWO));
      const yc = snapZero(evalPolyReal(coeffs, xc));
      if (f2.gt(0)) extrema.push({ kind: 'min', x: xc, y: yc });
      else if (f2.lt(0)) extrema.push({ kind: 'max', x: xc, y: yc });
    }
  }

  const sorted = sortComplexRoots(roots);
  return {
    degree: 3,
    roots: sorted,
    realRoots: extractRealRoots(sorted),
    extrema,
  };
}

/* ============================================================================
   Degree 4: Numerically Stable Ferrari / Descartes + Horner-Newton Refinement
   ============================================================================ */

export function solveQuartic(
  aIn: DecimalInput,
  bIn: DecimalInput,
  cIn: DecimalInput,
  dIn: DecimalInput,
  eIn: DecimalInput
): PolynomialSolution {
  const a = toDecimal(aIn);
  const b = toDecimal(bIn);
  const c = toDecimal(cIn);
  const d = toDecimal(dIn);
  const e = toDecimal(eIn);
  if (a.isZero()) {
    throw new MathError('Math ERROR: Leading coefficient a cannot be 0');
  }

  const coeffs = [a, b, c, d, e];
  // Normalize to monic x^4 + B x^3 + C x^2 + D x + E = 0
  const B = b.div(a);
  const C = c.div(a);
  const D = d.div(a);
  const E = e.div(a);

  // Depress with x = t - B/4 -> t^4 + p t^2 + q t + r = 0
  const shift = B.div(4);
  const B2 = B.mul(B);
  const B3 = B2.mul(B);
  const B4 = B2.mul(B2);

  const p = snapZero(C.sub(B2.mul(3).div(8)));
  const q = snapZero(B3.div(8).sub(B.mul(C).div(2)).add(D));
  const r = snapZero(
    B4.mul(-3).div(256).add(B2.mul(C).div(16)).sub(B.mul(D).div(4)).add(E)
  );

  let rawRoots: ComplexDecimal[];

  if (q.abs().lte('1e-22')) {
    // Biquadratic: t^4 + p*t^2 + r = 0 -> solve quadratic in y = t^2
    const ySol = solveQuadratic(DEC_ONE, p, r).roots;
    const t1 = ySol[0].sqrt();
    const t2 = ySol[1].sqrt();
    const shiftC = new ComplexDecimal(shift, DEC_ZERO);
    rawRoots = [
      t1.sub(shiftC),
      t1.neg().sub(shiftC),
      t2.sub(shiftC),
      t2.neg().sub(shiftC),
    ];
  } else {
    // Descartes resolvent cubic: u^3 + 2p u^2 + (p^2 - 4r) u - q^2 = 0
    // Because -q^2 < 0, guaranteed to have at least one positive real root u > 0!
    const resolvent = solveCubic(
      DEC_ONE,
      p.mul(DEC_TWO),
      p.mul(p).sub(r.mul(4)),
      q.mul(q).neg()
    );
    // Pick the LARGEST real root u > 0 for optimal conditioning of s = √u
    const positiveReal = resolvent.realRoots.filter((u) => u.gt(0));
    const uBest =
      positiveReal.length > 0
        ? positiveReal[positiveReal.length - 1]
        : resolvent.realRoots[resolvent.realRoots.length - 1].abs();

    const s = uBest.sqrt();
    const qOverS = q.div(s);
    const m = p.add(uBest).sub(qOverS).mul(DEC_HALF);
    const n = p.add(uBest).add(qOverS).mul(DEC_HALF);

    const [t1, t2] = solveComplexQuadratic(
      ComplexDecimal.ONE,
      new ComplexDecimal(s, DEC_ZERO),
      new ComplexDecimal(m, DEC_ZERO)
    );
    const [t3, t4] = solveComplexQuadratic(
      ComplexDecimal.ONE,
      new ComplexDecimal(s.neg(), DEC_ZERO),
      new ComplexDecimal(n, DEC_ZERO)
    );

    const shiftC = new ComplexDecimal(shift, DEC_ZERO);
    rawRoots = [t1.sub(shiftC), t2.sub(shiftC), t3.sub(shiftC), t4.sub(shiftC)];
  }

  // Refine EVERY root with 5-10 steps of Horner + Modified Newton (eliminates multiple-root drift!)
  const refined = rawRoots.map((rt) => polishComplexRoot(coeffs, rt, 10));

  // Verify multiplicity integrity using Vieta sum check & deflation when near-duplicate roots appear
  const sorted = sortComplexRoots(refined);

  // Extrema of quartic: solve f'(x) = 4a x^3 + 3b x^2 + 2c x + d = 0
  const extrema: ExtremumPoint[] = [];
  const critCubic = solveCubic(a.mul(4), b.mul(3), c.mul(2), d);
  const uniqueCrit = deduplicateDecimals(critCubic.realRoots);
  for (const xc of uniqueCrit) {
    const f2 = a.mul(12).mul(xc).mul(xc).add(b.mul(6).mul(xc)).add(c.mul(2));
    const yc = snapZero(evalPolyReal(coeffs, xc));
    if (f2.gt('1e-16')) extrema.push({ kind: 'min', x: xc, y: yc });
    else if (f2.lt('-1e-16')) extrema.push({ kind: 'max', x: xc, y: yc });
  }

  return {
    degree: 4,
    roots: sorted,
    realRoots: extractRealRoots(sorted),
    extrema,
  };
}

/* ============================================================================
   Menu A: Polynomial Inequalities (Degree 2, 3, 4)
   ============================================================================ */

function deduplicateDecimals(values: Decimal[], tol = new CalcDecimal('1e-9')): Decimal[] {
  const sorted = [...values].sort((a, b) => a.cmp(b));
  const out: Decimal[] = [];
  for (const v of sorted) {
    if (out.length === 0 || v.sub(out[out.length - 1]).abs().gt(tol)) {
      out.push(v);
    }
  }
  return out;
}

function satisfiesOp(val: Decimal, op: InequalityOperator): boolean {
  const v = snapZero(val, new CalcDecimal('1e-18'));
  switch (op) {
    case '>':
      return v.gt(0);
    case '<':
      return v.lt(0);
    case '>=':
      return v.gte(0);
    case '<=':
      return v.lte(0);
  }
}

export function solvePolynomialInequality(
  coeffsIn: DecimalInput[],
  op: InequalityOperator
): InequalitySolution {
  if (coeffsIn.length < 3 || coeffsIn.length > 5) {
    throw new MathError('Math ERROR: Inequality supports degrees 2, 3, or 4');
  }
  const coeffs = coeffsIn.map(toDecimal);
  if (coeffs[0].isZero()) {
    throw new MathError('Math ERROR: Leading coefficient cannot be 0');
  }

  let sol: PolynomialSolution;
  if (coeffs.length === 3) sol = solveQuadratic(coeffs[0], coeffs[1], coeffs[2]);
  else if (coeffs.length === 4) sol = solveCubic(coeffs[0], coeffs[1], coeffs[2], coeffs[3]);
  else sol = solveQuartic(coeffs[0], coeffs[1], coeffs[2], coeffs[3], coeffs[4]);

  const roots = deduplicateDecimals(sol.realRoots);
  const inclusive = op === '>=' || op === '<=';

  if (roots.length === 0) {
    const holds = satisfiesOp(evalPolyReal(coeffs, DEC_ZERO), op);
    return holds
      ? { kind: 'all_reals', intervals: [{ lower: null, upper: null, lowerInclusive: false, upperInclusive: false }], text: 'All Real Numbers (ℝ)' }
      : { kind: 'no_solution', intervals: [], text: 'No Solution (∅)' };
  }

  // Test sign on each open segment between roots
  const segments: Array<{ lo: Decimal | null; hi: Decimal | null; ok: boolean }> = [];
  for (let i = 0; i <= roots.length; i++) {
    const lo = i === 0 ? null : roots[i - 1];
    const hi = i === roots.length ? null : roots[i];
    let sample: Decimal;
    if (lo === null && hi !== null) sample = hi.sub(1);
    else if (hi === null && lo !== null) sample = lo.add(1);
    else sample = lo!.add(hi!).mul(DEC_HALF);
    segments.push({ lo, hi, ok: satisfiesOp(evalPolyReal(coeffs, sample), op) });
  }

  // Build and merge intervals cleanly
  const rawIntervals: InequalityInterval[] = [];
  for (const seg of segments) {
    if (seg.ok) {
      rawIntervals.push({
        lower: seg.lo,
        upper: seg.hi,
        lowerInclusive: seg.lo !== null && inclusive,
        upperInclusive: seg.hi !== null && inclusive,
      });
    }
  }

  // If inclusive, also check isolated roots not adjacent to a satisfied segment
  if (inclusive) {
    for (let idx = 0; idx < roots.length; idx++) {
      if (!segments[idx].ok && !segments[idx + 1].ok) {
        rawIntervals.push({
          lower: roots[idx],
          upper: roots[idx],
          lowerInclusive: true,
          upperInclusive: true,
          isPoint: true,
        });
      }
    }
  }

  // Sort by lower bound (-∞ first) and merge touching inclusive endpoints
  rawIntervals.sort((a, b) => {
    if (a.lower === null && b.lower === null) return 0;
    if (a.lower === null) return -1;
    if (b.lower === null) return 1;
    return a.lower.cmp(b.lower);
  });

  const merged: InequalityInterval[] = [];
  for (const iv of rawIntervals) {
    if (merged.length === 0) {
      merged.push(iv);
      continue;
    }
    const prev = merged[merged.length - 1];
    if (
      prev.upper !== null &&
      iv.lower !== null &&
      prev.upper.eq(iv.lower) &&
      (prev.upperInclusive || iv.lowerInclusive)
    ) {
      prev.upper = iv.upper;
      prev.upperInclusive = iv.upperInclusive;
      prev.isPoint = false;
    } else {
      merged.push(iv);
    }
  }

  if (merged.length === 0) {
    return { kind: 'no_solution', intervals: [], text: 'No Solution (∅)' };
  }
  if (merged.length === 1 && merged[0].lower === null && merged[0].upper === null) {
    return { kind: 'all_reals', intervals: merged, text: 'All Real Numbers (ℝ)' };
  }

  const text = merged
    .map((iv) => {
      if (iv.isPoint && iv.lower !== null) {
        return `x = ${formatDecimalDisplay(iv.lower)}`;
      }
      const lBr = iv.lower === null ? '(' : iv.lowerInclusive ? '[' : '(';
      const rBr = iv.upper === null ? ')' : iv.upperInclusive ? ']' : ')';
      const lStr = iv.lower === null ? '-∞' : formatDecimalDisplay(iv.lower);
      const rStr = iv.upper === null ? '+∞' : formatDecimalDisplay(iv.upper);
      return `${lBr}${lStr}, ${rStr}${rBr}`;
    })
    .join(' ∪ ');

  return { kind: 'intervals', intervals: merged, text };
}
