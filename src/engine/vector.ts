import type Decimal from 'decimal.js';
import {
  CalcDecimal,
  DEC_ONE,
  DEC_ZERO,
  radiansToAngle,
  snapZero,
  toDecimal,
} from './decimalConfig';
import type { DecimalInput, EngineAngleUnit } from './types';
import { DimensionError, MathError } from './types';

export type VectorInput = readonly DecimalInput[];
export type VectorDecimal = Decimal[];

function normalizeVector(v: VectorInput): VectorDecimal {
  if (v.length !== 2 && v.length !== 3) {
    throw new DimensionError('Dimension ERROR: Vector must be 2D or 3D');
  }
  return v.map((c) => snapZero(toDecimal(c)));
}

function assertSameDim(a: VectorDecimal, b: VectorDecimal): void {
  if (a.length !== b.length) {
    throw new DimensionError('Dimension ERROR: Vector dimensions must match');
  }
}

export function vectorAdd(aIn: VectorInput, bIn: VectorInput): VectorDecimal {
  const a = normalizeVector(aIn);
  const b = normalizeVector(bIn);
  assertSameDim(a, b);
  return a.map((val, i) => snapZero(val.add(b[i])));
}

export function vectorSub(aIn: VectorInput, bIn: VectorInput): VectorDecimal {
  const a = normalizeVector(aIn);
  const b = normalizeVector(bIn);
  assertSameDim(a, b);
  return a.map((val, i) => snapZero(val.sub(b[i])));
}

export function vectorScale(vIn: VectorInput, scalar: DecimalInput): VectorDecimal {
  const v = normalizeVector(vIn);
  const k = toDecimal(scalar);
  return v.map((val) => snapZero(val.mul(k)));
}

export function vectorDot(aIn: VectorInput, bIn: VectorInput): Decimal {
  const a = normalizeVector(aIn);
  const b = normalizeVector(bIn);
  assertSameDim(a, b);
  let sum = DEC_ZERO;
  for (let i = 0; i < a.length; i++) {
    sum = sum.add(a[i].mul(b[i]));
  }
  return snapZero(sum);
}

/** 3D Cross product (or 2D vectors promoted into z=0 plane returning 3D [0, 0, ax*by - ay*bx]) */
export function vectorCross(aIn: VectorInput, bIn: VectorInput): VectorDecimal {
  const a = normalizeVector(aIn);
  const b = normalizeVector(bIn);
  const ax = a[0];
  const ay = a[1];
  const az = a.length === 3 ? a[2] : DEC_ZERO;
  const bx = b[0];
  const by = b[1];
  const bz = b.length === 3 ? b[2] : DEC_ZERO;
  return [
    snapZero(ay.mul(bz).sub(az.mul(by))),
    snapZero(az.mul(bx).sub(ax.mul(bz))),
    snapZero(ax.mul(by).sub(ay.mul(bx))),
  ];
}

export function vectorNorm(vIn: VectorInput): Decimal {
  const v = normalizeVector(vIn);
  let sumSq = DEC_ZERO;
  for (const c of v) {
    sumSq = sumSq.add(c.mul(c));
  }
  return snapZero(sumSq.sqrt());
}

export function vectorUnit(vIn: VectorInput): VectorDecimal {
  const v = normalizeVector(vIn);
  const len = vectorNorm(v);
  if (len.isZero()) {
    throw new MathError('Math ERROR: Zero vector has no unit vector');
  }
  return v.map((c) => snapZero(c.div(len)));
}

/** Angle between two non-zero vectors in configured angle unit (D / R / G) */
export function vectorAngle(
  aIn: VectorInput,
  bIn: VectorInput,
  unit: EngineAngleUnit = 'D'
): Decimal {
  const a = normalizeVector(aIn);
  const b = normalizeVector(bIn);
  assertSameDim(a, b);
  const na = vectorNorm(a);
  const nb = vectorNorm(b);
  if (na.isZero() || nb.isZero()) {
    throw new MathError('Math ERROR: Angle undefined for zero vector');
  }
  let cosTheta = vectorDot(a, b).div(na.mul(nb));
  if (cosTheta.gt(DEC_ONE)) cosTheta = DEC_ONE;
  if (cosTheta.lt(-1)) cosTheta = new CalcDecimal(-1);
  return snapZero(radiansToAngle(cosTheta.acos(), unit));
}
