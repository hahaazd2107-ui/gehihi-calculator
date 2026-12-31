import type Decimal from 'decimal.js';
import { parseExpression } from './ast';
import { CalcDecimal, formatDecimalDisplay, snapZero, toDecimal } from './decimalConfig';
import { evaluateAstDecimal, evaluateExpression } from './evaluator';
import { Fraction } from './fraction';
import type { MemoryStore } from './memory';
import type { DecimalInput, EngineSettings } from './types';
import { MathError, SyntaxErrorCalc } from './types';

/* ============================================================================
   Menu 8: Table Mode — evaluate f(x) and optional g(x) over [start, end] with step
   ============================================================================ */

export interface TableRow {
  x: Decimal;
  fx: Decimal | null;
  gx?: Decimal | null;
  fxError?: string;
  gxError?: string;
}

export interface TableOptions {
  fxExpr: string;
  gxExpr?: string;
  start: DecimalInput;
  end: DecimalInput;
  step: DecimalInput;
  variable?: string;
  maxRows?: number;
}

export function generateTable(
  options: TableOptions,
  settings: EngineSettings,
  memory: MemoryStore
): TableRow[] {
  const start = toDecimal(options.start);
  const end = toDecimal(options.end);
  const step = toDecimal(options.step);
  const variable = options.variable ?? 'x';
  const maxRows = options.maxRows ?? 200;

  if (step.isZero()) {
    throw new MathError('Math ERROR: Table step cannot be 0');
  }
  if ((end.gt(start) && step.lt(0)) || (end.lt(start) && step.gt(0))) {
    throw new MathError('Math ERROR: Step sign does not move from start toward end');
  }

  const fAst = parseExpression(options.fxExpr);
  const gAst = options.gxExpr ? parseExpression(options.gxExpr) : null;

  const rows: TableRow[] = [];
  const dir = step.gt(0) ? 1 : -1;
  const eps = step.abs().mul('1e-12');

  for (let k = 0; k < maxRows; k++) {
    // Use start + k * step to guarantee ZERO cumulative drift!
    const x = snapZero(start.add(step.mul(k)));
    if (dir > 0 && x.gt(end.add(eps))) break;
    if (dir < 0 && x.lt(end.sub(eps))) break;

    let fx: Decimal | null = null;
    let fxError: string | undefined;
    try {
      fx = snapZero(evaluateAstDecimal(fAst, settings, memory, { [variable]: x }));
    } catch (err) {
      fxError = err instanceof Error ? err.message : 'Math ERROR';
    }

    const row: TableRow = { x, fx, fxError };
    if (gAst) {
      try {
        row.gx = snapZero(evaluateAstDecimal(gAst, settings, memory, { [variable]: x }));
      } catch (err) {
        row.gx = null;
        row.gxError = err instanceof Error ? err.message : 'Math ERROR';
      }
    }
    rows.push(row);
  }

  return rows;
}

/* ============================================================================
   Menu B: Verify Mode (Đúng / Sai) — evaluate relational statements
   ============================================================================ */

export type VerifyOperator = '=' | '!=' | '≠' | '>' | '<' | '>=' | '≥' | '<=' | '≤';

export interface VerifyResult {
  passed: boolean;
  labelVi: 'Đúng' | 'Sai';
  leftValue: Decimal;
  rightValue: Decimal;
  operator: VerifyOperator;
}

export function verifyRelation(
  statement: string,
  settings: EngineSettings,
  memory: MemoryStore
): VerifyResult {
  const match = statement.match(/^(.*?)(!=|≠|>=|≥|<=|≤|=|>|<)(.*)$/);
  if (!match) {
    throw new SyntaxErrorCalc('Syntax ERROR: Verify requires a relation (=, ≠, >, <, ≥, ≤)');
  }
  const leftExpr = match[1].trim();
  const op = match[2] as VerifyOperator;
  const rightExpr = match[3].trim();
  if (!leftExpr || !rightExpr) {
    throw new SyntaxErrorCalc('Syntax ERROR: Missing operand in Verify');
  }

  const leftRes = evaluateExpression(leftExpr, settings, memory, { commitAns: false });
  const rightRes = evaluateExpression(rightExpr, settings, memory, { commitAns: false });
  if (leftRes.decimal === null || rightRes.decimal === null) {
    throw new MathError('Math ERROR: Verify supports real values');
  }

  const diff = snapZero(leftRes.decimal.sub(rightRes.decimal), new CalcDecimal('1e-18'));
  let passed: boolean;
  switch (op) {
    case '=':
      passed = diff.isZero();
      break;
    case '!=':
    case '≠':
      passed = !diff.isZero();
      break;
    case '>':
      passed = diff.gt(0);
      break;
    case '<':
      passed = diff.lt(0);
      break;
    case '>=':
    case '≥':
      passed = diff.gte(0);
      break;
    case '<=':
    case '≤':
      passed = diff.lte(0);
      break;
  }

  return {
    passed,
    labelVi: passed ? 'Đúng' : 'Sai',
    leftValue: leftRes.decimal,
    rightValue: rightRes.decimal,
    operator: op,
  };
}

/* ============================================================================
   Menu C: Ratio Mode (Tỉ lệ thức) — solve A:B = X:D or A:B = C:X exactly
   ============================================================================ */

export type RatioForm = 'A:B=X:D' | 'A:B=C:X';

export interface RatioResult {
  form: RatioForm;
  exact: Fraction;
  decimal: Decimal;
  text: string;
  latex: string;
}

export function solveRatio(
  form: RatioForm,
  aIn: DecimalInput | Fraction,
  bIn: DecimalInput | Fraction,
  thirdIn: DecimalInput | Fraction
): RatioResult {
  const A = Fraction.fromInput(aIn);
  const B = Fraction.fromInput(bIn);
  const third = Fraction.fromInput(thirdIn);

  let X: Fraction;
  if (form === 'A:B=X:D') {
    // A / B = X / D  =>  X = (A * D) / B
    if (B.isZero()) throw new MathError('Math ERROR: B cannot be 0 in A:B = X:D');
    X = A.mul(third).div(B);
  } else {
    // A / B = C / X  =>  X = (B * C) / A
    if (A.isZero()) throw new MathError('Math ERROR: A cannot be 0 in A:B = C:X');
    X = B.mul(third).div(A);
  }

  const decimal = snapZero(X.toDecimal());
  return {
    form,
    exact: X,
    decimal,
    text: X.toString(),
    latex: X.toLatex(),
  };
}

export function formatRatioDecimal(res: RatioResult): string {
  return formatDecimalDisplay(res.decimal);
}
