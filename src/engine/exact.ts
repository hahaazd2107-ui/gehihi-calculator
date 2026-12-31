import type Decimal from 'decimal.js';
import {
  CalcDecimal,
  DEC_E,
  DEC_PI,
  DEC_ZERO,
  snapZero,
} from './decimalConfig';
import {
  Fraction,
  absBigInt,
  exactNthRootBigInt,
  gcdBigInt,
  simplifyBigIntRadical,
} from './fraction';
import type { EngineAngleUnit, ExactRepresentation } from './types';
import { MathError } from './types';

/**
 * Layer 1 Exact / Symbolic Scalar Representation:
 * Supports:
 * 1) Exact rational numbers: Fraction (BigInt/BigInt)
 * 2) Exact linear combinations of square roots: Σ c_i * √r_i  (e.g. a + b√c, (√6 + √2)/4)
 * 3) Exact rational/surd multiples of π or e (e.g. π/3, 2π, 3e/2)
 */
export type ExactBase = '1' | 'pi' | 'e';

export class ExactScalar {
  /** Map from square-free positive radicand r (1n = rational part) to exact Fraction coeff */
  readonly terms: ReadonlyMap<bigint, Fraction>;
  /** Symbolic transcendental factor ('1' = algebraic, 'pi' = *π, 'e' = *e) */
  readonly base: ExactBase;

  static readonly ZERO = new ExactScalar(new Map(), '1');
  static readonly ONE = ExactScalar.fromFraction(Fraction.ONE);
  static readonly NEG_ONE = ExactScalar.fromFraction(Fraction.NEG_ONE);
  static readonly HALF = ExactScalar.fromFraction(Fraction.HALF);
  static readonly PI = new ExactScalar(new Map([[1n, Fraction.ONE]]), 'pi');
  static readonly E = new ExactScalar(new Map([[1n, Fraction.ONE]]), 'e');

  constructor(terms: Map<bigint, Fraction>, base: ExactBase = '1') {
    const cleaned = new Map<bigint, Fraction>();
    for (const [rad, coeff] of terms.entries()) {
      if (!coeff.isZero()) {
        cleaned.set(rad, coeff);
      }
    }
    this.terms = cleaned;
    this.base = cleaned.size === 0 ? '1' : base;
  }

  static fromFraction(f: Fraction, base: ExactBase = '1'): ExactScalar {
    if (f.isZero()) return ExactScalar.ZERO;
    return new ExactScalar(new Map([[1n, f]]), base);
  }

  static fromBigInt(n: bigint, base: ExactBase = '1'): ExactScalar {
    return ExactScalar.fromFraction(Fraction.fromBigInt(n), base);
  }

  static fromSurd(coeff: Fraction, radicand: bigint, base: ExactBase = '1'): ExactScalar {
    if (coeff.isZero() || radicand === 0n) return ExactScalar.ZERO;
    if (radicand < 0n) throw new MathError('Math ERROR: Negative square root');
    const { out, rad } = simplifyBigIntRadical(radicand);
    const scaled = coeff.mul(Fraction.fromBigInt(out));
    return new ExactScalar(new Map([[rad, scaled]]), base);
  }

  isZero(): boolean {
    return this.terms.size === 0;
  }

  isPureRational(): boolean {
    if (this.isZero()) return true;
    return this.base === '1' && this.terms.size === 1 && this.terms.has(1n);
  }

  asFraction(): Fraction | null {
    if (this.isZero()) return Fraction.ZERO;
    if (!this.isPureRational()) return null;
    return this.terms.get(1n) ?? null;
  }

  asPiMultiple(): Fraction | null {
    if (this.isZero()) return Fraction.ZERO;
    if (this.base !== 'pi') return null;
    if (this.terms.size === 1 && this.terms.has(1n)) {
      return this.terms.get(1n) ?? null;
    }
    return null;
  }

  neg(): ExactScalar {
    if (this.isZero()) return ExactScalar.ZERO;
    const out = new Map<bigint, Fraction>();
    for (const [r, c] of this.terms.entries()) {
      out.set(r, c.neg());
    }
    return new ExactScalar(out, this.base);
  }

