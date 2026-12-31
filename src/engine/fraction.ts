import type Decimal from 'decimal.js';
import { CalcDecimal, DEC_ZERO } from './decimalConfig';
import { MathError } from './types';

export function absBigInt(n: bigint): bigint {
  return n < 0n ? -n : n;
}

export function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const r = x % y;
    x = y;
    y = r;
  }
  return x;
}

export function lcmBigInt(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 0n;
  return absBigInt((a / gcdBigInt(a, b)) * b);
}

/**
 * Arbitrary-precision exact rational number backed exclusively by BigInt.
 * Always kept in canonical lowest terms with positive denominator (den > 0n).
 */
export class Fraction {
  readonly num: bigint;
  readonly den: bigint;

  static readonly ZERO = new Fraction(0n, 1n);
  static readonly ONE = new Fraction(1n, 1n);
  static readonly NEG_ONE = new Fraction(-1n, 1n);
  static readonly HALF = new Fraction(1n, 2n);

  constructor(num: bigint, den: bigint = 1n) {
    if (den === 0n) {
      throw new MathError('Math ERROR: Division by zero');
    }
    if (num === 0n) {
      this.num = 0n;
      this.den = 1n;
      return;
    }
    const sign = den < 0n ? -1n : 1n;
    const n = num * sign;
    const d = den * sign;
    const g = gcdBigInt(n, d);
    this.num = n / g;
    this.den = d / g;
  }

  static fromBigInt(n: bigint): Fraction {
    return new Fraction(n, 1n);
  }

  /**
   * Parse an exact rational or finite decimal / scientific string into a Fraction
   * without touching IEEE 754 float arithmetic.
   * Examples: "0.1" -> 1/10, "-3.25" -> -13/4, "1.5e-3" -> 3/2000, "2/3" -> 2/3.
   */
  static parse(raw: string): Fraction {
    const s = raw.trim().replace(/−/g, '-');
    if (s.includes('/')) {
      const parts = s.split('/');
      if (parts.length !== 2) {
        throw new MathError(`Math ERROR: Invalid fraction "${raw}"`);
      }
      return Fraction.parse(parts[0]).div(Fraction.parse(parts[1]));
    }

    const match = s.match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
    if (!match) {
      const dotOnly = s.match(/^([+-]?)\.(\d+)(?:[eE]([+-]?\d+))?$/);
      if (!dotOnly) {
        throw new MathError(`Math ERROR: Cannot parse "${raw}" as exact fraction`);
      }
      const [, signStr, fracPart, expStr] = dotOnly;
      const sign = signStr === '-' ? -1n : 1n;
      const exp = expStr ? Number.parseInt(expStr, 10) : 0;
      const digits = BigInt(fracPart);
      const scaleExp = exp - fracPart.length;
      if (scaleExp >= 0) {
        return new Fraction(sign * digits * 10n ** BigInt(scaleExp), 1n);
      }
      return new Fraction(sign * digits, 10n ** BigInt(-scaleExp));
    }

    const [, signStr, intPart, fracPart = '', expStr] = match;
    const sign = signStr === '-' ? -1n : 1n;
    const exp = expStr ? Number.parseInt(expStr, 10) : 0;
    const digits = BigInt(intPart + fracPart);
    const scaleExp = exp - fracPart.length;
    if (Math.abs(scaleExp) > 5000) {
      throw new MathError('Math ERROR: Exponent out of exact fraction range');
    }
    if (scaleExp >= 0) {
      return new Fraction(sign * digits * 10n ** BigInt(scaleExp), 1n);
    }
    return new Fraction(sign * digits, 10n ** BigInt(-scaleExp));
  }

  static fromDecimal(d: Decimal): Fraction {
    if (!d.isFinite()) {
      throw new MathError('Math ERROR: Non-finite decimal');
    }
    return Fraction.parse(d.toString());
  }

