import Decimal from 'decimal.js';
import type { AstNode } from './ast';
import { astToLatex, parseExpression } from './ast';
import { differentiateAtPoint, integrateGK15 } from './calculus';
import { ComplexDecimal } from './complex';
import {
  CalcDecimal,
  DEC_E,
  DEC_ONE,
  DEC_PI,
  DEC_ZERO,
  angleToRadians,
  assertFiniteDecimal,
  decimalStringToLatex,
  formatDecimalDisplay,
  radiansToAngle,
  snapZero,
} from './decimalConfig';
import {
  divRemBigInt,
  factorialBigInt,
  factorizeBigInt,
  gcdBigInt,
  lcmBigInt,
  nCrBigInt,
  nPrBigInt,
} from './discrete';
import { ExactScalar, tryExactInverseTrig, tryExactTrig } from './exact';
import { Fraction } from './fraction';
import type { StoredValue } from './memory';
import { MemoryStore } from './memory';
import type {
  DivRemResult,
  EngineSettings,
  EvalResult,
  ExactRepresentation,
  FactorizationResult,
} from './types';
import { MathError, SyntaxErrorCalc } from './types';

interface InternalValue {
  decimal: Decimal;
  exact: ExactScalar | null;
  complex?: ComplexDecimal;
  divRem?: DivRemResult;
  factorization?: FactorizationResult;
  polarTuple?: { r: Decimal; theta: Decimal };
  rectTuple?: { x: Decimal; y: Decimal };
}

export interface EvalContext {
  settings: EngineSettings;
  memory: MemoryStore;
  locals?: Record<string, InternalValue>;
}

function makeReal(decimal: Decimal, exact: ExactScalar | null = null): InternalValue {
  const cleanDec = exact ? exact.toDecimal() : snapZero(assertFiniteDecimal(decimal));
  return { decimal: cleanDec, exact };
}

function makeComplex(c: ComplexDecimal): InternalValue {
  if (c.isReal()) {
    return makeReal(c.re, null);
  }
  return { decimal: c.re, exact: null, complex: c };
}

function isComplexVal(v: InternalValue): v is InternalValue & { complex: ComplexDecimal } {
  return v.complex !== undefined && !v.complex.isReal();
}

function asComplex(v: InternalValue): ComplexDecimal {
  return v.complex ?? new ComplexDecimal(v.decimal, DEC_ZERO);
}

function requireExactBigInt(v: InternalValue, label: string): bigint {
  if (isComplexVal(v)) {
    throw new MathError(`Math ERROR: ${label} requires real integer`);
  }
  const f = v.exact?.asFraction();
  if (f && f.isInteger()) {
    return f.num;
  }
  const clean = snapZero(v.decimal);
  const rounded = clean.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (clean.sub(rounded).abs().lt('1e-20')) {
    return BigInt(rounded.toFixed(0));
  }
  throw new MathError(`Math ERROR: ${label} requires an integer`);
}

