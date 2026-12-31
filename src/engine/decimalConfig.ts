import Decimal from 'decimal.js';
import type { DecimalInput, DisplayFormatMode, EngineAngleUnit } from './types';
import { MathError } from './types';

/**
 * Layer 2 Arbitrary-Precision Decimal configuration:
 * - Internal working precision: 30 significant digits
 * - Snap-to-zero threshold: 1e-22
 * - Output display rounding: 10 significant digits (Casio fx-580VN X standard)
 */
export const CalcDecimal = Decimal.clone({
  precision: 30,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -9,
  toExpPos: 10,
  minE: -999999,
  maxE: 999999,
});

export type CalcDecimalInstance = Decimal;

export const INTERNAL_PRECISION = 30;
export const DISPLAY_SIG_DIGITS = 10;
export const SNAP_ZERO_THRESHOLD = new CalcDecimal('1e-22');

/** High-precision constants (35+ digits truncated cleanly to 30 working digits) */
export const DEC_ZERO = new CalcDecimal(0);
export const DEC_ONE = new CalcDecimal(1);
export const DEC_TWO = new CalcDecimal(2);
export const DEC_THREE = new CalcDecimal(3);
export const DEC_NEG_ONE = new CalcDecimal(-1);
export const DEC_HALF = new CalcDecimal('0.5');
export const DEC_PI = new CalcDecimal('3.14159265358979323846264338327950288');
export const DEC_TWO_PI = DEC_PI.mul(2);
export const DEC_HALF_PI = DEC_PI.div(2);
export const DEC_E = new CalcDecimal('2.71828182845904523536028747135266250');
export const DEC_180 = new CalcDecimal(180);
export const DEC_200 = new CalcDecimal(200);

export function toDecimal(value: DecimalInput): Decimal {
  if (Decimal.isDecimal(value)) {
    return new CalcDecimal(value);
  }
  if (typeof value === 'bigint') {
    return new CalcDecimal(value.toString());
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/−/g, '-');
    try {
      const d = new CalcDecimal(cleaned);
      if (!d.isFinite()) {
        throw new MathError('Math ERROR: Non-finite value');
      }
      return d;
    } catch {
      throw new MathError(`Math ERROR: Invalid number "${value}"`);
    }
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new MathError('Math ERROR: Non-finite number');
    }
    return new CalcDecimal(value.toString());
  }
  throw new MathError('Math ERROR: Unsupported numeric input');
}

export function assertFiniteDecimal(d: Decimal, message = 'Math ERROR'): Decimal {
  if (!d.isFinite() || d.isNaN()) {
    throw new MathError(message);
  }
  return d;
}

/** Snap tiny numerical residuals (|x| < 1e-22) to exact 0 and normalize -0 -> 0. */
export function snapZero(value: Decimal, threshold: Decimal = SNAP_ZERO_THRESHOLD): Decimal {
  if (!value.isFinite()) return value;
  if (value.abs().lt(threshold) || value.isZero()) {
    return DEC_ZERO;
  }
  return value;
}

/** If a value is within `tol` of an integer (default 1e-22), snap cleanly to that integer. */
export function snapNearInteger(value: Decimal, tol: Decimal = SNAP_ZERO_THRESHOLD): Decimal {
  const snapped = snapZero(value, tol);
  const rounded = snapped.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (snapped.sub(rounded).abs().lt(tol)) {
    return rounded.isZero() ? DEC_ZERO : rounded;
  }
  return snapped;
}

/** Convert angle from configured unit (D / R / G) to radians in 30-digit Decimal. */
export function angleToRadians(angle: Decimal, unit: EngineAngleUnit): Decimal {
  if (unit === 'R') return angle;
  if (unit === 'D') return angle.mul(DEC_PI).div(DEC_180);
  return angle.mul(DEC_PI).div(DEC_200);
}

/** Convert angle from radians to configured unit (D / R / G) in 30-digit Decimal. */
export function radiansToAngle(rad: Decimal, unit: EngineAngleUnit): Decimal {
  if (unit === 'R') return rad;
  if (unit === 'D') return rad.mul(DEC_180).div(DEC_PI);
  return rad.mul(DEC_200).div(DEC_PI);
}

/**
 * Format a 30-digit internal Decimal for display:
 * - Applies snap-to-zero (1e-22)
 * - Rounds to 10 significant digits in NORM mode (or specified FIX / SCI)
 * - Strips extraneous trailing zeros in NORM mode
 */
export function formatDecimalDisplay(
  value: Decimal,
  mode: DisplayFormatMode = 'NORM1',
  digits = DISPLAY_SIG_DIGITS
): string {
  assertFiniteDecimal(value);
  const clean = snapZero(value);
  if (clean.isZero()) {
    if (mode === 'FIX') {
      return DEC_ZERO.toFixed(Math.max(0, Math.min(9, digits)));
    }
    if (mode === 'SCI') {
      return DEC_ZERO.toExponential(Math.max(0, Math.min(9, digits - 1)));
    }
    return '0';
  }

  if (mode === 'FIX') {
    const dp = Math.max(0, Math.min(9, digits));
    const fixed = clean.toFixed(dp);
    return fixed === '-0' || /^-0\.0+$/.test(fixed) ? fixed.slice(1) : fixed;
  }

  if (mode === 'SCI') {
    const sd = Math.max(1, Math.min(10, digits));
    return clean.toExponential(sd - 1);
  }

  // NORM1 / NORM2: round strictly to 10 significant digits
  const rounded = new CalcDecimal(clean.toSignificantDigits(DISPLAY_SIG_DIGITS));
  const absVal = rounded.abs();
  const expNegLimit = mode === 'NORM2' ? new CalcDecimal('1e-9') : new CalcDecimal('1e-3');
  const expPosLimit = new CalcDecimal('1e10');

  if (absVal.gte(expPosLimit) || absVal.lt(expNegLimit)) {
    const expStr = rounded.toExponential();
    // Clean up e.g. 1.2000e+5 -> 1.2e+5
    const [mantissa, exp] = expStr.split('e');
    const trimmedMantissa = mantissa.includes('.')
      ? mantissa.replace(/\.?0+$/, '')
      : mantissa;
    return `${trimmedMantissa}e${exp}`;
  }

  // Fixed-form without trailing zeros
  const str = rounded.toFixed();
  const trimmed = str.includes('.') ? str.replace(/\.?0+$/, '') : str;
  return trimmed === '-0' ? '0' : trimmed;
}

/** Convert decimal string like "1.5e-4" into LaTeX "1.5 \\times 10^{-4}" */
export function decimalStringToLatex(text: string): string {
  const match = text.match(/^(-?\d+(?:\.\d+)?)e([+-]?\d+)$/i);
  if (!match) return text;
  const [, mantissa, expRaw] = match;
  const exp = Number.parseInt(expRaw, 10);
  return `${mantissa} \\times 10^{${exp}}`;
}

/** Format a decimal degree value as Degrees° Minutes' Seconds" */
export function formatDMS(value: Decimal): { d: number; m: number; s: Decimal; text: string } {
  const sign = value.isNegative() ? -1 : 1;
  const abs = value.abs();
  const d = abs.floor().toNumber();
  const remMin = abs.sub(d).mul(60);
  const m = remMin.floor().toNumber();
  const s = snapZero(remMin.sub(m).mul(60)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const prefix = sign < 0 ? '-' : '';
  return {
    d: sign * d,
    m,
    s,
    text: `${prefix}${d}°${m}'${formatDecimalDisplay(s)}"`,
  };
}