  add(other: ExactScalar): ExactScalar | null {
    if (this.isZero()) return other;
    if (other.isZero()) return this;
    if (this.base !== other.base) return null;
    const out = new Map<bigint, Fraction>(this.terms);
    for (const [r, c] of other.terms.entries()) {
      const prev = out.get(r);
      const next = prev ? prev.add(c) : c;
      if (next.isZero()) out.delete(r);
      else out.set(r, next);
    }
    if (out.size > 4) return null; // Keep exact expressions compact & readable
    return new ExactScalar(out, this.base);
  }

  sub(other: ExactScalar): ExactScalar | null {
    return this.add(other.neg());
  }

  mul(other: ExactScalar): ExactScalar | null {
    if (this.isZero() || other.isZero()) return ExactScalar.ZERO;
    let outBase: ExactBase;
    if (this.base === '1') outBase = other.base;
    else if (other.base === '1') outBase = this.base;
    else return null; // π^2, e^2, π*e drop cleanly to Layer 2 Decimal

    const out = new Map<bigint, Fraction>();
    for (const [r1, c1] of this.terms.entries()) {
      for (const [r2, c2] of other.terms.entries()) {
        const g = gcdBigInt(r1, r2);
        const newRad = (r1 / g) * (r2 / g);
        const prodCoeff = c1.mul(c2).mul(Fraction.fromBigInt(g));
        const prev = out.get(newRad);
        const next = prev ? prev.add(prodCoeff) : prodCoeff;
        if (next.isZero()) out.delete(newRad);
        else out.set(newRad, next);
      }
    }
    if (out.size > 4) return null;
    return new ExactScalar(out, outBase);
  }

  /**
   * Exact division with denominator rationalization for:
   * - Single-term surds: c * √r -> (1 / (c*r)) * √r
   * - Binomial surds: c1*√r1 + c2*√r2 -> conjugate rationalization!
   * - Matching transcendental base (π / π = 1, e / e = 1)
   */
  div(other: ExactScalar): ExactScalar | null {
    if (other.isZero()) {
      throw new MathError('Math ERROR: Division by zero');
    }
    if (this.isZero()) return ExactScalar.ZERO;

    let outBase: ExactBase;
    if (other.base === '1') {
      outBase = this.base;
    } else if (this.base === other.base) {
      outBase = '1';
    } else {
      return null;
    }

    const entries = Array.from(other.terms.entries());
    // Case 1: Single term c * √r
    if (entries.length === 1) {
      const [r, c] = entries[0];
      const invTerm = ExactScalar.fromSurd(c.inv().div(Fraction.fromBigInt(r)), r, '1');
      const numNormalized = new ExactScalar(new Map(this.terms), outBase);
      return numNormalized.mul(invTerm);
    }

    // Case 2: Binomial c1*√r1 + c2*√r2 -> multiply numerator & denominator by conjugate c1*√r1 - c2*√r2
    if (entries.length === 2) {
      const [[r1, c1], [r2, c2]] = entries;
      const denomRational = c1
        .mul(c1)
        .mul(Fraction.fromBigInt(r1))
        .sub(c2.mul(c2).mul(Fraction.fromBigInt(r2)));
      if (denomRational.isZero()) {
        throw new MathError('Math ERROR: Division by zero');
      }
      const conj = new ExactScalar(
        new Map([
          [r1, c1.div(denomRational)],
          [r2, c2.neg().div(denomRational)],
        ]),
        '1'
      );
      const numNormalized = new ExactScalar(new Map(this.terms), outBase);
      return numNormalized.mul(conj);
    }

    return null;
  }

  /** Exact integer power for algebraic exact scalars */
  powInt(exp: bigint): ExactScalar | null {
    if (exp === 0n) {
      if (this.isZero()) throw new MathError('Math ERROR: 0^0 is undefined');
      return ExactScalar.ONE;
    }
    if (this.base !== '1') return null;
    if (exp < 0n) {
      const inv = ExactScalar.ONE.div(this);
      if (!inv) return null;
      return inv.powInt(-exp);
    }
    if (this.isPureRational()) {
      const f = this.asFraction()!;
      if (exp > 500n) return null;
      return ExactScalar.fromFraction(f.powInt(exp));
    }
    if (exp > 12n) return null;
    let res: ExactScalar | null = ExactScalar.ONE;
    let base: ExactScalar | null = this;
    let e = exp;
    while (e > 0n) {
      if (e & 1n) {
        res = res && base ? res.mul(base) : null;
        if (!res) return null;
      }
      e >>= 1n;
      if (e > 0n) {
        base = base ? base.mul(base) : null;
        if (!base) return null;
      }
    }
    return res;
  }