function evaluateNode(node: AstNode, ctx: EvalContext): InternalValue {
  switch (node.type) {
    case 'Number': {
      const dec = new CalcDecimal(node.raw);
      let exact: ExactScalar | null = null;
      try {
        exact = ExactScalar.fromFraction(Fraction.parse(node.raw));
      } catch {
        exact = null;
      }
      return makeReal(dec, exact);
    }

    case 'Constant': {
      if (node.name === 'pi') return makeReal(DEC_PI, ExactScalar.PI);
      if (node.name === 'e') return makeReal(DEC_E, ExactScalar.E);
      // Imaginary unit i
      return makeComplex(ComplexDecimal.I);
    }

    case 'Variable': {
      if (ctx.locals && Object.prototype.hasOwnProperty.call(ctx.locals, node.name)) {
        return ctx.locals[node.name];
      }
      const lower = node.name.toLowerCase();
      if (ctx.locals && Object.prototype.hasOwnProperty.call(ctx.locals, lower)) {
        return ctx.locals[lower];
      }
      const slot = MemoryStore.normalizeSlot(node.name);
      if (slot) {
        const stored = ctx.memory.get(slot);
        return {
          decimal: stored.decimal,
          exact: stored.exact,
          complex: stored.complex,
        };
      }
      throw new SyntaxErrorCalc(`Syntax ERROR: Unknown variable "${node.name}"`);
    }

    case 'Unary': {
      const val = evaluateNode(node.operand, ctx);
      if (node.op === '+') return val;
      if (isComplexVal(val)) return makeComplex(val.complex.neg());
      return makeReal(val.decimal.neg(), val.exact ? val.exact.neg() : null);
    }

    case 'Postfix': {
      const val = evaluateNode(node.operand, ctx);
      switch (node.op) {
        case 'sq': {
          if (isComplexVal(val)) return makeComplex(val.complex.mul(val.complex));
          const ex = val.exact ? val.exact.powInt(2n) : null;
          return makeReal(val.decimal.mul(val.decimal), ex);
        }
        case 'cube': {
          if (isComplexVal(val)) return makeComplex(val.complex.mul(val.complex).mul(val.complex));
          const ex = val.exact ? val.exact.powInt(3n) : null;
          return makeReal(val.decimal.pow(3), ex);
        }
        case 'inv': {
          if (isComplexVal(val)) return makeComplex(ComplexDecimal.ONE.div(val.complex));
          if (val.decimal.isZero()) throw new MathError('Math ERROR: Division by zero');
          const ex = val.exact ? ExactScalar.ONE.div(val.exact) : null;
          return makeReal(DEC_ONE.div(val.decimal), ex);
        }
        case '!': {
          const n = requireExactBigInt(val, 'Factorial');
          const f = factorialBigInt(n);
          return makeReal(new CalcDecimal(f.toString()), ExactScalar.fromBigInt(f));
        }
        case '%': {
          if (isComplexVal(val)) throw new MathError('Math ERROR: % requires real number');
          const hundred = ExactScalar.fromBigInt(100n);
          const ex = val.exact ? val.exact.div(hundred) : null;
          return makeReal(val.decimal.div(100), ex);
        }
        case 'deg': {
          if (isComplexVal(val)) throw new MathError('Math ERROR: ° requires real angle');
          // Convert degrees into active angle unit so sin(180°) works identically in D, R, and G!
          if (ctx.settings.angleUnit === 'D') {
            return val;
          }
          if (ctx.settings.angleUnit === 'R') {
            const factorExact = ExactScalar.fromFraction(new Fraction(1n, 180n), 'pi');
            const ex = val.exact ? val.exact.mul(factorExact) : null;
            return makeReal(val.decimal.mul(DEC_PI).div(180), ex);
          }
          // Gradians: 1° = 10/9 grad
          const factorExact = ExactScalar.fromFraction(new Fraction(10n, 9n));
          const ex = val.exact ? val.exact.mul(factorExact) : null;
          return makeReal(val.decimal.mul(10).div(9), ex);
        }
      }
      break;
    }

    case 'Binary':
      return evaluateBinary(node, ctx);

    case 'Call':
      return evaluateCall(node.name, node.args, ctx);

    case 'Integral': {
      const aVal = evaluateNode(node.lower, ctx);
      const bVal = evaluateNode(node.upper, ctx);
      if (isComplexVal(aVal) || isComplexVal(bVal)) {
        throw new MathError('Math ERROR: Integral bounds must be real');
      }
      const res = integrateGK15(
        (x) => {
          const innerCtx: EvalContext = {
            ...ctx,
            locals: { ...(ctx.locals ?? {}), [node.variable]: makeReal(x, null) },
          };
          const out = evaluateNode(node.body, innerCtx);
          if (isComplexVal(out)) throw new MathError('Math ERROR: Complex integrand');
          return out.decimal;
        },
        aVal.decimal,
        bVal.decimal
      );
      return makeReal(res.value, null);
    }

    case 'Derivative': {
      const x0Val = evaluateNode(node.point, ctx);
      if (isComplexVal(x0Val)) {
        throw new MathError('Math ERROR: Derivative point must be real');
      }
      const exprLatex = astToLatex(node.body);
      const allowSymbolic = ctx.settings.angleUnit === 'R' || !/\\(sin|cos|tan|arcsin|arccos|arctan)/.test(exprLatex);
      const res = differentiateAtPoint(
        (x) => {
          const innerCtx: EvalContext = {
            ...ctx,
            locals: { ...(ctx.locals ?? {}), [node.variable]: makeReal(x, null) },
          };
          const out = evaluateNode(node.body, innerCtx);
          if (isComplexVal(out)) throw new MathError('Math ERROR: Complex derivative');
          return out.decimal;
        },
        x0Val.decimal,
        { exprLatex, variable: node.variable, allowSymbolic }
      );
      return makeReal(res.value, null);
    }

    case 'Aggregate': {
      const startVal = evaluateNode(node.start, ctx);
      const endVal = evaluateNode(node.end, ctx);
      const startN = requireExactBigInt(startVal, node.kind);
      const endN = requireExactBigInt(endVal, node.kind);
      if (endN < startN) {
        return node.kind === 'sum'
          ? makeReal(DEC_ZERO, ExactScalar.ZERO)
          : makeReal(DEC_ONE, ExactScalar.ONE);
      }
      if (endN - startN > 100000n) {
        throw new MathError('Math ERROR: Iteration count exceeds limit');
      }

      let accDec = node.kind === 'sum' ? DEC_ZERO : DEC_ONE;
      let accExact: ExactScalar | null = node.kind === 'sum' ? ExactScalar.ZERO : ExactScalar.ONE;

      for (let k = startN; k <= endN; k++) {
        const kVal = makeReal(new CalcDecimal(k.toString()), ExactScalar.fromBigInt(k));
        const innerCtx: EvalContext = {
          ...ctx,
          locals: { ...(ctx.locals ?? {}), [node.variable]: kVal },
        };
        const term = evaluateNode(node.body, innerCtx);
        if (isComplexVal(term)) {
          throw new MathError(`Math ERROR: Complex term in ${node.kind}`);
        }
        if (node.kind === 'sum') {
          accDec = accDec.add(term.decimal);
          accExact = accExact && term.exact ? accExact.add(term.exact) : null;
        } else {
          accDec = accDec.mul(term.decimal);
          accExact = accExact && term.exact ? accExact.mul(term.exact) : null;
        }
      }
      return makeReal(accDec, accExact);
    }
  }
  throw new SyntaxErrorCalc('Syntax ERROR: Invalid AST node');
}