  static fromInput(v: Fraction | bigint | number | string | Decimal): Fraction {
    if (v instanceof Fraction) return v;
    if (typeof v === 'bigint') return new Fraction(v, 1n);
    if (typeof v === 'string') return Fraction.parse(v);
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new MathError('Math ERROR');
      return Fraction.parse(v.toString());
    }
    return Fraction.fromDecimal(v);
  }

  isZero(): boolean {
    return this.num === 0n;
  }

  isOne(): boolean {
    return this.num === 1n && this.den === 1n;
  }

  isInteger(): boolean {
    return this.den === 1n;
  }

  isNegative(): boolean {
    return this.num < 0n;
  }

  isPositive(): boolean {
    return this.num > 0n;
  }

  neg(): Fraction {
    return new Fraction(-this.num, this.den);
  }

  abs(): Fraction {
    return this.num < 0n ? new Fraction(-this.num, this.den) : this;
  }

  inv(): Fraction {
    if (this.num === 0n) {
      throw new MathError('Math ERROR: Division by zero');
    }
    return new Fraction(this.den, this.num);
  }

  add(other: Fraction): Fraction {
    return new Fraction(this.num * other.den + other.num * this.den, this.den * other.den);
  }

  sub(other: Fraction): Fraction {
    return new Fraction(this.num * other.den - other.num * this.den, this.den * other.den);
  }

  mul(other: Fraction): Fraction {
    // Cross-reduce before multiplying to keep intermediate BigInts small
    const g1 = gcdBigInt(this.num, other.den);
    const g2 = gcdBigInt(other.num, this.den);
    return new Fraction((this.num / g1) * (other.num / g2), (this.den / g2) * (other.den / g1));
  }

  div(other: Fraction): Fraction {
    if (other.num === 0n) {
      throw new MathError('Math ERROR: Division by zero');
    }
    return this.mul(other.inv());
  }

  powInt(exp: bigint): Fraction {
    if (exp === 0n) {
      if (this.num === 0n) {
        throw new MathError('Math ERROR: 0^0 is undefined');
      }
      return Fraction.ONE;
    }
    if (exp < 0n) {
      return this.inv().powInt(-exp);
    }
    if (exp > 10000n) {
      throw new MathError('Math ERROR: Integer exponent too large for exact fraction');
    }
    return new Fraction(this.num ** exp, this.den ** exp);
  }

  cmp(other: Fraction): -1 | 0 | 1 {
    const left = this.num * other.den;
    const right = other.num * this.den;
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  }

  equals(other: Fraction): boolean {
    return this.num === other.num && this.den === other.den;
  }

  toDecimal(): Decimal {
    if (this.num === 0n) return DEC_ZERO;
    return new CalcDecimal(this.num.toString()).div(new CalcDecimal(this.den.toString()));
  }

  toString(): string {
    if (this.den === 1n) return this.num.toString();
    return `${this.num.toString()}/${this.den.toString()}`;
  }

  toLatex(): string {
    if (this.den === 1n) return this.num.toString();
    if (this.num < 0n) {
      return `-\\frac{${(-this.num).toString()}}{${this.den.toString()}}`;
    }
    return `\\frac{${this.num.toString()}}{${this.den.toString()}}`;
  }

  toMixedString(): string | undefined {
    if (this.den === 1n) return undefined;
    const absNum = absBigInt(this.num);
    if (absNum <= this.den) return undefined;
    const whole = absNum / this.den;
    const rem = absNum % this.den;
    const sign = this.num < 0n ? '-' : '';
    return `${sign}${whole.toString()} ${rem.toString()}/${this.den.toString()}`;
  }

  toMixedLatex(): string | undefined {
    if (this.den === 1n) return undefined;
    const absNum = absBigInt(this.num);
    if (absNum <= this.den) return undefined;
    const whole = absNum / this.den;
    const rem = absNum % this.den;
    const sign = this.num < 0n ? '-' : '';
    return `${sign}${whole.toString()}\\frac{${rem.toString()}}{${this.den.toString()}}`;
  }
}

/**
 * Exact integer square-root decomposition: returns { out, rad } such that
 * n = out^2 * rad with rad square-free (for n >= 0n).
 */
export function simplifyBigIntRadical(n: bigint): { out: bigint; rad: bigint } {
  if (n < 0n) {
    throw new MathError('Math ERROR: Square root of negative integer');
  }
  if (n === 0n || n === 1n) {
    return { out: n, rad: n === 0n ? 0n : 1n };
  }
  let out = 1n;
  let rem = n;

  // Factor out powers of 2
  while (rem % 4n === 0n) {
    out *= 2n;
    rem /= 4n;
  }
  // Trial division for odd square factors up to 10^5 (fast & covers practical radicals)
  let d = 3n;
  const maxD = 100000n;
  while (d * d <= rem && d <= maxD) {
    const sq = d * d;
    while (rem % sq === 0n) {
      out *= d;
      rem /= sq;
    }
    d += 2n;
  }
  // Also check if remaining rem itself is a perfect square
  if (rem > 1n) {
    const root = isqrtBigInt(rem);
    if (root * root === rem) {
      out *= root;
      rem = 1n;
    }
  }
  return { out, rad: rem };
}

/** Exact floor integer square root using Newton's method on BigInt. */
export function isqrtBigInt(n: bigint): bigint {
  if (n < 0n) throw new MathError('Math ERROR: Negative square root');
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const next = (x + n / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}

/** Exact integer k-th root check; returns exact root if n is a perfect k-th power, else null. */
export function exactNthRootBigInt(n: bigint, k: bigint): bigint | null {
  if (k <= 0n) return null;
  if (k === 1n) return n;
  const negative = n < 0n;
  if (negative && k % 2n === 0n) return null;
  const absN = negative ? -n : n;
  if (absN === 0n || absN === 1n) return negative ? -absN : absN;

  // Binary search on [1, absN]
  let lo = 1n;
  let hi = 1n << BigInt(Math.ceil(absN.toString(2).length / Number(k)) + 1);
  while (lo <= hi) {
    const mid = (lo + hi) >> 1n;
    const p = mid ** k;
    if (p === absN) return negative ? -mid : mid;
    if (p < absN) lo = mid + 1n;
    else hi = mid - 1n;
  }
  return null;
}