  /** Exact square root for non-negative rationals: √(p/q) = (1/q) * √(p*q) */
  sqrt(): ExactScalar | null {
    const f = this.asFraction();
    if (!f) return null;
    if (f.isNegative()) throw new MathError('Math ERROR: Square root of negative number');
    if (f.isZero()) return ExactScalar.ZERO;
    const prod = f.num * f.den;
    return ExactScalar.fromSurd(new Fraction(1n, f.den), prod, '1');
  }

  /** Exact n-th root when rational numerator and denominator are perfect n-th powers */
  nthRoot(n: bigint): ExactScalar | null {
    const f = this.asFraction();
    if (!f || n <= 0n) return null;
    if (n === 2n) return this.sqrt();
    if (f.isNegative() && n % 2n === 0n) {
      throw new MathError('Math ERROR: Even root of negative number');
    }
    const rn = exactNthRootBigInt(f.num, n);
    const rd = exactNthRootBigInt(f.den, n);
    if (rn === null || rd === null) return null;
    return ExactScalar.fromFraction(new Fraction(rn, rd));
  }

  toDecimal(): Decimal {
    if (this.isZero()) return DEC_ZERO;
    let sum = DEC_ZERO;
    for (const [rad, coeff] of this.terms.entries()) {
      const cDec = coeff.toDecimal();
      if (rad === 1n) {
        sum = sum.add(cDec);
      } else {
        sum = sum.add(cDec.mul(new CalcDecimal(rad.toString()).sqrt()));
      }
    }
    if (this.base === 'pi') sum = sum.mul(DEC_PI);
    else if (this.base === 'e') sum = sum.mul(DEC_E);
    return snapZero(sum);
  }

