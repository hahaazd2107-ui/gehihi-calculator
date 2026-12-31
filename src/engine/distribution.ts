import type Decimal from 'decimal.js';
import {
  CalcDecimal,
  DEC_HALF,
  DEC_ONE,
  DEC_PI,
  DEC_TWO,
  DEC_ZERO,
  snapZero,
  toDecimal,
} from './decimalConfig';
import { nCrBigInt } from './discrete';
import type { DecimalInput } from './types';
import { MathError } from './types';

const SQRT_2 = DEC_TWO.sqrt();
const SQRT_2PI = DEC_TWO.mul(DEC_PI).sqrt();
const TWO_OVER_SQRT_PI = DEC_TWO.div(DEC_PI.sqrt());

/**
 * High-precision Error Function erf(z) on 30-digit CalcDecimal:
 * - For |z| <= 4: alternating Taylor series (converges to < 1e-28)
 * - For |z| > 4: complementary error function erfc(z) via Lentz continued fraction
 */
export function erfDecimal(z: Decimal): Decimal {
  if (z.isZero()) return DEC_ZERO;
  const sign = z.isNegative() ? -1 : 1;
  const x = z.abs();

  if (x.gt(8)) {
    return sign < 0 ? new CalcDecimal(-1) : DEC_ONE;
  }

  let res: Decimal;
  if (x.lte(4)) {
    // erf(x) = (2/√π) * e^(-x^2) * Σ_{k=0}^∞ (2^k * x^(2k+1)) / (1*3*5*...*(2k+1))
    // (All-positive series! Zero catastrophic cancellation unlike alternating series!)
    const x2 = x.mul(x);
    let term = x;
    let sum = term;
    for (let k = 1; k < 200; k++) {
      term = term.mul(DEC_TWO).mul(x2).div(2 * k + 1);
      sum = sum.add(term);
      if (term.abs().lt('1e-29')) break;
    }
    res = TWO_OVER_SQRT_PI.mul(x2.neg().exp()).mul(sum);
  } else {
    // Continued fraction for erfc(x) = (e^(-x^2) / √π) * [1 / (x + (1/2)/(x + 1/(x + (3/2)/(x + ...))))]
    // Evaluated bottom-up from depth 80
    let cf = DEC_ZERO;
    for (let n = 80; n >= 1; n--) {
      const a = new CalcDecimal(n).mul(DEC_HALF);
      cf = a.div(x.add(cf));
    }
    const erfc = x.mul(x).neg().exp().div(DEC_PI.sqrt().mul(x.add(cf)));
    res = DEC_ONE.sub(erfc);
  }

  if (res.gt(DEC_ONE)) res = DEC_ONE;
  return snapZero(sign < 0 ? res.neg() : res);
}

/** Standard Normal CDF Φ(z) = 0.5 * (1 + erf(z / √2)) */
export function standardNormalCDF(z: Decimal): Decimal {
  return snapZero(DEC_HALF.mul(DEC_ONE.add(erfDecimal(z.div(SQRT_2)))));
}

/** Menu 7: Normal Probability Density Function */
export function normalPD(
  xIn: DecimalInput,
  sigmaIn: DecimalInput = 1,
  muIn: DecimalInput = 0
): Decimal {
  const x = toDecimal(xIn);
  const sigma = toDecimal(sigmaIn);
  const mu = toDecimal(muIn);
  if (sigma.lte(0)) throw new MathError('Math ERROR: Standard deviation σ must be > 0');
  const z = x.sub(mu).div(sigma);
  return snapZero(z.mul(z).mul(DEC_HALF).neg().exp().div(sigma.mul(SQRT_2PI)));
}

/** Menu 7: Normal Cumulative Distribution P(lower <= X <= upper) */
export function normalCD(
  lowerIn: DecimalInput,
  upperIn: DecimalInput,
  sigmaIn: DecimalInput = 1,
  muIn: DecimalInput = 0
): Decimal {
  const lower = toDecimal(lowerIn);
  const upper = toDecimal(upperIn);
  const sigma = toDecimal(sigmaIn);
  const mu = toDecimal(muIn);
  if (sigma.lte(0)) throw new MathError('Math ERROR: Standard deviation σ must be > 0');
  if (upper.lt(lower)) return DEC_ZERO;
  const zLo = lower.sub(mu).div(sigma);
  const zHi = upper.sub(mu).div(sigma);
  return snapZero(standardNormalCDF(zHi).sub(standardNormalCDF(zLo)));
}

/**
 * Menu 7: Inverse Normal Distribution (find x such that P(X <= x) = area)
 * Uses rational initial estimate + Halley's method on 30-digit CalcDecimal.
 */
