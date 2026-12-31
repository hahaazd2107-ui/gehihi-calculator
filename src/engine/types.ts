import type Decimal from 'decimal.js';

export type EngineAngleUnit = 'D' | 'R' | 'G';

export type DisplayFormatMode = 'NORM1' | 'NORM2' | 'FIX' | 'SCI';

export type ComplexDisplayFormat = 'rectangular' | 'polar';

export type BaseNRadix = 'DEC' | 'HEX' | 'BIN' | 'OCT';

export type MemorySlot =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'x'
  | 'y'
  | 'z'
  | 'M'
  | 'Ans'
  | 'PreAns';

export interface EngineSettings {
  angleUnit: EngineAngleUnit;
  displayFormat: DisplayFormatMode;
  fixDigits: number;
  sciDigits: number;
  complexMode: boolean;
  complexDisplay: ComplexDisplayFormat;
  preferExact: boolean;
}

export class MathError extends Error {
  readonly code: string;

  constructor(message = 'Math ERROR', code = 'MATH_ERROR') {
    super(message);
    this.name = 'MathError';
    this.code = code;
  }
}

export class SyntaxErrorCalc extends Error {
  readonly code: string;

  constructor(message = 'Syntax ERROR', code = 'SYNTAX_ERROR') {
    super(message);
    this.name = 'SyntaxErrorCalc';
    this.code = code;
  }
}

export class DimensionError extends Error {
  readonly code: string;

  constructor(message = 'Dimension ERROR', code = 'DIMENSION_ERROR') {
    super(message);
    this.name = 'DimensionError';
    this.code = code;
  }
}

export type DecimalInput = Decimal | string | number | bigint;

export interface DivRemResult {
  quotient: bigint;
  remainder: bigint;
  text: string;
  latex: string;
}

export interface PrimeFactor {
  prime: bigint;
  exponent: number;
}

export interface FactorizationResult {
  input: bigint;
  sign: 1 | -1;
  factors: PrimeFactor[];
  text: string;
  latex: string;
}

export interface ExactRepresentation {
  kind: 'fraction' | 'surd' | 'pi-multiple' | 'e-multiple' | 'symbolic' | 'complex' | 'divrem' | 'factorization';
  text: string;
  latex: string;
  mixedText?: string;
  mixedLatex?: string;
  isExact: boolean;
}

export interface ComplexNumberValue {
  re: Decimal;
  im: Decimal;
}

export interface EvalResult {
  /** High-precision decimal value (30 internal digits) when real */
  decimal: Decimal | null;
  /** Complex value when in complex mode or complex result */
  complex?: ComplexNumberValue;
  /** Exact / symbolic representation (Layer 1) for S<=>D */
  exact: ExactRepresentation | null;
  /** Formatted 10-sig-digit decimal string (Layer 2) */
  decimalText: string;
  /** Primary display text (exact if available & preferExact, else decimalText) */
  displayText: string;
  /** Primary display LaTeX */
  displayLatex: string;
  /** Secondary S<=>D toggled display text */
  sdAlternateText: string;
  /** Secondary S<=>D toggled display LaTeX */
  sdAlternateLatex: string;
  /** Optional structured extra results */
  divRem?: DivRemResult;
  factorization?: FactorizationResult;
  polarTuple?: { r: Decimal; theta: Decimal };
  rectTuple?: { x: Decimal; y: Decimal };
}