  /** Render human-readable exact string & LaTeX */
  toExactRepresentation(): ExactRepresentation {
    if (this.isZero()) {
      return { kind: 'fraction', text: '0', latex: '0', isExact: true };
    }

    const baseSuffixText = this.base === 'pi' ? 'π' : this.base === 'e' ? 'e' : '';
    const baseSuffixLatex = this.base === 'pi' ? '\\pi' : this.base === 'e' ? 'e' : '';

    // Pure rational (no radicals, base === '1')
    if (this.isPureRational()) {
      const f = this.asFraction()!;
      return {
        kind: 'fraction',
        text: f.toString(),
        latex: f.toLatex(),
        mixedText: f.toMixedString(),
        mixedLatex: f.toMixedLatex(),
        isExact: true,
      };
    }

    // Pure multiple of π or e: (num/den)π
    if (this.terms.size === 1 && this.terms.has(1n) && this.base !== '1') {
      const f = this.terms.get(1n)!;
      const sign = f.num < 0n ? '-' : '';
      const absN = absBigInt(f.num);
      const numText = absN === 1n ? baseSuffixText : `${absN.toString()}${baseSuffixText}`;
      const numLatex = absN === 1n ? baseSuffixLatex : `${absN.toString()}${baseSuffixLatex}`;
      const text = f.den === 1n ? `${sign}${numText}` : `${sign}${numText}/${f.den.toString()}`;
      const latex =
        f.den === 1n ? `${sign}${numLatex}` : `${sign}\\frac{${numLatex}}{${f.den.toString()}}`;
      return {
        kind: this.base === 'pi' ? 'pi-multiple' : 'e-multiple',
        text,
        latex,
        isExact: true,
      };
    }

    // General linear combination of surds (sorted with rational part r=1 first, then ascending radicand)
    const sorted = Array.from(this.terms.entries()).sort(([r1], [r2]) =>
      r1 < r2 ? -1 : r1 > r2 ? 1 : 0
    );

    // Check if all terms share a common denominator > 1 for neat fraction formatting like (√6 + √2)/4 or √2/2
    let commonDen = 1n;
    for (const [, c] of sorted) {
      commonDen = (commonDen / gcdBigInt(commonDen, c.den)) * c.den;
    }

    const formatTermNumerator = (
      rad: bigint,
      intCoeff: bigint,
      isFirst: boolean,
      latexMode: boolean
    ): string => {
      const neg = intCoeff < 0n;
      const absC = absBigInt(intCoeff);
      const signStr = isFirst ? (neg ? '-' : '') : neg ? ' - ' : ' + ';
      if (rad === 1n) {
        return `${signStr}${absC.toString()}`;
      }
      const rootStr = latexMode ? `\\sqrt{${rad.toString()}}` : `√${rad.toString()}`;
      const coeffStr = absC === 1n ? '' : absC.toString();
      return `${signStr}${coeffStr}${rootStr}`;
    };

    // Single surd term: e.g. √2/2 or 3√5
    if (sorted.length === 1) {
      const [rad, c] = sorted[0];
      const neg = c.num < 0n;
      const absN = absBigInt(c.num);
      const sign = neg ? '-' : '';
      const coeffStr = absN === 1n ? '' : absN.toString();
      const numText = `${coeffStr}√${rad.toString()}${baseSuffixText}`;
      const numLatex = `${coeffStr}\\sqrt{${rad.toString()}}${baseSuffixLatex}`;
      const text = c.den === 1n ? `${sign}${numText}` : `${sign}${numText}/${c.den.toString()}`;
      const latex =
        c.den === 1n ? `${sign}${numLatex}` : `${sign}\\frac{${numLatex}}{${c.den.toString()}}`;
      return { kind: 'surd', text, latex, isExact: true };
    }

    // Multiple terms over commonDen
    let numText = '';
    let numLatex = '';
    sorted.forEach(([rad, c], idx) => {
      const scaled = c.num * (commonDen / c.den);
      numText += formatTermNumerator(rad, scaled, idx === 0, false);
      numLatex += formatTermNumerator(rad, scaled, idx === 0, true);
    });

    if (commonDen === 1n) {
      const text = baseSuffixText ? `(${numText})${baseSuffixText}` : numText;
      const latex = baseSuffixLatex ? `\\left(${numLatex}\\right)${baseSuffixLatex}` : numLatex;
      return { kind: 'surd', text, latex, isExact: true };
    }

    const text = baseSuffixText
      ? `(${numText})${baseSuffixText}/${commonDen.toString()}`
      : `(${numText})/${commonDen.toString()}`;
    const latex = baseSuffixLatex
      ? `\\frac{\\left(${numLatex}\\right)${baseSuffixLatex}}{${commonDen.toString()}}`
      : `\\frac{${numLatex}}{${commonDen.toString()}}`;
    return { kind: 'surd', text, latex, isExact: true };
  }
}

/* ============================================================================
   Exact Special-Angle Trigonometry Table (multiples of 15° / 30° / 45° / 60° / 90°)
   ============================================================================ */

const SQRT2_OVER_2 = ExactScalar.fromSurd(Fraction.HALF, 2n);
const SQRT3_OVER_2 = ExactScalar.fromSurd(Fraction.HALF, 3n);
const SQRT3 = ExactScalar.fromSurd(Fraction.ONE, 3n);
const SQRT3_OVER_3 = ExactScalar.fromSurd(new Fraction(1n, 3n), 3n);
const SIN_15 = new ExactScalar(
  new Map([
    [6n, new Fraction(1n, 4n)],
    [2n, new Fraction(-1n, 4n)],
  ]),
  '1'
);
const COS_15 = new ExactScalar(
  new Map([
    [6n, new Fraction(1n, 4n)],
    [2n, new Fraction(1n, 4n)],
  ]),
  '1'
);
const TAN_15 = new ExactScalar(
  new Map([
    [1n, new Fraction(2n, 1n)],
    [3n, new Fraction(-1n, 1n)],
  ]),
  '1'
);
const TAN_75 = new ExactScalar(
  new Map([
    [1n, new Fraction(2n, 1n)],
    [3n, new Fraction(1n, 1n)],
  ]),
  '1'
);

