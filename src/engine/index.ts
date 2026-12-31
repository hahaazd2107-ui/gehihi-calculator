import type Decimal from 'decimal.js';
import { astToLatex, parseExpression } from './ast';
import {
  baseNBinary,
  baseNUnary,
  convertBaseN,
  formatBaseN,
  parseBaseN,
} from './baseN';
import type { BaseNBinaryOp, BaseNUnaryOp } from './baseN';
import {
  differentiateAtPoint,
  integrateGK15,
  solveEquation,
} from './calculus';
import type { DerivativeResult, IntegrateResult, SolveResult } from './calculus';
import { simplifyLatexWithCAS } from './cas';
import { ComplexDecimal } from './complex';
import {
  CalcDecimal,
  DEC_ZERO,
  DISPLAY_SIG_DIGITS,
  INTERNAL_PRECISION,
  SNAP_ZERO_THRESHOLD,
  formatDMS,
  formatDecimalDisplay,
  snapZero,
  toDecimal,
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
import {
  binomialCD,
  binomialPD,
  erfDecimal,
  inverseNormal,
  normalCD,
  normalPD,
  poissonCD,
  poissonPD,
} from './distribution';
import { evaluateAstDecimal, evaluateExpression } from './evaluator';
import { ExactScalar } from './exact';
import { Fraction } from './fraction';
import {
  gaussJordanRREF,
  matrixAdd,
  matrixDeterminant,
  matrixIdentity,
  matrixInverse,
  matrixMultiply,
  matrixPower,
  matrixRank,
  matrixScale,
  matrixSub,
  matrixTrace,
  matrixTranspose,
  solveLinearSystem,
} from './linearAlgebra';
import type {
  FractionMatrix,
  LinearSystemSolution,
  MatrixInput,
  MatrixInputCell,
} from './linearAlgebra';
import { MemoryStore } from './memory';
import { generateTable, solveRatio, verifyRelation } from './modes';
import type { RatioForm, RatioResult, TableOptions, TableRow, VerifyResult } from './modes';
import {
  solveCubic,
  solvePolynomialInequality,
  solveQuadratic,
  solveQuartic,
} from './polynomial';
import type {
  InequalityOperator,
  InequalitySolution,
  PolynomialSolution,
} from './polynomial';
import { computeOneVarStats, computeTwoVarStats } from './statistics';
import type { OneVarStatsResult, TwoVarStatsResult } from './statistics';
import type {
  BaseNRadix,
  ComplexDisplayFormat,
  DecimalInput,
  DisplayFormatMode,
  EngineAngleUnit,
  EngineSettings,
  EvalResult,
  MemorySlot,
} from './types';
import { DimensionError, MathError, SyntaxErrorCalc } from './types';
import {
  vectorAdd,
  vectorAngle,
  vectorCross,
  vectorDot,
  vectorNorm,
  vectorScale,
  vectorSub,
  vectorUnit,
} from './vector';
import type { VectorDecimal, VectorInput } from './vector';

export const DEFAULT_ENGINE_SETTINGS: EngineSettings = {
  angleUnit: 'D',
  displayFormat: 'NORM1',
  fixDigits: 2,
  sciDigits: 3,
  complexMode: false,
  complexDisplay: 'rectangular',
  preferExact: true,
};

/**
 * Gehihi Calculator Math Engine Facade (Pure TypeScript, zero UI coupling).
 * Combines Layer 1 (Exact BigInt Fraction / Surds / π / e / CAS)
 * and Layer 2 (Decimal.js precision=30, snap-to-zero=1e-22, 10 sig digits display).
 */
export class MathEngine {
  private settings: EngineSettings;
  readonly memory: MemoryStore;

  constructor(initialSettings: Partial<EngineSettings> = {}) {
    this.settings = { ...DEFAULT_ENGINE_SETTINGS, ...initialSettings };
    this.memory = new MemoryStore();
  }

  getSettings(): EngineSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<EngineSettings>): void {
    this.settings = { ...this.settings, ...patch };
  }

  setAngleUnit(unit: EngineAngleUnit): void {
    this.settings.angleUnit = unit;
  }

  setDisplayFormat(mode: DisplayFormatMode, digits?: number): void {
    this.settings.displayFormat = mode;
    if (mode === 'FIX' && digits !== undefined) this.settings.fixDigits = digits;
    if (mode === 'SCI' && digits !== undefined) this.settings.sciDigits = digits;
  }

  setComplexMode(enabled: boolean, display?: ComplexDisplayFormat): void {
    this.settings.complexMode = enabled;
    if (display) this.settings.complexDisplay = display;
  }

  /** Menu 1 & 2: Evaluate Casio expression string (supports Exact + Decimal + Complex + S<=>D) */
  evaluate(expression: string, options?: { commitAns?: boolean; locals?: Record<string, DecimalInput> }): EvalResult {
    const localsDec = options?.locals
      ? Object.fromEntries(Object.entries(options.locals).map(([k, v]) => [k, toDecimal(v)]))
      : undefined;
    return evaluateExpression(expression, this.settings, this.memory, {
      commitAns: options?.commitAns,
      locals: localsDec,
    });
  }

  /** Direct numerical definite integral ∫_a^b f(x) dx via Adaptive G7-K15 */
  integrate(
    expr: string,
    lower: DecimalInput,
    upper: DecimalInput,
    variable = 'x'
  ): IntegrateResult {
    const ast = parseExpression(expr);
    return integrateGK15(
      (x) => evaluateAstDecimal(ast, this.settings, this.memory, { [variable]: x }),
      toDecimal(lower),
      toDecimal(upper)
    );
  }

  /** Direct point derivative d/dx(expr) | x=x0 (CAS symbolic first, 5-point Richardson fallback) */
  derivative(expr: string, x0: DecimalInput, variable = 'x'): DerivativeResult {
    const ast = parseExpression(expr);
    const exprLatex = astToLatex(ast);
    const allowSymbolic =
      this.settings.angleUnit === 'R' || !/\\(sin|cos|tan|arcsin|arccos|arctan)/.test(exprLatex);
    return differentiateAtPoint(
      (x) => evaluateAstDecimal(ast, this.settings, this.memory, { [variable]: x }),
      toDecimal(x0),
      { exprLatex, variable, allowSymbolic }
    );
  }

  /**
   * SHIFT + CALC (SOLVE): Solve `L(x) = R(x)` (or `f(x)` as `f(x) = 0`)
   * using Newton–Raphson + Brent's Method + Secant on 30-digit Decimal.
   * Returns root `x` and verification residual `L - R`.
   */
  solve(
    equation: string,
    options?: { variable?: string; initialGuess?: DecimalInput }
  ): SolveResult {
    const variable = options?.variable ?? 'x';
    const parts = equation.split('=');
    if (parts.length > 2) {
      throw new SyntaxErrorCalc('Syntax ERROR: Multiple "=" signs in SOLVE');
    }

    const leftAst = parseExpression(parts[0]);
    const rightAst = parts.length === 2 ? parseExpression(parts[1]) : null;

    const g = (x: Decimal): Decimal => {
      const lVal = evaluateAstDecimal(leftAst, this.settings, this.memory, { [variable]: x });
      if (!rightAst) return lVal;
      const rVal = evaluateAstDecimal(rightAst, this.settings, this.memory, { [variable]: x });
      return lVal.sub(rVal);
    };

    const guess = options?.initialGuess !== undefined ? toDecimal(options.initialGuess) : DEC_ZERO;
    const result = solveEquation(g, { initialGuess: guess });

    // Store solved value into variable memory (e.g. x) just like Casio fx-580VN X
    const slot = MemoryStore.normalizeSlot(variable);
    if (slot) {
      this.memory.sto(slot, result.root);
    }
    return result;
  }

  /** Menu 3: Base-N helpers */
  baseN = {
    parse: (raw: string, base: BaseNRadix) => parseBaseN(raw, base),
    format: (val: bigint, base: BaseNRadix) => formatBaseN(val, base),
    convert: (raw: string, from: BaseNRadix, to: BaseNRadix) => convertBaseN(raw, from, to),
    binary: (a: bigint, b: bigint, op: BaseNBinaryOp) => baseNBinary(a, b, op),
    unary: (a: bigint, op: BaseNUnaryOp) => baseNUnary(a, op),
  };

  /** Menu 4: Matrix operations on exact BigInt Fraction */
  matrix = {
    add: (A: MatrixInput, B: MatrixInput): FractionMatrix => matrixAdd(A, B),
    sub: (A: MatrixInput, B: MatrixInput): FractionMatrix => matrixSub(A, B),
    scale: (A: MatrixInput, k: MatrixInputCell): FractionMatrix => matrixScale(A, k),
    multiply: (A: MatrixInput, B: MatrixInput): FractionMatrix => matrixMultiply(A, B),
    transpose: (A: MatrixInput): FractionMatrix => matrixTranspose(A),
    determinant: (A: MatrixInput): Fraction => matrixDeterminant(A),
    inverse: (A: MatrixInput): FractionMatrix => matrixInverse(A),
    rank: (A: MatrixInput): number => matrixRank(A),
    trace: (A: MatrixInput): Fraction => matrixTrace(A),
    power: (A: MatrixInput, n: number): FractionMatrix => matrixPower(A, n),
    identity: (n: number): FractionMatrix => matrixIdentity(n),
    rref: (A: MatrixInput) => gaussJordanRREF(A),
  };

  /** Menu 5: 2D / 3D Vectors */
  vector = {
    add: (a: VectorInput, b: VectorInput): VectorDecimal => vectorAdd(a, b),
    sub: (a: VectorInput, b: VectorInput): VectorDecimal => vectorSub(a, b),
    scale: (v: VectorInput, k: DecimalInput): VectorDecimal => vectorScale(v, k),
    dot: (a: VectorInput, b: VectorInput): Decimal => vectorDot(a, b),
    cross: (a: VectorInput, b: VectorInput): VectorDecimal => vectorCross(a, b),
    norm: (v: VectorInput): Decimal => vectorNorm(v),
    unit: (v: VectorInput): VectorDecimal => vectorUnit(v),
    angle: (a: VectorInput, b: VectorInput, unit?: EngineAngleUnit): Decimal =>
      vectorAngle(a, b, unit ?? this.settings.angleUnit),
  };

  /** Menu 6: 1-Var & 2-Var Statistics */
  statistics = {
    oneVar: (values: readonly DecimalInput[], freqs?: readonly DecimalInput[]): OneVarStatsResult =>
      computeOneVarStats(values, freqs),
    twoVar: (
      xs: readonly DecimalInput[],
      ys: readonly DecimalInput[],
      freqs?: readonly DecimalInput[]
    ): TwoVarStatsResult => computeTwoVarStats(xs, ys, freqs),
  };

  /** Menu 7: Probability Distributions */
  distribution = {
    normalPD,
    normalCD,
    inverseNormal,
    binomialPD,
    binomialCD,
    poissonPD,
    poissonCD,
    erf: erfDecimal,
  };

  /** Menu 8: Table Mode */
  table(options: TableOptions): TableRow[] {
    return generateTable(options, this.settings, this.memory);
  }

  /** Menu 9 -> 1: Linear System (2-4+ unknowns) on exact BigInt Fraction */
  solveLinearSystem(A: MatrixInput, b: MatrixInputCell[]): LinearSystemSolution {
    return solveLinearSystem(A, b);
  }

  /** Menu 9 -> 2: Polynomial Equations (Degree 2, 3, 4) */
  polynomial = {
    quadratic: (a: DecimalInput, b: DecimalInput, c: DecimalInput): PolynomialSolution =>
      solveQuadratic(a, b, c),
    cubic: (a: DecimalInput, b: DecimalInput, c: DecimalInput, d: DecimalInput): PolynomialSolution =>
      solveCubic(a, b, c, d),
    quartic: (
      a: DecimalInput,
      b: DecimalInput,
      c: DecimalInput,
      d: DecimalInput,
      e: DecimalInput
    ): PolynomialSolution => solveQuartic(a, b, c, d, e),
  };

  /** Menu A: Polynomial Inequalities (Degree 2, 3, 4) */
  solveInequality(coeffs: DecimalInput[], op: InequalityOperator): InequalitySolution {
    return solvePolynomialInequality(coeffs, op);
  }

  /** Menu B: Verify (Đúng / Sai) */
  verify(statement: string): VerifyResult {
    return verifyRelation(statement, this.settings, this.memory);
  }

  /** Menu C: Ratio (Tỉ lệ thức) */
  solveRatio(
    form: RatioForm,
    a: DecimalInput | Fraction,
    b: DecimalInput | Fraction,
    third: DecimalInput | Fraction
  ): RatioResult {
    return solveRatio(form, a, b, third);
  }

  /** Variable memory shortcuts (STO / RCL / M+ / M-) */
  sto(slot: MemorySlot, value: DecimalInput | Fraction | ExactScalar): void {
    this.memory.sto(slot, value);
  }

  rcl(slot: MemorySlot) {
    return this.memory.rcl(slot);
  }

  mPlus(expressionOrValue: string | DecimalInput): void {
    if (typeof expressionOrValue === 'string') {
      const res = this.evaluate(expressionOrValue, { commitAns: false });
      this.memory.mPlus({
        decimal: res.decimal ?? DEC_ZERO,
        exact: null,
        complex: res.complex ? new ComplexDecimal(res.complex.re, res.complex.im) : undefined,
      });
    } else {
      this.memory.mPlus({ decimal: toDecimal(expressionOrValue), exact: null });
    }
  }

  mMinus(expressionOrValue: string | DecimalInput): void {
    if (typeof expressionOrValue === 'string') {
      const res = this.evaluate(expressionOrValue, { commitAns: false });
      this.memory.mMinus({
        decimal: res.decimal ?? DEC_ZERO,
        exact: null,
        complex: res.complex ? new ComplexDecimal(res.complex.re, res.complex.im) : undefined,
      });
    } else {
      this.memory.mMinus({ decimal: toDecimal(expressionOrValue), exact: null });
    }
  }
}

