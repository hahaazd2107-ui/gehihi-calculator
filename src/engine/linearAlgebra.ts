import type Decimal from 'decimal.js';
import { Fraction } from './fraction';
import type { DecimalInput } from './types';
import { DimensionError, MathError } from './types';

export type MatrixInputCell = Fraction | DecimalInput;
export type MatrixInput = MatrixInputCell[][];
export type FractionMatrix = Fraction[][];

export type LinearSystemStatus = 'unique' | 'no_solution' | 'infinite';

export interface LinearSystemSolution {
  status: LinearSystemStatus;
  /** Exact Fraction solution vector when status === 'unique' */
  exact?: Fraction[];
  /** 30-digit Decimal solution vector when status === 'unique' */
  decimal?: Decimal[];
  /** Reduced Row Echelon Form of augmented matrix [A | b] */
  rref: FractionMatrix;
  rankA: number;
  rankAugmented: number;
  freeVariableIndices: number[];
}

export function toFractionMatrix(input: MatrixInput): FractionMatrix {
  if (input.length === 0 || input[0].length === 0) {
    throw new DimensionError('Dimension ERROR: Matrix cannot be empty');
  }
  const cols = input[0].length;
  return input.map((row) => {
    if (row.length !== cols) {
      throw new DimensionError('Dimension ERROR: Jagged matrix rows');
    }
    return row.map((cell) => Fraction.fromInput(cell));
  });
}

function cloneMatrix(m: FractionMatrix): FractionMatrix {
  return m.map((row) => [...row]);
}

/**
 * Gauss–Jordan Elimination with Partial Pivoting on exact BigInt Fraction!
 * Mutates nothing; returns exact RREF, pivot columns, row-swap parity, and pivot product.
 */
export function gaussJordanRREF(
  matrixIn: MatrixInput,
  maxPivotCols?: number
): {
  rref: FractionMatrix;
  pivotCols: number[];
  swapCount: number;
  pivotProduct: Fraction;
} {
  const m = cloneMatrix(toFractionMatrix(matrixIn));
  const rows = m.length;
  const cols = m[0].length;
  const colLimit = maxPivotCols !== undefined ? Math.min(cols, maxPivotCols) : cols;

  let pivotRow = 0;
  let swapCount = 0;
  let pivotProduct = Fraction.ONE;
  const pivotCols: number[] = [];

  for (let col = 0; col < colLimit && pivotRow < rows; col++) {
    // Partial pivoting: select row >= pivotRow with maximum |m[r][col]|
    let bestRow = -1;
    let bestAbs = Fraction.ZERO;
    for (let r = pivotRow; r < rows; r++) {
      const candidate = m[r][col].abs();
      if (!candidate.isZero() && (bestRow === -1 || candidate.cmp(bestAbs) > 0)) {
        bestRow = r;
        bestAbs = candidate;
      }
    }

    if (bestRow === -1) continue; // entire column below pivotRow is zero

    if (bestRow !== pivotRow) {
      const tmp = m[pivotRow];
      m[pivotRow] = m[bestRow];
      m[bestRow] = tmp;
      swapCount++;
    }

    const pivotVal = m[pivotRow][col];
    pivotProduct = pivotProduct.mul(pivotVal);
    pivotCols.push(col);

    // Normalize pivot row so leading entry becomes exact 1
    if (!pivotVal.isOne()) {
      for (let c = col; c < cols; c++) {
        m[pivotRow][c] = m[pivotRow][c].div(pivotVal);
      }
    }

    // Eliminate ALL other rows (above and below) in this column
    for (let r = 0; r < rows; r++) {
      if (r === pivotRow) continue;
      const factor = m[r][col];
      if (factor.isZero()) continue;
      m[r][col] = Fraction.ZERO;
      for (let c = col + 1; c < cols; c++) {
        m[r][c] = m[r][c].sub(factor.mul(m[pivotRow][c]));
      }
    }

    pivotRow++;
  }

  return { rref: m, pivotCols, swapCount, pivotProduct };
}

/**
 * Solve Linear System A * x = b (Menu 9 -> 1, supports 2-4+ unknowns)
 * via exact Gauss–Jordan with Partial Pivoting on Fraction(BigInt).
 * Clearly distinguishes: 'unique' | 'no_solution' | 'infinite'.
 */
export function solveLinearSystem(
  AIn: MatrixInput,
  bIn: MatrixInputCell[]
): LinearSystemSolution {
  const A = toFractionMatrix(AIn);
  const rows = A.length;
  const numVars = A[0].length;
  if (bIn.length !== rows) {
    throw new DimensionError('Dimension ERROR: RHS vector length must match number of equations');
  }

  const augmented: FractionMatrix = A.map((row, idx) => [...row, Fraction.fromInput(bIn[idx])]);
  const { rref, pivotCols } = gaussJordanRREF(augmented, numVars);

  const rankA = pivotCols.length;
  let inconsistent = false;
  let rankAug = rankA;

  for (let r = rankA; r < rows; r++) {
    // All coefficient columns 0..numVars-1 are 0 on rows >= rankA
    if (!rref[r][numVars].isZero()) {
      inconsistent = true;
      rankAug = rankA + 1;
      break;
    }
  }

  if (inconsistent) {
    return {
      status: 'no_solution',
      rref,
      rankA,
      rankAugmented: rankAug,
      freeVariableIndices: [],
    };
  }

  if (rankA < numVars) {
    const pivotSet = new Set(pivotCols);
    const freeVariableIndices: number[] = [];
    for (let c = 0; c < numVars; c++) {
      if (!pivotSet.has(c)) freeVariableIndices.push(c);
    }
    return {
      status: 'infinite',
      rref,
      rankA,
      rankAugmented: rankAug,
      freeVariableIndices,
    };
  }

  // Unique solution: rankA === numVars and RREF left block is Identity
  const exact = Array.from({ length: numVars }, (_, idx) => rref[idx][numVars]);
  const decimal = exact.map((f) => f.toDecimal());
  return {
    status: 'unique',
    exact,
    decimal,
    rref,
    rankA,
    rankAugmented: rankAug,
    freeVariableIndices: [],
  };
}

