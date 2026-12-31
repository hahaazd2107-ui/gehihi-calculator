import { ComputeEngine } from '@cortex-js/compute-engine';
import type Decimal from 'decimal.js';
import { CalcDecimal, snapZero } from './decimalConfig';

let ceInstance: ComputeEngine | null = null;

function getComputeEngine(): ComputeEngine {
  if (!ceInstance) {
    ceInstance = new ComputeEngine();
    // Configure higher internal precision inside ComputeEngine where supported
    ceInstance.precision = 34;
  }
  return ceInstance;
}

/**
 * Convert Casio expression string into LaTeX suitable for @cortex-js/compute-engine.
 * Used as a helper for symbolic differentiation and optional symbolic simplification.
 */
export function casioToLatex(expr: string): string {
  let s = expr.trim();
  s = s
    .replace(/×/g, '\\cdot ')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, '\\pi ')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁻¹/g, '^{-1}')
    .replace(/sin\(/gi, '\\sin(')
    .replace(/cos\(/gi, '\\cos(')
    .replace(/tan\(/gi, '\\tan(')
    .replace(/ln\(/gi, '\\ln(')
    .replace(/log\(/gi, '\\log_{10}(')
    .replace(/Abs\(/gi, '\\left|'); // fallback simple

  // Replace √(...) with \sqrt{...}
  s = s.replace(/√\(([^()]+)\)/g, '\\sqrt{$1}');
  s = s.replace(/√(\d+(?:\.\d+)?|[a-zA-Z])/g, '\\sqrt{$1}');
  // Replace simple power with parens e.g. x^(2+1) -> x^{2+1}
  s = s.replace(/\^\(([^()]+)\)/g, '^{$1}');
  return s;
}

export interface SymbolicDerivativeResult {
  latex: string;
  numericValue: Decimal | null;
}

/**
 * Attempt symbolic differentiation via @cortex-js/compute-engine and evaluate at x0.
 * Returns null if the expression contains constructs ComputeEngine cannot cleanly differentiate
 * or if angle units / non-elementary pieces make numeric Richardson extrapolation safer.
 */
export function trySymbolicDerivativeAt(
  exprLatex: string,
  variable: string,
  x0: Decimal
): SymbolicDerivativeResult | null {
  try {
    const ce = getComputeEngine();
    const parsed = ce.parse(exprLatex, { form: 'canonical' });
    if (!parsed || !parsed.isValid) return null;

    const deriv = ce.box(['D', parsed.json, variable]).evaluate();
    if (!deriv || !deriv.isValid) return null;

    const latex = deriv.latex;
    // Reject unevaluated derivative forms (e.g. still contains \frac{d}{dx} or Derivative)
    if (
      latex.includes('\\frac{\\mathrm{d}}') ||
      latex.includes('Derivative') ||
      latex.includes('\\operatorname{D}') ||
      latex.includes('Error') ||
      latex.includes('Nothing') ||
      latex.includes('NaN')
    ) {
      return null;
    }

    // Substitute x0 and numerically evaluate with ComputeEngine
    const subExpr = deriv.subs({ [variable]: ce.number(x0.toString()) });
    const numExpr = subExpr.N();

    // First try clean high-precision string output from ComputeEngine (preserves >15 digits)
    const asStr = numExpr.toString().trim();
    if (/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(asStr)) {
      return {
        latex,
        numericValue: snapZero(new CalcDecimal(asStr)),
      };
    }

    // Fallback to toNumericValue() tuple [NumericValue, Expression]
    const [nv] = numExpr.toNumericValue();
    if (nv && Math.abs(nv.im) < 1e-12 && Number.isFinite(nv.re)) {
      return {
        latex,
        numericValue: snapZero(new CalcDecimal(nv.re.toString())),
      };
    }

    return { latex, numericValue: null };
  } catch {
    return null;
  }
}

/**
 * Use @cortex-js/compute-engine to simplify a symbolic LaTeX expression.
 */
export function simplifyLatexWithCAS(exprLatex: string): string | null {
  try {
    const ce = getComputeEngine();
    const parsed = ce.parse(exprLatex, { form: 'canonical' });
    if (!parsed || !parsed.isValid) return null;
    const simplified = parsed.simplify();
    if (!simplified || !simplified.isValid) return null;
    const out = simplified.latex;
    if (!out || out.includes('Error') || out.includes('NaN')) return null;
    return out;
  } catch {
    return null;
  }
}