function evaluateBinary(
  node: Extract<AstNode, { type: 'Binary' }>,
  ctx: EvalContext
): InternalValue {
  const left = evaluateNode(node.left, ctx);
  const right = evaluateNode(node.right, ctx);

  if (node.op === 'polar') {
    if (isComplexVal(left) || isComplexVal(right)) {
      throw new MathError('Math ERROR: Polar operands must be real');
    }
    return makeComplex(ComplexDecimal.fromPolar(left.decimal, right.decimal, ctx.settings.angleUnit));
  }

  if (node.op === 'divrem') {
    const a = requireExactBigInt(left, '÷R');
    const b = requireExactBigInt(right, '÷R');
    const dr = divRemBigInt(a, b);
    return {
      decimal: new CalcDecimal(dr.quotient.toString()),
      exact: ExactScalar.fromBigInt(dr.quotient),
      divRem: dr,
    };
  }

  if (node.op === 'nCr') {
    const n = requireExactBigInt(left, 'nCr');
    const r = requireExactBigInt(right, 'nCr');
    const res = nCrBigInt(n, r);
    return makeReal(new CalcDecimal(res.toString()), ExactScalar.fromBigInt(res));
  }

  if (node.op === 'nPr') {
    const n = requireExactBigInt(left, 'nPr');
    const r = requireExactBigInt(right, 'nPr');
    const res = nPrBigInt(n, r);
    return makeReal(new CalcDecimal(res.toString()), ExactScalar.fromBigInt(res));
  }

  // Promote to complex if either operand is complex
  if (isComplexVal(left) || isComplexVal(right)) {
    const lc = asComplex(left);
    const rc = asComplex(right);
    switch (node.op) {
      case '+':
        return makeComplex(lc.add(rc));
      case '-':
        return makeComplex(lc.sub(rc));
      case '*':
        return makeComplex(lc.mul(rc));
      case '/':
        return makeComplex(lc.div(rc));
      case '^':
        return makeComplex(lc.pow(rc));
    }
  }

  switch (node.op) {
    case '+': {
      const ex = left.exact && right.exact ? left.exact.add(right.exact) : null;
      return makeReal(left.decimal.add(right.decimal), ex);
    }
    case '-': {
      const ex = left.exact && right.exact ? left.exact.sub(right.exact) : null;
      return makeReal(left.decimal.sub(right.decimal), ex);
    }
    case '*': {
      const ex = left.exact && right.exact ? left.exact.mul(right.exact) : null;
      return makeReal(left.decimal.mul(right.decimal), ex);
    }
    case '/': {
      if (right.decimal.isZero()) {
        throw new MathError('Math ERROR: Division by zero');
      }
      const ex = left.exact && right.exact ? left.exact.div(right.exact) : null;
      return makeReal(left.decimal.div(right.decimal), ex);
    }
    case '^': {
      // Handle 0^0 and 0^(-k)
      if (left.decimal.isZero()) {
        if (right.decimal.lte(0)) {
          throw new MathError('Math ERROR: 0 raised to non-positive exponent');
        }
        return makeReal(DEC_ZERO, ExactScalar.ZERO);
      }

      // Check exact integer or half-integer exponent
      const expFrac = right.exact?.asFraction() ?? null;
      if (expFrac && expFrac.isInteger()) {
        const ex = left.exact ? left.exact.powInt(expFrac.num) : null;
        return makeReal(left.decimal.pow(right.decimal), ex);
      }
      if (expFrac && expFrac.den === 2n && left.decimal.gte(0)) {
        const sqrtEx = left.exact ? left.exact.sqrt() : null;
        const ex = sqrtEx ? sqrtEx.powInt(expFrac.num) : null;
        return makeReal(left.decimal.pow(right.decimal), ex);
      }

      // Negative base with non-integer exponent
      if (left.decimal.isNegative()) {
        // Odd-denominator rational exponent e.g. (-8)^(1/3) = -2 in real mode
        if (expFrac && expFrac.den % 2n === 1n) {
          const absPow = left.decimal.abs().pow(right.decimal);
          const sign = expFrac.num % 2n === 0n ? 1 : -1;
          const rootEx = left.exact ? left.exact.nthRoot(expFrac.den)?.powInt(expFrac.num) ?? null : null;
          return makeReal(sign < 0 ? absPow.neg() : absPow, rootEx);
        }
        if (ctx.settings.complexMode) {
          return makeComplex(asComplex(left).pow(asComplex(right)));
        }
        throw new MathError('Math ERROR: Negative base with fractional exponent');
      }

      return makeReal(left.decimal.pow(right.decimal), null);
    }
  }
}

