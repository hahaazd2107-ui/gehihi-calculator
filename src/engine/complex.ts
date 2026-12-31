import Decimal from 'decimal.js';
import {
  CalcDecimal,
  DEC_TWO,
  DEC_ZERO,
  angleToRadians,
  formatDecimalDisplay,
  radiansToAngle,
  snapZero,
  toDecimal,
} from './decimalConfig';
import type {
  ComplexDisplayFormat,
  ComplexNumberValue,
  DecimalInput,
  EngineAngleUnit,
} from './types';
import { MathError } from './types';

/**
 * 30-digit arbitrary-precision Complex number class for Menu 2 (Complex)
 * and complex polynomial root solving.
 */
export class ComplexDecimal implements ComplexNumberValue {
  readonly re: Decimal;
  readonly im: Decimal;

  static readonly ZERO = new ComplexDecimal(DEC_ZERO, DEC_ZERO);
  static readonly ONE = new ComplexDecimal(new CalcDecimal(1), DEC_ZERO);
  static readonly I = new ComplexDecimal(DEC_ZERO, new CalcDecimal(1));

  constructor(re: DecimalInput, im: DecimalInput = 0) {
    this.re = snapZero(toDecimal(re));
    this.im = snapZero(toDecimal(im));
  }

  static fromPolar(r: DecimalInput, angle: DecimalInput, unit: EngineAngleUnit = 'D'): ComplexDecimal {
    const rDec = toDecimal(r);
    const rad = angleToRadians(toDecimal(angle), unit);
    return new ComplexDecimal(rDec.mul(rad.cos()), rDec.mul(rad.sin()));
  }

  isReal(tol: Decimal = new CalcDecimal('1e-22')): boolean {
    return this.im.abs().lt(tol);
  }

  isZero(tol: Decimal = new CalcDecimal('1e-22')): boolean {
    return this.re.abs().lt(tol) && this.im.abs().lt(tol);
  }

  neg(): ComplexDecimal {
    return new ComplexDecimal(this.re.neg(), this.im.neg());
  }

  conjg(): ComplexDecimal {
    return new ComplexDecimal(this.re, this.im.neg());
  }

  abs(): Decimal {
    return snapZero(Decimal.hypot(this.re, this.im));
  }

  /** Argument θ in (-180°, 180°] / (-π, π] / (-200g, 200g] */
  arg(unit: EngineAngleUnit = 'D'): Decimal {
    if (this.re.isZero() && this.im.isZero()) {
      throw new MathError('Math ERROR: Arg(0) is undefined');
    }
    const rad = Decimal.atan2(this.im, this.re);
    return snapZero(radiansToAngle(rad, unit));
  }

  toPolar(unit: EngineAngleUnit = 'D'): { r: Decimal; theta: Decimal } {
    const r = this.abs();
    const theta = r.isZero() ? DEC_ZERO : this.arg(unit);
    return { r, theta };
  }

  add(other: ComplexDecimal): ComplexDecimal {
    return new ComplexDecimal(this.re.add(other.re), this.im.add(other.im));
  }

  sub(other: ComplexDecimal): ComplexDecimal {
    return new ComplexDecimal(this.re.sub(other.re), this.im.sub(other.im));
  }

  mul(other: ComplexDecimal): ComplexDecimal {
    return new ComplexDecimal(
      this.re.mul(other.re).sub(this.im.mul(other.im)),
      this.re.mul(other.im).add(this.im.mul(other.re))
    );
  }

  div(other: ComplexDecimal): ComplexDecimal {
    // Smith's scaled division formula avoids overflow/underflow
    const a = this.re;
    const b = this.im;
    const c = other.re;
    const d = other.im;
    if (c.isZero() && d.isZero()) {
      throw new MathError('Math ERROR: Division by zero');
    }
    if (c.abs().gte(d.abs())) {
      const r = d.div(c);
      const denom = c.add(d.mul(r));
      return new ComplexDecimal(a.add(b.mul(r)).div(denom), b.sub(a.mul(r)).div(denom));
    }
    const r = c.div(d);
    const denom = d.add(c.mul(r));
    return new ComplexDecimal(a.mul(r).add(b).div(denom), b.mul(r).sub(a).div(denom));
  }

  /** Principal square root with high numerical stability */
  sqrt(): ComplexDecimal {
    if (this.im.isZero()) {
      if (this.re.gte(0)) {
        return new ComplexDecimal(this.re.sqrt(), DEC_ZERO);
      }
      return new ComplexDecimal(DEC_ZERO, this.re.abs().sqrt());
    }
    const r = this.abs();
    if (this.re.gte(0)) {
      const u = r.add(this.re).div(DEC_TWO).sqrt();
      const v = this.im.div(DEC_TWO.mul(u));
      return new ComplexDecimal(u, v);
    }
    const vAbs = r.sub(this.re).div(DEC_TWO).sqrt();
    const v = this.im.isNegative() ? vAbs.neg() : vAbs;
    const u = this.im.div(DEC_TWO.mul(v));
    return new ComplexDecimal(u, v);
  }

  /** Integer or general complex power */
  pow(exp: ComplexDecimal): ComplexDecimal {
    if (exp.isReal() && exp.re.isInteger()) {
      const n = exp.re.toNumber();
      if (Math.abs(n) <= 1000) {
        if (n === 0) {
          if (this.isZero()) throw new MathError('Math ERROR: 0^0 is undefined');
          return ComplexDecimal.ONE;
        }
        let base: ComplexDecimal = n < 0 ? ComplexDecimal.ONE.div(this) : this;
        let e = Math.abs(n);
        let result = ComplexDecimal.ONE;
        while (e > 0) {
          if (e & 1) result = result.mul(base);
          base = base.mul(base);
          e >>= 1;
        }
        return result;
      }
    }
    if (this.isZero()) {
      if (exp.re.gt(0)) return ComplexDecimal.ZERO;
      throw new MathError('Math ERROR: 0 raised to non-positive power');
    }
    // z^w = exp(w * ln(z))
    const r = this.abs();
    const theta = Decimal.atan2(this.im, this.re);
    const lnZ = new ComplexDecimal(r.ln(), theta);
    const prod = exp.mul(lnZ);
    const expRe = prod.re.exp();
    return new ComplexDecimal(expRe.mul(prod.im.cos()), expRe.mul(prod.im.sin()));
  }

  format(format: ComplexDisplayFormat = 'rectangular', unit: EngineAngleUnit = 'D'): string {
    if (format === 'polar') {
      const { r, theta } = this.toPolar(unit);
      return `${formatDecimalDisplay(r)}∠${formatDecimalDisplay(theta)}`;
    }
    const reClean = snapZero(this.re);
    const imClean = snapZero(this.im);
    if (imClean.isZero()) return formatDecimalDisplay(reClean);
    const absIm = imClean.abs();
    const imPart = absIm.eq(1) ? 'i' : `${formatDecimalDisplay(absIm)}i`;
    if (reClean.isZero()) {
      return imClean.isNegative() ? `-${imPart}` : imPart;
    }
    const sign = imClean.isNegative() ? ' - ' : ' + ';
    return `${formatDecimalDisplay(reClean)}${sign}${imPart}`;
  }

  toLatex(format: ComplexDisplayFormat = 'rectangular', unit: EngineAngleUnit = 'D'): string {
    if (format === 'polar') {
      const { r, theta } = this.toPolar(unit);
      return `${formatDecimalDisplay(r)}\\angle ${formatDecimalDisplay(theta)}`;
    }
    return this.format('rectangular', unit);
  }
}
