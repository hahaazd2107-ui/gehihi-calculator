import type Decimal from 'decimal.js';
import {
  DEC_HALF,
  DEC_ONE,
  DEC_ZERO,
  snapZero,
  toDecimal,
} from './decimalConfig';
import type { DecimalInput } from './types';
import { DimensionError, MathError } from './types';

export interface OneVarStatsResult {
  n: Decimal;
  sumX: Decimal;
  sumX2: Decimal;
  mean: Decimal;
  popVariance: Decimal;
  popStdDev: Decimal;
  sampleVariance: Decimal | null;
  sampleStdDev: Decimal | null;
  min: Decimal;
  q1: Decimal;
  median: Decimal;
  q3: Decimal;
  max: Decimal;
}

export interface TwoVarStatsResult {
  n: Decimal;
  sumX: Decimal;
  sumX2: Decimal;
  meanX: Decimal;
  popStdX: Decimal;
  sampleStdX: Decimal | null;
  sumY: Decimal;
  sumY2: Decimal;
  meanY: Decimal;
  popStdY: Decimal;
  sampleStdY: Decimal | null;
  sumXY: Decimal;
  /** Linear regression y = a + b*x */
  regression: {
    a: Decimal;
    b: Decimal;
    r: Decimal;
    r2: Decimal;
    predictY: (x: DecimalInput) => Decimal;
    predictX: (y: DecimalInput) => Decimal;
  } | null;
}

function medianOfSorted(sorted: readonly Decimal[]): Decimal {
  const len = sorted.length;
  if (len === 0) throw new MathError('Math ERROR: Empty dataset');
  const mid = Math.floor(len / 2);
  if (len % 2 === 1) return sorted[mid];
  return sorted[mid - 1].add(sorted[mid]).mul(DEC_HALF);
}

/**
 * Menu 6: 1-Variable Statistics (optional integer/decimal frequencies)
 */
export function computeOneVarStats(
  valuesIn: readonly DecimalInput[],
  freqsIn?: readonly DecimalInput[]
): OneVarStatsResult {
  if (valuesIn.length === 0) {
    throw new MathError('Math ERROR: Dataset cannot be empty');
  }
  if (freqsIn && freqsIn.length !== valuesIn.length) {
    throw new DimensionError('Dimension ERROR: Frequencies length must match values length');
  }

  const xs = valuesIn.map(toDecimal);
  const fs = freqsIn ? freqsIn.map(toDecimal) : xs.map(() => DEC_ONE);

  let n = DEC_ZERO;
  let sumX = DEC_ZERO;
  let sumX2 = DEC_ZERO;
  for (let i = 0; i < xs.length; i++) {
    if (fs[i].lt(0)) throw new MathError('Math ERROR: Negative frequency');
    n = n.add(fs[i]);
    sumX = sumX.add(xs[i].mul(fs[i]));
    sumX2 = sumX2.add(xs[i].mul(xs[i]).mul(fs[i]));
  }
  if (n.lte(0)) throw new MathError('Math ERROR: Total frequency must be > 0');

  const mean = snapZero(sumX.div(n));

  // Two-pass variance formula Σ f_i (x_i - mean)^2 for maximum numerical stability
  let sumSqDev = DEC_ZERO;
  for (let i = 0; i < xs.length; i++) {
    const diff = xs[i].sub(mean);
    sumSqDev = sumSqDev.add(diff.mul(diff).mul(fs[i]));
  }
  const popVariance = snapZero(sumSqDev.div(n));
  const popStdDev = snapZero(popVariance.sqrt());

  const hasSample = n.gt(1);
  const sampleVariance = hasSample ? snapZero(sumSqDev.div(n.sub(1))) : null;
  const sampleStdDev = sampleVariance ? snapZero(sampleVariance.sqrt()) : null;

  // Quartiles (exact sorted expansion for integer frequencies, weighted fallback otherwise)
  const expanded: Decimal[] = [];
  let canExpand = n.isInteger() && n.lte(20000);
  if (canExpand) {
    for (let i = 0; i < xs.length; i++) {
      if (!fs[i].isInteger()) {
        canExpand = false;
        break;
      }
      const count = fs[i].toNumber();
      for (let k = 0; k < count; k++) expanded.push(xs[i]);
    }
  }
  const sorted = (canExpand ? expanded : xs.filter((_, i) => fs[i].gt(0))).sort((a, b) => a.cmp(b));
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const median = snapZero(medianOfSorted(sorted));
  const mid = Math.floor(sorted.length / 2);
  const lowerHalf = sorted.slice(0, mid);
  const upperHalf = sorted.slice(sorted.length % 2 === 0 ? mid : mid + 1);
  const q1 = snapZero(lowerHalf.length > 0 ? medianOfSorted(lowerHalf) : min);
  const q3 = snapZero(upperHalf.length > 0 ? medianOfSorted(upperHalf) : max);

  return {
    n: snapZero(n),
    sumX: snapZero(sumX),
    sumX2: snapZero(sumX2),
    mean,
    popVariance,
    popStdDev,
    sampleVariance,
    sampleStdDev,
    min,
    q1,
    median,
    q3,
    max,
  };
}