function evaluateCall(name: string, argNodes: AstNode[], ctx: EvalContext): InternalValue {
  const args = argNodes.map((a) => evaluateNode(a, ctx));
  const requireArgs = (min: number, max = min) => {
    if (args.length < min || args.length > max) {
      throw new SyntaxErrorCalc(`Syntax ERROR: ${name}() expects ${min === max ? min : `${min}-${max}`} argument(s)`);
    }
  };

  switch (name) {
    case 'sqrt': {
      requireArgs(1);
      const v = args[0];
      if (isComplexVal(v)) return makeComplex(v.complex.sqrt());
      if (v.decimal.isNegative()) {
        if (ctx.settings.complexMode) {
          return makeComplex(new ComplexDecimal(DEC_ZERO, v.decimal.abs().sqrt()));
        }
        throw new MathError('Math ERROR: Square root of negative number');
      }
      const ex = v.exact ? v.exact.sqrt() : null;
      return makeReal(v.decimal.sqrt(), ex);
    }

    case 'cbrt': {
      requireArgs(1);
      const v = args[0];
      if (isComplexVal(v)) return makeComplex(v.complex.pow(new ComplexDecimal(new CalcDecimal(1).div(3))));
      const ex = v.exact ? v.exact.nthRoot(3n) : null;
      const res = v.decimal.isNegative()
        ? v.decimal.abs().cbrt().neg()
        : v.decimal.cbrt();
      return makeReal(res, ex);
    }

    case 'nthroot': {
      requireArgs(2);
      const n = requireExactBigInt(args[0], 'nthRoot');
      const v = args[1];
      if (n <= 0n) throw new MathError('Math ERROR: Root index must be positive');
      if (v.decimal.isNegative() && n % 2n === 0n) {
        if (ctx.settings.complexMode) {
          return makeComplex(asComplex(v).pow(new ComplexDecimal(DEC_ONE.div(n.toString()))));
        }
        throw new MathError('Math ERROR: Even root of negative number');
      }
      const ex = v.exact ? v.exact.nthRoot(n) : null;
      const absRes = v.decimal.abs().pow(DEC_ONE.div(new CalcDecimal(n.toString())));
      return makeReal(v.decimal.isNegative() ? absRes.neg() : absRes, ex);
    }

    case 'sin':
    case 'cos':
    case 'tan': {
      requireArgs(1);
      const v = args[0];
      if (isComplexVal(v)) throw new MathError(`Math ERROR: ${name} requires real angle`);
      const exactTrig = tryExactTrig(name, v.exact, v.decimal, ctx.settings.angleUnit);
      if (exactTrig !== null) {
        return makeReal(exactTrig.toDecimal(), exactTrig);
      }
      const rad = angleToRadians(v.decimal, ctx.settings.angleUnit);
      if (name === 'sin') return makeReal(rad.sin(), null);
      if (name === 'cos') return makeReal(rad.cos(), null);
      const cosVal = snapZero(rad.cos());
      if (cosVal.isZero()) throw new MathError('Math ERROR: tan undefined');
      return makeReal(rad.sin().div(cosVal), null);
    }

    case 'asin':
    case 'arcsin':
    case 'acos':
    case 'arccos':
    case 'atan':
    case 'arctan': {
      requireArgs(1);
      const v = args[0];
      if (isComplexVal(v)) throw new MathError(`Math ERROR: ${name} requires real input`);
      const canonical =
        name === 'asin' || name === 'arcsin'
          ? 'asin'
          : name === 'acos' || name === 'arccos'
            ? 'acos'
            : 'atan';
      if ((canonical === 'asin' || canonical === 'acos') && v.decimal.abs().gt(1)) {
        throw new MathError(`Math ERROR: ${canonical} domain is [-1, 1]`);
      }
      const exactInv = tryExactInverseTrig(canonical, v.exact, ctx.settings.angleUnit);
      if (exactInv !== null) {
        return makeReal(exactInv.toDecimal(), exactInv);
      }
      const rad =
        canonical === 'asin'
          ? v.decimal.asin()
          : canonical === 'acos'
            ? v.decimal.acos()
            : v.decimal.atan();
      return makeReal(radiansToAngle(rad, ctx.settings.angleUnit), null);
    }

    case 'sinh':
      requireArgs(1);
      return makeReal(args[0].decimal.sinh(), null);
    case 'cosh':
      requireArgs(1);
      return makeReal(args[0].decimal.cosh(), null);
    case 'tanh':
      requireArgs(1);
      return makeReal(args[0].decimal.tanh(), null);
    case 'asinh':
      requireArgs(1);
      return makeReal(args[0].decimal.asinh(), null);
    case 'acosh':
      requireArgs(1);
      if (args[0].decimal.lt(1)) throw new MathError('Math ERROR: acosh domain is [1, +∞)');
      return makeReal(args[0].decimal.acosh(), null);
    case 'atanh':
      requireArgs(1);
      if (args[0].decimal.abs().gte(1)) throw new MathError('Math ERROR: atanh domain is (-1, 1)');
      return makeReal(args[0].decimal.atanh(), null);

    case 'ln': {
      requireArgs(1);
      const v = args[0];
      if (v.decimal.lte(0)) throw new MathError('Math ERROR: ln domain is (0, +∞)');
      if (v.exact && v.exact.isPureRational() && v.exact.asFraction()?.isOne()) {
        return makeReal(DEC_ZERO, ExactScalar.ZERO);
      }
      if (v.exact && v.exact.base === 'e' && v.exact.terms.size === 1 && v.exact.terms.get(1n)?.isOne()) {
        return makeReal(DEC_ONE, ExactScalar.ONE);
      }
      return makeReal(v.decimal.ln(), null);
    }

    case 'log': {
      requireArgs(1, 2);
      if (args.length === 2) {
        return evalLogBase(args[0], args[1]);
      }
      const v = args[0];
      if (v.decimal.lte(0)) throw new MathError('Math ERROR: log domain is (0, +∞)');
      return evalLogBase(makeReal(new CalcDecimal(10), ExactScalar.fromBigInt(10n)), v);
    }

    case 'logbase': {
      requireArgs(2);
      return evalLogBase(args[0], args[1]);
    }

    case 'exp': {
      requireArgs(1);
      const v = args[0];
      if (v.decimal.isZero()) return makeReal(DEC_ONE, ExactScalar.ONE);
      return makeReal(v.decimal.exp(), null);
    }

    case 'abs': {
      requireArgs(1);
      const v = args[0];
      if (isComplexVal(v)) {
        return makeReal(v.complex.abs(), null);
      }
      const ex = v.exact ? (v.decimal.isNegative() ? v.exact.neg() : v.exact) : null;
      return makeReal(v.decimal.abs(), ex);
    }

    case 'int': {
      // Casio Int(x) = truncates fractional part toward zero
      requireArgs(1);
      const t = args[0].decimal.trunc();
      return makeReal(t, ExactScalar.fromBigInt(BigInt(t.toFixed(0))));
    }

    case 'intg': {
      // Casio Intg(x) = floor(x) (largest integer <= x)
      requireArgs(1);
      const f = args[0].decimal.floor();
      return makeReal(f, ExactScalar.fromBigInt(BigInt(f.toFixed(0))));
    }

    case 'rnd': {
      requireArgs(1);
      const rounded = new CalcDecimal(args[0].decimal.toSignificantDigits(10));
      return makeReal(rounded, null);
    }

    case 'fact': {
      requireArgs(1);
      const n = requireExactBigInt(args[0], 'FACT');
      const f = factorizeBigInt(n);
      return {
        decimal: new CalcDecimal(n.toString()),
        exact: ExactScalar.fromBigInt(n),
        factorization: f,
      };
    }

    case 'gcd': {
      if (args.length < 2) throw new SyntaxErrorCalc('Syntax ERROR: GCD requires at least 2 arguments');
      let acc = requireExactBigInt(args[0], 'GCD');
      for (let i = 1; i < args.length; i++) {
        acc = gcdBigInt(acc, requireExactBigInt(args[i], 'GCD'));
      }
      return makeReal(new CalcDecimal(acc.toString()), ExactScalar.fromBigInt(acc));
    }

    case 'lcm': {
      if (args.length < 2) throw new SyntaxErrorCalc('Syntax ERROR: LCM requires at least 2 arguments');
      let acc = requireExactBigInt(args[0], 'LCM');
      for (let i = 1; i < args.length; i++) {
        acc = lcmBigInt(acc, requireExactBigInt(args[i], 'LCM'));
      }
      return makeReal(new CalcDecimal(acc.toString()), ExactScalar.fromBigInt(acc));
    }

    case 'pol': {
      requireArgs(2);
      const x = args[0].decimal;
      const y = args[1].decimal;
      const c = new ComplexDecimal(x, y);
      const polar = c.toPolar(ctx.settings.angleUnit);
      // Casio Pol(x, y) stores r in x and θ in y
      ctx.memory.sto('x', polar.r);
      ctx.memory.sto('y', polar.theta);
      return {
        decimal: polar.r,
        exact: null,
        polarTuple: polar,
      };
    }

    case 'rec': {
      requireArgs(2);
      const r = args[0].decimal;
      const theta = args[1].decimal;
      const c = ComplexDecimal.fromPolar(r, theta, ctx.settings.angleUnit);
      ctx.memory.sto('x', c.re);
      ctx.memory.sto('y', c.im);
      return {
        decimal: c.re,
        exact: null,
        rectTuple: { x: c.re, y: c.im },
      };
    }

    case 'conjg': {
      requireArgs(1);
      return makeComplex(asComplex(args[0]).conjg());
    }

    case 'arg': {
      requireArgs(1);
      return makeReal(asComplex(args[0]).arg(ctx.settings.angleUnit), null);
    }

    case 'rep': {
      requireArgs(1);
      return makeReal(asComplex(args[0]).re, null);
    }

    case 'imp': {
      requireArgs(1);
      return makeReal(asComplex(args[0]).im, null);
    }

    case 'ran': {
      requireArgs(0);
      const val = new CalcDecimal(Math.floor(Math.random() * 1000)).div(1000);
      return makeReal(val, null);
    }

    case 'ranint': {
      requireArgs(2);
      const a = requireExactBigInt(args[0], 'RanInt');
      const b = requireExactBigInt(args[1], 'RanInt');
      if (b < a) throw new MathError('Math ERROR: RanInt requires a <= b');
      const span = b - a + 1n;
      const offset = BigInt(Math.floor(Math.random() * Number(span)));
      const res = a + offset;
      return makeReal(new CalcDecimal(res.toString()), ExactScalar.fromBigInt(res));
    }

    default:
      throw new SyntaxErrorCalc(`Syntax ERROR: Unknown function "${name}"`);
  }
}