export function inverseNormal(
  areaIn: DecimalInput,
  sigmaIn: DecimalInput = 1,
  muIn: DecimalInput = 0
): Decimal {
  const p = toDecimal(areaIn);
  const sigma = toDecimal(sigmaIn);
  const mu = toDecimal(muIn);
  if (sigma.lte(0)) throw new MathError('Math ERROR: Standard deviation σ must be > 0');
  if (p.lte(0) || p.gte(1)) {
    throw new MathError('Math ERROR: Area must be strictly between 0 and 1');
  }

  // Initial seed for z = Φ⁻¹(p) via Abramowitz & Stegun rational approximation
  const tail = p.lt(DEC_HALF) ? p : DEC_ONE.sub(p);
  const t = tail.ln().mul(-2).sqrt();
  const c0 = new CalcDecimal('2.515517');
  const c1 = new CalcDecimal('0.802853');
  const c2 = new CalcDecimal('0.010328');
  const d1 = new CalcDecimal('1.432788');
  const d2 = new CalcDecimal('0.189269');
  const d3 = new CalcDecimal('0.001308');
  const num = c0.add(c1.mul(t)).add(c2.mul(t.pow(2)));
  const den = DEC_ONE.add(d1.mul(t)).add(d2.mul(t.pow(2))).add(d3.mul(t.pow(3)));
  let z = t.sub(num.div(den));
  if (p.lt(DEC_HALF)) z = z.neg();

  // Halley's cubic-convergent refinement on Φ(z) - p = 0
  for (let i = 0; i < 10; i++) {
    const f = standardNormalCDF(z).sub(p);
    if (f.abs().lt('1e-26')) break;
    const pdf = z.mul(z).mul(DEC_HALF).neg().exp().div(SQRT_2PI);
    if (pdf.isZero()) break;
    const u = f.div(pdf);
    const step = u.div(DEC_ONE.add(z.mul(u).mul(DEC_HALF)));
    z = z.sub(step);
    if (step.abs().lt('1e-26')) break;
  }

  return snapZero(mu.add(sigma.mul(z)));
}

/** Menu 7: Binomial Probability Density P(X = k) = C(n, k) * p^k * (1 - p)^(n - k) */
export function binomialPD(kIn: number | bigint, nIn: number | bigint, pIn: DecimalInput): Decimal {
  const k = typeof kIn === 'bigint' ? kIn : BigInt(kIn);
  const n = typeof nIn === 'bigint' ? nIn : BigInt(nIn);
  const p = toDecimal(pIn);
  if (n < 0n || k < 0n || k > n) {
    throw new MathError('Math ERROR: Invalid Binomial (k, n) domain');
  }
  if (p.lt(0) || p.gt(1)) {
    throw new MathError('Math ERROR: Probability p must be in [0, 1]');
  }
  const comb = new CalcDecimal(nCrBigInt(n, k).toString());
  const pPow = k === 0n ? DEC_ONE : p.pow(new CalcDecimal(k.toString()));
  const qPow = n === k ? DEC_ONE : DEC_ONE.sub(p).pow(new CalcDecimal((n - k).toString()));
  return snapZero(comb.mul(pPow).mul(qPow));
}

/** Menu 7: Binomial Cumulative Distribution P(X <= k) */
export function binomialCD(kIn: number | bigint, nIn: number | bigint, pIn: DecimalInput): Decimal {
  const k = typeof kIn === 'bigint' ? kIn : BigInt(kIn);
  const n = typeof nIn === 'bigint' ? nIn : BigInt(nIn);
  if (n < 0n || k < 0n) throw new MathError('Math ERROR: Invalid Binomial domain');
  const limit = k > n ? n : k;
  let sum = DEC_ZERO;
  for (let i = 0n; i <= limit; i++) {
    sum = sum.add(binomialPD(i, n, pIn));
  }
  return snapZero(sum);
}

/** Menu 7: Poisson Probability Density P(X = k) = e^(-λ) * λ^k / k! */
export function poissonPD(kIn: number | bigint, lambdaIn: DecimalInput): Decimal {
  const k = typeof kIn === 'bigint' ? kIn : BigInt(kIn);
  const lambda = toDecimal(lambdaIn);
  if (k < 0n || lambda.lte(0)) {
    throw new MathError('Math ERROR: Invalid Poisson domain (k >= 0, λ > 0)');
  }
  // Iterative ratio prevents overflow for large k
  let term = lambda.neg().exp();
  for (let i = 1n; i <= k; i++) {
    term = term.mul(lambda).div(i.toString());
  }
  return snapZero(term);
}

/** Menu 7: Poisson Cumulative Distribution P(X <= k) */
export function poissonCD(kIn: number | bigint, lambdaIn: DecimalInput): Decimal {
  const k = typeof kIn === 'bigint' ? kIn : BigInt(kIn);
  const lambda = toDecimal(lambdaIn);
  if (k < 0n || lambda.lte(0)) {
    throw new MathError('Math ERROR: Invalid Poisson domain (k >= 0, λ > 0)');
  }
  let term = lambda.neg().exp();
  let sum = term;
  for (let i = 1n; i <= k; i++) {
    term = term.mul(lambda).div(i.toString());
    sum = sum.add(term);
  }
  return snapZero(sum);
}