/**
 * Extract exact degree angle (as Fraction) from an ExactScalar in unit D / R / G.
 * Returns null if not an exact rational angle in degrees.
 */
function exactDegreesFromAngle(angle: ExactScalar, unit: EngineAngleUnit): Fraction | null {
  if (angle.isZero()) return Fraction.ZERO;
  if (unit === 'D') {
    return angle.asFraction();
  }
  if (unit === 'G') {
    const f = angle.asFraction();
    return f ? f.mul(new Fraction(9n, 10n)) : null;
  }
  // unit === 'R': must be exact rational multiple of π
  const piMult = angle.asPiMultiple();
  return piMult ? piMult.mul(new Fraction(180n, 1n)) : null;
}

/** Normalize exact degree fraction into [0, 360) and return integer degrees if multiple of 15° */
function getSpecialAngleStep15(degFrac: Fraction): number | null {
  // Check if degFrac / 15 is an integer
  const kFrac = degFrac.div(new Fraction(15n, 1n));
  if (!kFrac.isInteger()) return null;
  const mod24 = Number(((kFrac.num % 24n) + 24n) % 24n);
  return mod24 * 15; // 0, 15, 30, 45, ..., 345
}

/**
 * Evaluate exact sin/cos/tan for special angles (all multiples of 15°, including
 * 0°, 30°, 45°, 60°, 90°, 180°, 270°, etc., in DEG/RAD/GRAD).
 * Throws MathError for tan(90° + k·180°) / tan(π/2 + kπ).
 * Returns null if angle is not a special exact angle.
 */
export function tryExactTrig(
  fn: 'sin' | 'cos' | 'tan',
  angleExact: ExactScalar | null,
  angleDecimal: Decimal,
  unit: EngineAngleUnit
): ExactScalar | null {
  let degFrac: Fraction | null = angleExact ? exactDegreesFromAngle(angleExact, unit) : null;

  // Also detect exact rational degree/grad inputs or clean π-multiples passed via Decimal
  if (!degFrac) {
    if (unit === 'D') {
      const nearest15 = angleDecimal.div(15).toDecimalPlaces(0);
      if (angleDecimal.sub(nearest15.mul(15)).abs().lt('1e-22')) {
        degFrac = new Fraction(BigInt(nearest15.toFixed(0)) * 15n, 1n);
      }
    } else if (unit === 'R') {
      const ratioPi12 = angleDecimal.mul(12).div(DEC_PI);
      const nearest = ratioPi12.toDecimalPlaces(0);
      if (ratioPi12.sub(nearest).abs().lt('1e-22')) {
        degFrac = new Fraction(BigInt(nearest.toFixed(0)) * 15n, 1n);
      }
    } else {
      const ratioGrad = angleDecimal.mul(9).div(150);
      const nearest = ratioGrad.toDecimalPlaces(0);
      if (ratioGrad.sub(nearest).abs().lt('1e-22')) {
        degFrac = new Fraction(BigInt(nearest.toFixed(0)) * 15n, 1n);
      }
    }
  }

  if (!degFrac) return null;
  const deg = getSpecialAngleStep15(degFrac);
  if (deg === null) return null;

  if (fn === 'tan' && (deg === 90 || deg === 270)) {
    throw new MathError('Math ERROR: tan undefined at 90° + k·180°');
  }

  if (fn === 'sin') {
    const sinFirstQuad: Record<number, ExactScalar> = {
      0: ExactScalar.ZERO,
      15: SIN_15,
      30: ExactScalar.HALF,
      45: SQRT2_OVER_2,
      60: SQRT3_OVER_2,
      75: COS_15,
      90: ExactScalar.ONE,
    };
    if (deg <= 90) return sinFirstQuad[deg];
    if (deg <= 180) return sinFirstQuad[180 - deg];
    if (deg <= 270) return sinFirstQuad[deg - 180].neg();
    return sinFirstQuad[360 - deg].neg();
  }

  if (fn === 'cos') {
    // cos(θ) = sin(90° - θ) -> shift by +90°
    const shifted = (deg + 90) % 360;
    const sinFirstQuad: Record<number, ExactScalar> = {
      0: ExactScalar.ZERO,
      15: SIN_15,
      30: ExactScalar.HALF,
      45: SQRT2_OVER_2,
      60: SQRT3_OVER_2,
      75: COS_15,
      90: ExactScalar.ONE,
    };
    if (shifted <= 90) return sinFirstQuad[shifted];
    if (shifted <= 180) return sinFirstQuad[180 - shifted];
    if (shifted <= 270) return sinFirstQuad[shifted - 180].neg();
    return sinFirstQuad[360 - shifted].neg();
  }

  // fn === 'tan' (deg !== 90 && deg !== 270)
  const mod180 = deg % 180;
  const tanTable: Record<number, ExactScalar> = {
    0: ExactScalar.ZERO,
    15: TAN_15,
    30: SQRT3_OVER_3,
    45: ExactScalar.ONE,
    60: SQRT3,
    75: TAN_75,
  };
  if (mod180 < 90) return tanTable[mod180];
  return tanTable[180 - mod180].neg();
}