/* ============================================================================
   Menu 4: Exact Fraction Matrix Operations
   ============================================================================ */

export function matrixAdd(AIn: MatrixInput, BIn: MatrixInput): FractionMatrix {
  const A = toFractionMatrix(AIn);
  const B = toFractionMatrix(BIn);
  if (A.length !== B.length || A[0].length !== B[0].length) {
    throw new DimensionError('Dimension ERROR: Matrix addition size mismatch');
  }
  return A.map((row, r) => row.map((val, c) => val.add(B[r][c])));
}

export function matrixSub(AIn: MatrixInput, BIn: MatrixInput): FractionMatrix {
  const A = toFractionMatrix(AIn);
  const B = toFractionMatrix(BIn);
  if (A.length !== B.length || A[0].length !== B[0].length) {
    throw new DimensionError('Dimension ERROR: Matrix subtraction size mismatch');
  }
  return A.map((row, r) => row.map((val, c) => val.sub(B[r][c])));
}

export function matrixScale(AIn: MatrixInput, scalar: MatrixInputCell): FractionMatrix {
  const A = toFractionMatrix(AIn);
  const k = Fraction.fromInput(scalar);
  return A.map((row) => row.map((val) => val.mul(k)));
}

export function matrixMultiply(AIn: MatrixInput, BIn: MatrixInput): FractionMatrix {
  const A = toFractionMatrix(AIn);
  const B = toFractionMatrix(BIn);
  const rowsA = A.length;
  const colsA = A[0].length;
  const rowsB = B.length;
  const colsB = B[0].length;
  if (colsA !== rowsB) {
    throw new DimensionError('Dimension ERROR: Matrix multiplication inner dimensions mismatch');
  }
  const out: FractionMatrix = Array.from({ length: rowsA }, () =>
    Array.from({ length: colsB }, () => Fraction.ZERO)
  );
  for (let r = 0; r < rowsA; r++) {
    for (let c = 0; c < colsB; c++) {
      let sum = Fraction.ZERO;
      for (let k = 0; k < colsA; k++) {
        sum = sum.add(A[r][k].mul(B[k][c]));
      }
      out[r][c] = sum;
    }
  }
  return out;
}

export function matrixTranspose(AIn: MatrixInput): FractionMatrix {
  const A = toFractionMatrix(AIn);
  const rows = A.length;
  const cols = A[0].length;
  return Array.from({ length: cols }, (_, c) =>
    Array.from({ length: rows }, (_, r) => A[r][c])
  );
}

export function matrixIdentity(n: number): FractionMatrix {
  if (n < 1 || !Number.isInteger(n)) {
    throw new DimensionError('Dimension ERROR: Identity size must be positive integer');
  }
  return Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) => (r === c ? Fraction.ONE : Fraction.ZERO))
  );
}

export function matrixTrace(AIn: MatrixInput): Fraction {
  const A = toFractionMatrix(AIn);
  if (A.length !== A[0].length) {
    throw new DimensionError('Dimension ERROR: Trace requires a square matrix');
  }
  let sum = Fraction.ZERO;
  for (let i = 0; i < A.length; i++) {
    sum = sum.add(A[i][i]);
  }
  return sum;
}

export function matrixDeterminant(AIn: MatrixInput): Fraction {
  const A = toFractionMatrix(AIn);
  const n = A.length;
  if (n !== A[0].length) {
    throw new DimensionError('Dimension ERROR: Determinant requires a square matrix');
  }
  const { pivotCols, swapCount, pivotProduct } = gaussJordanRREF(A, n);
  if (pivotCols.length < n) return Fraction.ZERO;
  return swapCount % 2 === 0 ? pivotProduct : pivotProduct.neg();
}

export function matrixRank(AIn: MatrixInput): number {
  const A = toFractionMatrix(AIn);
  return gaussJordanRREF(A).pivotCols.length;
}

export function matrixInverse(AIn: MatrixInput): FractionMatrix {
  const A = toFractionMatrix(AIn);
  const n = A.length;
  if (n !== A[0].length) {
    throw new DimensionError('Dimension ERROR: Inverse requires a square matrix');
  }
  const I = matrixIdentity(n);
  const augmented = A.map((row, idx) => [...row, ...I[idx]]);
  const { rref, pivotCols } = gaussJordanRREF(augmented, n);
  if (pivotCols.length < n) {
    throw new MathError('Math ERROR: Matrix is singular (det = 0)');
  }
  return rref.map((row) => row.slice(n));
}

export function matrixPower(AIn: MatrixInput, exponent: number): FractionMatrix {
  const A = toFractionMatrix(AIn);
  const n = A.length;
  if (n !== A[0].length) {
    throw new DimensionError('Dimension ERROR: Matrix power requires a square matrix');
  }
  if (!Number.isInteger(exponent)) {
    throw new MathError('Math ERROR: Matrix power exponent must be an integer');
  }
  if (exponent === 0) return matrixIdentity(n);
  let base = exponent < 0 ? matrixInverse(A) : A;
  let e = Math.abs(exponent);
  let res = matrixIdentity(n);
  while (e > 0) {
    if (e & 1) res = matrixMultiply(res, base);
    e >>= 1;
    if (e > 0) base = matrixMultiply(base, base);
  }
  return res;
}