export {
  CalcDecimal,
  ComplexDecimal,
  DISPLAY_SIG_DIGITS,
  DimensionError,
  ExactScalar,
  Fraction,
  INTERNAL_PRECISION,
  MathError,
  MemoryStore,
  SNAP_ZERO_THRESHOLD,
  SyntaxErrorCalc,
  baseNBinary,
  baseNUnary,
  binomialCD,
  binomialPD,
  computeOneVarStats,
  computeTwoVarStats,
  convertBaseN,
  differentiateAtPoint,
  divRemBigInt,
  erfDecimal,
  evaluateExpression,
  factorialBigInt,
  factorizeBigInt,
  formatBaseN,
  formatDMS,
  formatDecimalDisplay,
  gaussJordanRREF,
  gcdBigInt,
  generateTable,
  integrateGK15,
  inverseNormal,
  lcmBigInt,
  matrixAdd,
  matrixDeterminant,
  matrixIdentity,
  matrixInverse,
  matrixMultiply,
  matrixPower,
  matrixRank,
  matrixScale,
  matrixSub,
  matrixTrace,
  matrixTranspose,
  nCrBigInt,
  nPrBigInt,
  normalCD,
  normalPD,
  parseBaseN,
  parseExpression,
  poissonCD,
  poissonPD,
  simplifyLatexWithCAS,
  snapZero,
  solveCubic,
  solveEquation,
  solveLinearSystem,
  solvePolynomialInequality,
  solveQuadratic,
  solveQuartic,
  solveRatio,
  toDecimal,
  vectorAdd,
  vectorAngle,
  vectorCross,
  vectorDot,
  vectorNorm,
  vectorScale,
  vectorSub,
  vectorUnit,
  verifyRelation,
};

export type {
  BaseNBinaryOp,
  BaseNRadix,
  BaseNUnaryOp,
  ComplexDisplayFormat,
  DecimalInput,
  DerivativeResult,
  DisplayFormatMode,
  EngineAngleUnit,
  EngineSettings,
  EvalResult,
  FractionMatrix,
  InequalityOperator,
  InequalitySolution,
  IntegrateResult,
  LinearSystemSolution,
  MatrixInput,
  MatrixInputCell,
  MemorySlot,
  OneVarStatsResult,
  PolynomialSolution,
  RatioForm,
  RatioResult,
  SolveResult,
  TableOptions,
  TableRow,
  TwoVarStatsResult,
  VectorDecimal,
  VectorInput,
  VerifyResult,
};