function evalLogBase(baseVal: InternalValue, argVal: InternalValue): InternalValue {
  if (baseVal.decimal.lte(0) || baseVal.decimal.eq(1) || argVal.decimal.lte(0)) {
    throw new MathError('Math ERROR: Invalid logarithm domain');
  }
  const raw = snapZero(argVal.decimal.ln().div(baseVal.decimal.ln()));
  // Detect clean exact integer logarithm (e.g. log_2(8) = 3, log_10(1000) = 3)
  const rounded = raw.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (raw.sub(rounded).abs().lt('1e-22')) {
    const k = BigInt(rounded.toFixed(0));
    const bf = baseVal.exact?.asFraction();
    const af = argVal.exact?.asFraction();
    if (bf && af && k >= -200n && k <= 200n) {
      try {
        if (bf.powInt(k).equals(af)) {
          return makeReal(new CalcDecimal(k.toString()), ExactScalar.fromBigInt(k));
        }
      } catch {
        // fallback to decimal
      }
    }
  }
  return makeReal(raw, null);
}

/**
 * Evaluate a Casio expression string and return full dual-layer (Exact + Decimal) result.
 */
export function evaluateExpression(
  input: string,
  settings: EngineSettings,
  memory: MemoryStore,
  options?: { commitAns?: boolean; locals?: Record<string, Decimal> }
): EvalResult {
  const ast = parseExpression(input);
  const localMap: Record<string, InternalValue> | undefined = options?.locals
    ? Object.fromEntries(
        Object.entries(options.locals).map(([k, v]) => [k, makeReal(v, null)])
      )
    : undefined;

  const internal = evaluateNode(ast, { settings, memory, locals: localMap });

  if (options?.commitAns !== false) {
    const stored: StoredValue = {
      decimal: internal.decimal,
      exact: internal.exact,
      complex: internal.complex,
    };
    memory.pushAns(stored);
  }

  return formatInternalToEvalResult(internal, settings);
}