/**
 * Menu 6: 2-Variable Statistics & Linear Regression (y = a + b*x)
 */
export function computeTwoVarStats(
  xIn: readonly DecimalInput[],
  yIn: readonly DecimalInput[],
  freqsIn?: readonly DecimalInput[]
): TwoVarStatsResult {
  if (xIn.length === 0 || xIn.length !== yIn.length) {
    throw new DimensionError('Dimension ERROR: X and Y datasets must have same non-zero length');
  }
  if (freqsIn && freqsIn.length !== xIn.length) {
    throw new DimensionError('Dimension ERROR: Frequencies length must match dataset length');
  }

  const xs = xIn.map(toDecimal);
  const ys = yIn.map(toDecimal);
  const fs = freqsIn ? freqsIn.map(toDecimal) : xs.map(() => DEC_ONE);

  let n = DEC_ZERO;
  let sumX = DEC_ZERO;
  let sumX2 = DEC_ZERO;
  let sumY = DEC_ZERO;
  let sumY2 = DEC_ZERO;
  let sumXY = DEC_ZERO;

  for (let i = 0; i < xs.length; i++) {
    if (fs[i].lt(0)) throw new MathError('Math ERROR: Negative frequency');
    n = n.add(fs[i]);
    sumX = sumX.add(xs[i].mul(fs[i]));
    sumX2 = sumX2.add(xs[i].mul(xs[i]).mul(fs[i]));
    sumY = sumY.add(ys[i].mul(fs[i]));
    sumY2 = sumY2.add(ys[i].mul(ys[i]).mul(fs[i]));
    sumXY = sumXY.add(xs[i].mul(ys[i]).mul(fs[i]));
  }
  if (n.lte(0)) throw new MathError('Math ERROR: Total frequency must be > 0');

  const meanX = snapZero(sumX.div(n));
  const meanY = snapZero(sumY.div(n));

  let sxx = DEC_ZERO;
  let syy = DEC_ZERO;
  let sxy = DEC_ZERO;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i].sub(meanX);
    const dy = ys[i].sub(meanY);
    sxx = sxx.add(dx.mul(dx).mul(fs[i]));
    syy = syy.add(dy.mul(dy).mul(fs[i]));
    sxy = sxy.add(dx.mul(dy).mul(fs[i]));
  }

  const popStdX = snapZero(sxx.div(n).sqrt());
  const popStdY = snapZero(syy.div(n).sqrt());
  const hasSample = n.gt(1);
  const sampleStdX = hasSample ? snapZero(sxx.div(n.sub(1)).sqrt()) : null;
  const sampleStdY = hasSample ? snapZero(syy.div(n.sub(1)).sqrt()) : null;

  let regression: TwoVarStatsResult['regression'] = null;
  if (sxx.gt(0)) {
    const b = snapZero(sxy.div(sxx));
    const a = snapZero(meanY.sub(b.mul(meanX)));
    const denomR = sxx.mul(syy).sqrt();
    const r = denomR.gt(0) ? snapZero(sxy.div(denomR)) : DEC_ZERO;
    const r2 = snapZero(r.mul(r));
    regression = {
      a,
      b,
      r,
      r2,
      predictY: (x: DecimalInput) => snapZero(a.add(b.mul(toDecimal(x)))),
      predictX: (y: DecimalInput) => {
        if (b.isZero()) throw new MathError('Math ERROR: Slope b is 0');
        return snapZero(toDecimal(y).sub(a).div(b));
      },
    };
  }

  return {
    n: snapZero(n),
    sumX: snapZero(sumX),
    sumX2: snapZero(sumX2),
    meanX,
    popStdX,
    sampleStdX,
    sumY: snapZero(sumY),
    sumY2: snapZero(sumY2),
    meanY,
    popStdY,
    sampleStdY,
    sumXY: snapZero(sumXY),
    regression,
  };
}