/** Exact inverse trig for standard table values */
export function tryExactInverseTrig(
  fn: 'asin' | 'acos' | 'atan',
  valExact: ExactScalar | null,
  unit: EngineAngleUnit
): ExactScalar | null {
  if (!valExact) return null;

  const degToUnit = (deg: bigint): ExactScalar => {
    if (unit === 'D') return ExactScalar.fromBigInt(deg);
    if (unit === 'G') return ExactScalar.fromFraction(new Fraction(deg * 10n, 9n));
    return ExactScalar.fromFraction(new Fraction(deg, 180n), 'pi');
  };

  const eq = (a: ExactScalar, b: ExactScalar): boolean => {
    const diff = a.sub(b);
    return diff !== null && diff.isZero();
  };

  if (fn === 'asin') {
    if (eq(valExact, ExactScalar.ZERO)) return degToUnit(0n);
    if (eq(valExact, ExactScalar.HALF)) return degToUnit(30n);
    if (eq(valExact, ExactScalar.HALF.neg())) return degToUnit(-30n);
    if (eq(valExact, SQRT2_OVER_2)) return degToUnit(45n);
    if (eq(valExact, SQRT2_OVER_2.neg())) return degToUnit(-45n);
    if (eq(valExact, SQRT3_OVER_2)) return degToUnit(60n);
    if (eq(valExact, SQRT3_OVER_2.neg())) return degToUnit(-60n);
    if (eq(valExact, ExactScalar.ONE)) return degToUnit(90n);
    if (eq(valExact, ExactScalar.NEG_ONE)) return degToUnit(-90n);
    return null;
  }

  if (fn === 'acos') {
    if (eq(valExact, ExactScalar.ONE)) return degToUnit(0n);
    if (eq(valExact, SQRT3_OVER_2)) return degToUnit(30n);
    if (eq(valExact, SQRT2_OVER_2)) return degToUnit(45n);
    if (eq(valExact, ExactScalar.HALF)) return degToUnit(60n);
    if (eq(valExact, ExactScalar.ZERO)) return degToUnit(90n);
    if (eq(valExact, ExactScalar.HALF.neg())) return degToUnit(120n);
    if (eq(valExact, SQRT2_OVER_2.neg())) return degToUnit(135n);
    if (eq(valExact, SQRT3_OVER_2.neg())) return degToUnit(150n);
    if (eq(valExact, ExactScalar.NEG_ONE)) return degToUnit(180n);
    return null;
  }

  // atan
  if (eq(valExact, ExactScalar.ZERO)) return degToUnit(0n);
  if (eq(valExact, SQRT3_OVER_3)) return degToUnit(30n);
  if (eq(valExact, SQRT3_OVER_3.neg())) return degToUnit(-30n);
  if (eq(valExact, ExactScalar.ONE)) return degToUnit(45n);
  if (eq(valExact, ExactScalar.NEG_ONE)) return degToUnit(-45n);
  if (eq(valExact, SQRT3)) return degToUnit(60n);
  if (eq(valExact, SQRT3.neg())) return degToUnit(-60n);
  return null;
}
