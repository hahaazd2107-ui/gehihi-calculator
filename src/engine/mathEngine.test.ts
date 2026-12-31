import { describe, expect, it } from 'vitest';
import {
  CalcDecimal,
  ComplexDecimal,
  Fraction,
  MathEngine,
  MathError,
  factorizeBigInt,
  nCrBigInt,
  simplifyLatexWithCAS,
} from './index';

describe('Gehihi Calculator — Math Engine (Step 2)', () => {
  /* ========================================================================
     1. Exact Arithmetic & Zero IEEE-754 Float Drift
     ======================================================================== */
  describe('1. Exact Arithmetic & High-Precision Decimal (Layer 1 + Layer 2)', () => {
    it('TC01: 0.1 + 0.2 === 0.3 with zero floating-point error', () => {
      const engine = new MathEngine();
      const res = engine.evaluate('0.1 + 0.2');
      expect(res.decimalText).toBe('0.3');
      expect(res.decimal?.toString()).toBe('0.3');
      expect(res.exact?.text).toBe('3/10');
      expect(res.sdAlternateText).toBe('0.3');
    });

    it('TC02: (1/3) * 3 === 1 exactly', () => {
      const engine = new MathEngine();
      const res = engine.evaluate('(1/3) * 3');
      expect(res.displayText).toBe('1');
      expect(res.decimalText).toBe('1');
      expect(res.decimal?.eq(1)).toBe(true);
    });

    it('TC03: Mixed fraction & S<=>D representation for improper fractions (7/3)', () => {
      const engine = new MathEngine();
      const res = engine.evaluate('7 ÷ 3');
      expect(res.displayText).toBe('7/3');
      expect(res.exact?.mixedText).toBe('2 1/3');
      expect(res.sdAlternateText).toBe('2.333333333');
    });

    it('TC04: Surd simplification and denominator rationalization (√8 + √2, 1/(1+√2))', () => {
      const engine = new MathEngine();
      const r1 = engine.evaluate('√8 + √2');
      expect(r1.displayText).toBe('3√2');
      expect(r1.displayLatex).toBe('3\\sqrt{2}');

      const r2 = engine.evaluate('1 / (1 + √2)');
      expect(r2.displayText).toBe('-1 + √2');
      expect(r2.decimal?.sub(new CalcDecimal(2).sqrt().sub(1)).abs().lt('1e-25')).toBe(true);
    });

    it('TC05: CAS symbolic simplification wrapper (@cortex-js/compute-engine)', () => {
      const simplified = simplifyLatexWithCAS('\\sqrt{8} + \\sqrt{2}');
      expect(simplified).toBe('3\\sqrt{2}');
    });

    it('TC06: Snap-to-zero threshold (1e-22) eliminates tiny numerical dust', () => {
      const engine = new MathEngine();
      const res = engine.evaluate('1e-25');
      expect(res.decimalText).toBe('0');
      expect(res.decimal?.isZero()).toBe(true);
    });
  });

  /* ========================================================================
     2. Exact Special-Angle Trigonometry
     ======================================================================== */
  describe('2. Special-Angle Exact Trigonometry (DEG & RAD)', () => {
    it('TC07: sin(180°) === 0 and cos(90°) === 0 exactly', () => {
      const engine = new MathEngine({ angleUnit: 'D' });
      const s180 = engine.evaluate('sin(180°)');
      expect(s180.displayText).toBe('0');
      expect(s180.decimal?.isZero()).toBe(true);

      const c90 = engine.evaluate('cos(90°)');
      expect(c90.displayText).toBe('0');
      expect(c90.decimal?.isZero()).toBe(true);
    });

    it('TC08: tan(90°) and tan(π/2) throw Math ERROR', () => {
      const degEngine = new MathEngine({ angleUnit: 'D' });
      expect(() => degEngine.evaluate('tan(90°)')).toThrow(MathError);
      expect(() => degEngine.evaluate('tan(270)')).toThrow(MathError);

      const radEngine = new MathEngine({ angleUnit: 'R' });
      expect(() => radEngine.evaluate('tan(π/2)')).toThrow(MathError);
      expect(() => radEngine.evaluate('tan(90°)')).toThrow(MathError);
    });

    it('TC09: sin(30°) === 1/2, sin(45°) === √2/2, sin(60°) === √3/2', () => {
      const engine = new MathEngine({ angleUnit: 'D' });
      const s30 = engine.evaluate('sin(30°)');
      expect(s30.displayText).toBe('1/2');
      expect(s30.decimalText).toBe('0.5');

      const s45 = engine.evaluate('sin(45°)');
      expect(s45.displayText).toBe('√2/2');

      const s60 = engine.evaluate('sin(60°)');
      expect(s60.displayText).toBe('√3/2');
    });

    it('TC10: cos(π/3) === 1/2 and sin(π/6) === 1/2 in RAD mode', () => {
      const engine = new MathEngine({ angleUnit: 'R' });
      const c = engine.evaluate('cos(π/3)');
      expect(c.displayText).toBe('1/2');
      expect(c.decimalText).toBe('0.5');

      const s = engine.evaluate('sin(π/6)');
      expect(s.displayText).toBe('1/2');
    });

    it('TC11: Inverse trig exact special values (sin⁻¹(1/2) = 30° / π/6)', () => {
      const degEngine = new MathEngine({ angleUnit: 'D' });
      expect(degEngine.evaluate('sin⁻¹(1/2)').displayText).toBe('30');

      const radEngine = new MathEngine({ angleUnit: 'R' });
      expect(radEngine.evaluate('sin⁻¹(1/2)').displayText).toBe('π/6');
    });
  });

  /* ========================================================================
     3. Casio AST Parser Precedence & Implicit Multiplication
     ======================================================================== */
  describe('3. Casio AST Parser Precedence & Implicit Multiplication', () => {
    it('TC12: Unary minus is weaker than power: -2^2 === -4 and (-2)^2 === 4', () => {
      const engine = new MathEngine();
      expect(engine.evaluate('-2^2').displayText).toBe('-4');
      expect(engine.evaluate('(-2)^2').displayText).toBe('4');
      expect(engine.evaluate('-2^-3').displayText).toBe('-1/8');
    });

    it('TC13: Power is right-associative: 2^3^2 === 512', () => {
      const engine = new MathEngine();
      expect(engine.evaluate('2^3^2').displayText).toBe('512');
    });

    it('TC14: Implicit multiplication: 2(3+1)=8, 2x, 2π, 2√3', () => {
      const engine = new MathEngine();
      engine.sto('x', 5);
      expect(engine.evaluate('2(3+1)').displayText).toBe('8');
      expect(engine.evaluate('2x').displayText).toBe('10');
      expect(engine.evaluate('2π').displayText).toBe('2π');
      expect(engine.evaluate('2√3').displayText).toBe('2√3');
      expect(engine.evaluate('(1+2)(3+4)').displayText).toBe('21');
    });
  });

  /* ========================================================================
     4. Discrete Mathematics on BigInt (No Overflow)
     ======================================================================== */
  describe('4. Discrete Math (BigInt): nCr, nPr, FACT, GCD, LCM, ÷R', () => {
    it('TC15: 100 nCr 2 === 4950 and large 100 nCr 50 without overflow', () => {
      const engine = new MathEngine();
      expect(engine.evaluate('100 nCr 2').displayText).toBe('4950');
      expect(engine.evaluate('100C2').displayText).toBe('4950');
      expect(engine.evaluate('10 nPr 3').displayText).toBe('720');
      // Exact 100 choose 50 = 100891344545564193334812497256 (exceeds 64-bit IEEE float!)
      expect(nCrBigInt(100n, 50n)).toBe(100891344545564193334812497256n);
    });

    it('TC16: FACT(120) === 2^3 × 3 × 5 and Pollard Rho handles large semiprime', () => {
      const engine = new MathEngine();
      const res = engine.evaluate('FACT(120)');
      expect(res.displayText).toBe('2^3 × 3 × 5');
      expect(res.factorization?.factors).toEqual([
        { prime: 2n, exponent: 3 },
        { prime: 3n, exponent: 1 },
        { prime: 5n, exponent: 1 },
      ]);

      // 1000003 * 1000033 = 1000036000099 (beyond trial division limit 1000 -> exercises Pollard's Rho!)
      const big = factorizeBigInt(1000003n * 1000033n);
      expect(big.text).toBe('1000003 × 1000033');
    });

    it('TC17: GCD(48, 18) === 6, LCM(12, 18) === 36, and 17 ÷R 5 -> Q=3, R=2', () => {
      const engine = new MathEngine();
      expect(engine.evaluate('GCD(48, 18)').displayText).toBe('6');
      expect(engine.evaluate('LCM(12, 18)').displayText).toBe('36');

      const dr = engine.evaluate('17 ÷R 5');
      expect(dr.divRem?.quotient).toBe(3n);
      expect(dr.divRem?.remainder).toBe(2n);
      expect(dr.displayText).toBe('Q=3, R=2');
    });
  });

  /* ========================================================================
     5. Polynomial Equations (Menu 9 -> 2) & Inequalities (Menu A)
     ======================================================================== */
  describe('5. Polynomial Solvers (Degree 2, 3, 4) & Inequalities', () => {
    it('TC18: Cubic x^3 - 6x^2 + 11x - 6 = 0 gives EXACT real roots 1, 2, 3 (no i, no 2.999999999)', () => {
      const engine = new MathEngine();
      const sol = engine.polynomial.cubic(1, -6, 11, -6);
      expect(sol.roots.every((r) => r.im.isZero())).toBe(true);
      expect(sol.realRoots.map((r) => r.toString())).toEqual(['1', '2', '3']);
      expect(sol.extrema.length).toBe(2);
    });

    it('TC19: Cubic Cardano branch x^3 - 1 = 0 yields 1 real root and 2 complex conjugate roots', () => {
      const engine = new MathEngine();
      const sol = engine.polynomial.cubic(1, 0, 0, -1);
      expect(sol.realRoots.length).toBe(1);
      expect(sol.realRoots[0].toString()).toBe('1');
      const complexRoots = sol.roots.filter((r) => !r.isReal());
      expect(complexRoots.length).toBe(2);
      expect(complexRoots[0].re.sub(new CalcDecimal('-0.5')).abs().lt('1e-20')).toBe(true);
      expect(
        complexRoots[0].im.abs().sub(new CalcDecimal(3).sqrt().div(2)).abs().lt('1e-20')
      ).toBe(true);
    });

    it('TC20: Quartic with multiple root (x - 2)^2 (x + 1)(x - 5) = 0 gives exact -1, 2, 2, 5', () => {
      // Expand: (x^2 - 4x + 4)(x^2 - 4x - 5) = x^4 - 8x^3 + 15x^2 + 4x - 20
      const engine = new MathEngine();
      const sol = engine.polynomial.quartic(1, -8, 15, 4, -20);
      expect(sol.roots.every((r) => r.im.isZero())).toBe(true);
      expect(sol.realRoots.map((r) => r.toString())).toEqual(['-1', '2', '2', '5']);
    });

    it('TC21: Quadratic numerical stability (x^2 - 1e8*x + 1 = 0) & vertex', () => {
      const engine = new MathEngine();
      const sol = engine.polynomial.quadratic(1, '-1e8', 1);
      // Smaller root must be ~1e-8 accurately (naive float formula loses precision here!)
      const smallRoot = sol.realRoots[0];
      const expected = new CalcDecimal('1e-8');
      expect(smallRoot.sub(expected).abs().lt('1e-20')).toBe(true);
      expect(sol.extrema[0].kind).toBe('min');
      expect(sol.extrema[0].x.toString()).toBe('50000000');
    });

    it('TC22: Quartic biquadratic x^4 - 5x^2 + 4 = 0 gives -2, -1, 1, 2', () => {
      const engine = new MathEngine();
      const sol = engine.polynomial.quartic(1, 0, -5, 0, 4);
      expect(sol.realRoots.map((r) => r.toString())).toEqual(['-2', '-1', '1', '2']);
    });

    it('TC23: Menu A Polynomial Inequalities (strict, inclusive, isolated double-root point)', () => {
      const engine = new MathEngine();
      // x^2 - 5x + 6 > 0  =>  (-∞, 2) ∪ (3, +∞)
      const ineq1 = engine.solveInequality([1, -5, 6], '>');
      expect(ineq1.kind).toBe('intervals');
      expect(ineq1.text).toBe('(-∞, 2) ∪ (3, +∞)');

      // (x - 2)^2 <= 0  =>  x = 2
      const ineq2 = engine.solveInequality([1, -4, 4], '<=');
      expect(ineq2.text).toBe('x = 2');

      // x^2 + 1 < 0  =>  No Solution
      const ineq3 = engine.solveInequality([1, 0, 1], '<');
      expect(ineq3.kind).toBe('no_solution');
    });
  });

  /* ========================================================================
     6. Linear Systems (Menu 9 -> 1) & Matrices (Menu 4) on Fraction(BigInt)
     ======================================================================== */
  describe('6. Linear Systems (2-4 unknowns) & Matrices (Exact Fraction Gauss-Jordan)', () => {
    it('TC24: 3x3 linear system with exact fractional unique solution (1/3, -2/5, 7/6)', () => {
      const engine = new MathEngine();
      // 3x + 5y + 6z = 6
      // 6x - 5y      = 4
      // 3x + 10y - 6z = -10
      // Exact unique solution: x = 1/3, y = -2/5, z = 7/6
      const A = [
        [3, 5, 6],
        [6, -5, 0],
        [3, 10, -6],
      ];
      const b = [6, 4, -10];
      const sol = engine.solveLinearSystem(A, b);
      expect(sol.status).toBe('unique');
      expect(sol.exact?.map((f) => f.toString())).toEqual(['1/3', '-2/5', '7/6']);
      // Verify A * x === b EXACTLY in Fraction arithmetic!
      for (let r = 0; r < 3; r++) {
        let lhs = Fraction.ZERO;
        for (let c = 0; c < 3; c++) {
          lhs = lhs.add(Fraction.fromInput(A[r][c]).mul(sol.exact![c]));
        }
        expect(lhs.equals(Fraction.fromInput(b[r]))).toBe(true);
      }
    });

    it('TC25: 3x3 linear system detects NO SOLUTION and INFINITE SOLUTIONS', () => {
      const engine = new MathEngine();
      // Inconsistent: row1 + row2 = [2, 2, 2] = 3, but row3 says [2, 2, 2] = 5
      const noSol = engine.solveLinearSystem(
        [
          [1, 1, 1],
          [1, 1, 1],
          [2, 1, 0],
        ],
        [1, 2, 3]
      );
      expect(noSol.status).toBe('no_solution');

      // Infinite solutions: row3 = row1 + row2
      const infSol = engine.solveLinearSystem(
        [
          [1, 2, 3],
          [2, 1, 1],
          [3, 3, 4],
        ],
        [6, 4, 10]
      );
      expect(infSol.status).toBe('infinite');
      expect(infSol.rankA).toBe(2);
      expect(infSol.freeVariableIndices).toEqual([2]);
    });

    it('TC26: Matrix determinant, inverse (A * A^-1 === I exact), transpose, and 4x4 system', () => {
      const engine = new MathEngine();
      const A = [
        [4, 7, 2],
        [3, 6, 1],
        [2, 5, 3],
      ];
      const det = engine.matrix.determinant(A);
      expect(det.equals(Fraction.fromBigInt(9n))).toBe(true);

      const inv = engine.matrix.inverse(A);
      const prod = engine.matrix.multiply(A, inv);
      const I = engine.matrix.identity(3);
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          expect(prod[r][c].equals(I[r][c])).toBe(true);
        }
      }

      // 4-unknown system
      const sol4 = engine.solveLinearSystem(
        [
          [1, 1, 1, 1],
          [1, -1, 1, -1],
          [2, 1, -1, 1],
          [1, 2, 3, -1],
        ],
        [10, -2, 5, 10]
      );
      expect(sol4.status).toBe('unique');
      expect(sol4.exact?.map((f) => f.toString())).toEqual(['1', '2', '3', '4']);
    });
  });

  /* ========================================================================
     7. Adaptive Gauss-Kronrod G7-K15 Integration, Derivative & SOLVE
     ======================================================================== */
  describe('7. Calculus (G7-K15 Integral, CAS/Richardson Derivative) & SOLVE', () => {
    it('TC27: Definite integral ∫_0^π sin(x) dx === 2 (error < 1e-10)', () => {
      const engine = new MathEngine({ angleUnit: 'R' });
      const res = engine.integrate('sin(x)', 0, new CalcDecimal('3.14159265358979323846264338328'));
      expect(res.value.sub(2).abs().lt('1e-10')).toBe(true);

      // Also via Casio expression syntax
      const exprRes = engine.evaluate('∫(sin(x), 0, π)');
      expect(exprRes.decimal!.sub(2).abs().lt('1e-10')).toBe(true);
    });

    it('TC28: Definite integral ∫_0^1 x^2 dx === 1/3 (error < 1e-10)', () => {
      const engine = new MathEngine();
      const res = engine.integrate('x^2', 0, 1);
      const exactThird = new CalcDecimal(1).div(3);
      expect(res.value.sub(exactThird).abs().lt('1e-10')).toBe(true);
    });

    it('TC29: Derivative d/dx(x^3)|_{x=2} === 12 (symbolic & expression syntax)', () => {
      const engine = new MathEngine({ angleUnit: 'R' });
      const deriv = engine.derivative('x^3', 2);
      expect(deriv.method).toBe('symbolic');
      expect(deriv.value.sub(12).abs().lt('1e-12')).toBe(true);

      const viaExpr = engine.evaluate('d/dx(x^3, 2)');
      expect(viaExpr.decimalText).toBe('12');
    });

    it('TC30: SOLVE 2^x = 10 gives log_2(10) with |L - R| < 1e-10', () => {
      const engine = new MathEngine();
      const sol = engine.solve('2^x = 10', { initialGuess: 3 });
      const expected = new CalcDecimal(10).ln().div(new CalcDecimal(2).ln());
      expect(sol.converged).toBe(true);
      expect(sol.root.sub(expected).abs().lt('1e-10')).toBe(true);
      expect(sol.leftMinusRight.abs().lt('1e-10')).toBe(true);
      // Verify SOLVE also saved x into variable memory
      expect(engine.rcl('x').decimal.sub(expected).abs().lt('1e-10')).toBe(true);
    });

    it('TC31: SOLVE transcendental equation cos(x) = x in RAD mode (Dottie number)', () => {
      const engine = new MathEngine({ angleUnit: 'R' });
      const sol = engine.solve('cos(x) = x', { initialGuess: 0.5 });
      expect(sol.converged).toBe(true);
      expect(sol.root.sub(new CalcDecimal('0.73908513321516064165531208767')).abs().lt('1e-12')).toBe(true);
      expect(sol.leftMinusRight.abs().lt('1e-12')).toBe(true);
    });
  });

  /* ========================================================================
     8. Remaining MENU Modes (Complex, Base-N, Vector, Stats, Dist, Table, Verify, Ratio, Memory)
     ======================================================================== */
  describe('8. Remaining MENU Modes & Variable Memory', () => {
    it('TC32: Menu 2 Complex numbers (a+bi, r∠θ, Conjg, Abs, Arg, √(-4))', () => {
      const engine = new MathEngine({ angleUnit: 'D', complexMode: true });
      const sq = engine.evaluate('(1 + i)^2');
      expect(sq.displayText).toBe('2i');

      const polar = engine.evaluate('2∠60');
      expect(polar.complex?.re.sub(1).abs().lt('1e-20')).toBe(true);
      expect(polar.complex?.im.sub(new CalcDecimal(3).sqrt()).abs().lt('1e-20')).toBe(true);

      expect(engine.evaluate('Abs(3 + 4i)').decimalText).toBe('5');
      expect(engine.evaluate('Arg(1 + i)').decimalText).toBe('45');
      expect(engine.evaluate('Conjg(3 - 2i)').displayText).toBe('3 + 2i');
      expect(engine.evaluate('√(-4)').displayText).toBe('2i');

      const c = new ComplexDecimal(3, 4);
      expect(c.toPolar('D').r.toString()).toBe('5');
    });

    it('TC33: Menu 3 Base-N (DEC/HEX/BIN/OCT conversions & bitwise logic)', () => {
      const engine = new MathEngine();
      expect(engine.baseN.convert('255', 'DEC', 'HEX')).toBe('FF');
      expect(engine.baseN.convert('255', 'DEC', 'BIN')).toBe('11111111');
      expect(engine.baseN.convert('255', 'DEC', 'OCT')).toBe('377');
      expect(engine.baseN.convert('FF', 'HEX', 'DEC')).toBe('255');

      const a = engine.baseN.parse('1010', 'BIN');
      const b = engine.baseN.parse('1100', 'BIN');
      expect(engine.baseN.format(engine.baseN.binary(a, b, 'AND'), 'BIN')).toBe('1000');
      expect(engine.baseN.format(engine.baseN.binary(a, b, 'OR'), 'BIN')).toBe('1110');
      expect(engine.baseN.format(engine.baseN.binary(a, b, 'XOR'), 'BIN')).toBe('110');
      expect(engine.baseN.format(engine.baseN.unary(0n, 'NOT'), 'DEC')).toBe('-1');
    });

    it('TC34: Menu 5 Vectors 2D & 3D (dot, cross, norm, unit, angle)', () => {
      const engine = new MathEngine({ angleUnit: 'D' });
      expect(engine.vector.dot([1, 2, 3], [4, -5, 6]).toString()).toBe('12');
      expect(engine.vector.cross([1, 0, 0], [0, 1, 0]).map((d) => d.toString())).toEqual([
        '0',
        '0',
        '1',
      ]);
      expect(engine.vector.norm([3, 4]).toString()).toBe('5');
      expect(engine.vector.angle([1, 0], [0, 1]).toString()).toBe('90');
    });

    it('TC35: Menu 6 Statistics (1-Var & 2-Var Linear Regression)', () => {
      const engine = new MathEngine();
      const s1 = engine.statistics.oneVar([2, 4, 4, 4, 5, 5, 7, 9]);
      expect(s1.mean.toString()).toBe('5');
      expect(s1.popStdDev.toString()).toBe('2');
      expect(s1.median.toString()).toBe('4.5');

      // Exact line y = 2 + 3x
      const s2 = engine.statistics.twoVar([1, 2, 3, 4], [5, 8, 11, 14]);
      expect(s2.regression?.a.toString()).toBe('2');
      expect(s2.regression?.b.toString()).toBe('3');
      expect(s2.regression?.r.toString()).toBe('1');
      expect(s2.regression?.predictY(10).toString()).toBe('32');
    });

    it('TC36: Menu 7 Distributions (Normal CD, InvNorm, Binomial PD/CD, Poisson PD)', () => {
      const engine = new MathEngine();
      // Standard Normal P(-1 <= Z <= 1) ≈ 0.682689492137...
      const p1 = engine.distribution.normalCD(-1, 1, 1, 0);
      expect(p1.sub(new CalcDecimal('0.6826894921370859')).abs().lt('1e-12')).toBe(true);

      // Inverse Normal Φ⁻¹(0.975) ≈ 1.959963984540054
      const z975 = engine.distribution.inverseNormal('0.975', 1, 0);
      expect(z975.sub(new CalcDecimal('1.959963984540054')).abs().lt('1e-12')).toBe(true);

      // Binomial: P(X=2 | n=4, p=0.5) = 6/16 = 0.375
      expect(engine.distribution.binomialPD(2, 4, '0.5').toString()).toBe('0.375');
      expect(engine.distribution.binomialCD(2, 4, '0.5').toString()).toBe('0.6875');

      // Poisson: P(X=0 | λ=2) = e^-2
      const pois0 = engine.distribution.poissonPD(0, 2);
      expect(pois0.sub(new CalcDecimal(-2).exp()).abs().lt('1e-24')).toBe(true);
    });

    it('TC37: Menu 8 Table Mode evaluates f(x) & g(x) with zero 0.1 step drift', () => {
      const engine = new MathEngine();
      const rows = engine.table({
        fxExpr: 'x^2',
        gxExpr: '2x + 1',
        start: 0,
        end: '0.3',
        step: '0.1',
      });
      expect(rows.map((r) => r.x.toString())).toEqual(['0', '0.1', '0.2', '0.3']);
      expect(rows[3].fx?.toString()).toBe('0.09');
      expect(rows[3].gx?.toString()).toBe('1.6');
    });

    it('TC38: Menu B Verify (Đúng/Sai) & Menu C Ratio (Tỉ lệ thức)', () => {
      const engine = new MathEngine({ angleUnit: 'D' });
      const vTrue = engine.verify('sin(30°) = 0.5');
      expect(vTrue.passed).toBe(true);
      expect(vTrue.labelVi).toBe('Đúng');

      const vFalse = engine.verify('0.1 + 0.2 > 0.3');
      expect(vFalse.passed).toBe(false);
      expect(vFalse.labelVi).toBe('Sai');

      // 3 : 4 = X : 10  => X = 15/2
      const ratio1 = engine.solveRatio('A:B=X:D', 3, 4, 10);
      expect(ratio1.text).toBe('15/2');
      expect(ratio1.decimal.toString()).toBe('7.5');

      // 2 : 5 = 6 : X  => X = 15
      const ratio2 = engine.solveRatio('A:B=C:X', 2, 5, 6);
      expect(ratio2.text).toBe('15');
    });

    it('TC39: Variable Memory (A-F, x, y, z, M+, M-, Ans, PreAns) & Summation ∑', () => {
      const engine = new MathEngine();
      engine.sto('A', '2.5');
      engine.sto('B', 4);
      expect(engine.evaluate('A * B').displayText).toBe('10'); // Ans = 10
      expect(engine.evaluate('Ans + 5').displayText).toBe('15'); // Ans = 15, PreAns = 10
      expect(engine.evaluate('Ans - PreAns').displayText).toBe('5');

      engine.mPlus(20);
      engine.mMinus('7');
      expect(engine.evaluate('M').displayText).toBe('13');

      // Summation ∑_{x=1}^{10} x = 55 and Product ∏_{x=1}^{5} x = 120
      expect(engine.evaluate('∑(x, 1, 10)').displayText).toBe('55');
      expect(engine.evaluate('∏(x, 1, 5)').displayText).toBe('120');
    });

    it('TC40: Derivative Richardson fallback in DEG mode (d/dx sin(x) at x=60° === π/360)', () => {
      const engine = new MathEngine({ angleUnit: 'D' });
      const deriv = engine.derivative('sin(x)', 60);
      expect(deriv.method).toBe('richardson');
      const expected = new CalcDecimal('3.14159265358979323846264338328').div(360);
      expect(deriv.value.sub(expected).abs().lt('1e-12')).toBe(true);
    });

    it('TC41: Quartic triple-root stress test (x - 3)^3 (x + 2) = 0 gives -2, 3, 3, 3', () => {
      // (x^3 - 9x^2 + 27x - 27)(x + 2) = x^4 - 7x^3 + 9x^2 + 27x - 54
      const engine = new MathEngine();
      const sol = engine.polynomial.quartic(1, -7, 9, 27, -54);
      expect(sol.roots.every((r) => r.im.isZero())).toBe(true);
      expect(sol.realRoots.map((r) => r.toString())).toEqual(['-2', '3', '3', '3']);
    });

    it('TC42: Domain & syntax error boundaries throw MathError / SyntaxErrorCalc cleanly', () => {
      const engine = new MathEngine({ complexMode: false });
      expect(() => engine.evaluate('1 / 0')).toThrow(MathError);
      expect(() => engine.evaluate('√(-9)')).toThrow(MathError);
      expect(() => engine.evaluate('5 nCr 8')).toThrow(MathError);
      expect(() => engine.evaluate('ln(0)')).toThrow(MathError);
      expect(() => engine.evaluate('2 + * 3')).toThrow();
    });
  });
});