export function evaluateAstDecimal(
  ast: AstNode,
  settings: EngineSettings,
  memory: MemoryStore,
  locals?: Record<string, Decimal>
): Decimal {
  const localMap: Record<string, InternalValue> | undefined = locals
    ? Object.fromEntries(Object.entries(locals).map(([k, v]) => [k, makeReal(v, null)]))
    : undefined;
  const out = evaluateNode(ast, { settings, memory, locals: localMap });
  if (isComplexVal(out)) {
    throw new MathError('Math ERROR: Expected real value');
  }
  return out.decimal;
}

function formatInternalToEvalResult(v: InternalValue, settings: EngineSettings): EvalResult {
  // ÷R special display
  if (v.divRem) {
    const exactRep: ExactRepresentation = {
      kind: 'divrem',
      text: v.divRem.text,
      latex: v.divRem.latex,
      isExact: true,
    };
    return {
      decimal: v.decimal,
      exact: exactRep,
      decimalText: v.divRem.text,
      displayText: v.divRem.text,
      displayLatex: v.divRem.latex,
      sdAlternateText: v.divRem.text,
      sdAlternateLatex: v.divRem.latex,
      divRem: v.divRem,
    };
  }

  // FACT special display
  if (v.factorization) {
    const exactRep: ExactRepresentation = {
      kind: 'factorization',
      text: v.factorization.text,
      latex: v.factorization.latex,
      isExact: true,
    };
    const decStr = v.factorization.input.toString();
    return {
      decimal: v.decimal,
      exact: exactRep,
      decimalText: decStr,
      displayText: v.factorization.text,
      displayLatex: v.factorization.latex,
      sdAlternateText: decStr,
      sdAlternateLatex: decStr,
      factorization: v.factorization,
    };
  }

  // Pol / Rec tuples
  if (v.polarTuple) {
    const rText = formatDecimalDisplay(v.polarTuple.r, settings.displayFormat, settings.fixDigits);
    const tText = formatDecimalDisplay(v.polarTuple.theta, settings.displayFormat, settings.fixDigits);
    const text = `r=${rText}, θ=${tText}`;
    const latex = `r=${decimalStringToLatex(rText)},\\; \\theta=${decimalStringToLatex(tText)}`;
    return {
      decimal: v.polarTuple.r,
      exact: null,
      decimalText: text,
      displayText: text,
      displayLatex: latex,
      sdAlternateText: text,
      sdAlternateLatex: latex,
      polarTuple: v.polarTuple,
    };
  }

  if (v.rectTuple) {
    const xText = formatDecimalDisplay(v.rectTuple.x, settings.displayFormat, settings.fixDigits);
    const yText = formatDecimalDisplay(v.rectTuple.y, settings.displayFormat, settings.fixDigits);
    const text = `x=${xText}, y=${yText}`;
    const latex = `x=${decimalStringToLatex(xText)},\\; y=${decimalStringToLatex(yText)}`;
    return {
      decimal: v.rectTuple.x,
      exact: null,
      decimalText: text,
      displayText: text,
      displayLatex: latex,
      sdAlternateText: text,
      sdAlternateLatex: latex,
      rectTuple: v.rectTuple,
    };
  }

  // Complex output
  if (isComplexVal(v)) {
    const rectText = v.complex.format('rectangular', settings.angleUnit);
    const rectLatex = v.complex.toLatex('rectangular', settings.angleUnit);
    const polarText = v.complex.format('polar', settings.angleUnit);
    const polarLatex = v.complex.toLatex('polar', settings.angleUnit);
    const primaryIsPolar = settings.complexDisplay === 'polar';
    return {
      decimal: null,
      complex: { re: v.complex.re, im: v.complex.im },
      exact: {
        kind: 'complex',
        text: primaryIsPolar ? polarText : rectText,
        latex: primaryIsPolar ? polarLatex : rectLatex,
        isExact: false,
      },
      decimalText: primaryIsPolar ? polarText : rectText,
      displayText: primaryIsPolar ? polarText : rectText,
      displayLatex: primaryIsPolar ? polarLatex : rectLatex,
      sdAlternateText: primaryIsPolar ? rectText : polarText,
      sdAlternateLatex: primaryIsPolar ? rectLatex : polarLatex,
    };
  }

  // Real output (Dual Layer: Exact + 10-sig-digit Decimal)
  const digits =
    settings.displayFormat === 'FIX'
      ? settings.fixDigits
      : settings.displayFormat === 'SCI'
        ? settings.sciDigits
        : 10;
  const decimalText = formatDecimalDisplay(v.decimal, settings.displayFormat, digits);
  const decimalLatex = decimalStringToLatex(decimalText);
  const exactRep = v.exact ? v.exact.toExactRepresentation() : null;

  const useExactPrimary =
    settings.preferExact &&
    exactRep !== null &&
    settings.displayFormat !== 'FIX' &&
    settings.displayFormat !== 'SCI';

  return {
    decimal: v.decimal,
    exact: exactRep,
    decimalText,
    displayText: useExactPrimary ? exactRep.text : decimalText,
    displayLatex: useExactPrimary ? exactRep.latex : decimalLatex,
    sdAlternateText: useExactPrimary ? decimalText : (exactRep?.text ?? decimalText),
    sdAlternateLatex: useExactPrimary ? decimalLatex : (exactRep?.latex ?? decimalLatex),
  };
}
