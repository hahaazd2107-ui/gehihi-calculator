import { absBigInt, gcdBigInt, isqrtBigInt, lcmBigInt } from './fraction';
import type { DivRemResult, FactorizationResult, PrimeFactor } from './types';
import { MathError } from './types';

export { gcdBigInt, lcmBigInt };

/** Exact BigInt factorial with guard against astronomical memory blowup */
export function factorialBigInt(n: bigint): bigint {
  if (n < 0n) {
    throw new MathError('Math ERROR: Factorial of negative integer');
  }
  if (n > 2000n) {
    throw new MathError('Math ERROR: Factorial overflow');
  }
  let res = 1n;
  for (let i = 2n; i <= n; i++) {
    res *= i;
  }
  return res;
}

/** Exact BigInt permutations nPr = n! / (n-r)! */
export function nPrBigInt(n: bigint, r: bigint): bigint {
  if (n < 0n || r < 0n || r > n) {
    throw new MathError('Math ERROR: Invalid nPr domain');
  }
  if (r > 5000n) {
    throw new MathError('Math ERROR: nPr range overflow');
  }
  let res = 1n;
  for (let i = 0n; i < r; i++) {
    res *= n - i;
  }
  return res;
}

/**
 * Exact BigInt combinations nCr using step-by-step multiplicative-divisive
 * GCD reduction — zero intermediate overflow and exact BigInt result.
 */
export function nCrBigInt(n: bigint, r: bigint): bigint {
  if (n < 0n || r < 0n || r > n) {
    throw new MathError('Math ERROR: Invalid nCr domain');
  }
  const k = r < n - r ? r : n - r;
  if (k === 0n) return 1n;
  if (k > 50000n) {
    throw new MathError('Math ERROR: nCr range overflow');
  }
  let num = 1n;
  let den = 1n;
  for (let i = 1n; i <= k; i++) {
    let mulTerm = n - k + i;
    let divTerm = i;
    const g1 = gcdBigInt(mulTerm, divTerm);
    mulTerm /= g1;
    divTerm /= g1;
    const g2 = gcdBigInt(num, divTerm);
    num = (num / g2) * mulTerm;
    den *= divTerm / g2;
    const g3 = gcdBigInt(num, den);
    num /= g3;
    den /= g3;
  }
  return num / den;
}

/**
 * Casio ÷R integer division with non-negative remainder for positive divisor:
 * a = Q * b + R (matching Casio fx-580VN X: Q = trunc(a / b), R = a - Q * b for positive args).
 */
export function divRemBigInt(a: bigint, b: bigint): DivRemResult {
  if (b === 0n) {
    throw new MathError('Math ERROR: Division by zero in ÷R');
  }
  const quotient = a / b;
  const remainder = a % b;
  return {
    quotient,
    remainder,
    text: `Q=${quotient.toString()}, R=${remainder.toString()}`,
    latex: `Q=${quotient.toString()},\\; R=${remainder.toString()}`,
  };
}

/** Modular exponentiation (base^exp mod mod) on BigInt */
function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) {
      result = (result * b) % mod;
    }
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

/** Deterministic Miller-Rabin for all 64-bit integers (and strong probabilistic beyond) */
export function isProbablePrime(n: bigint): boolean {
  if (n < 2n) return false;
  const smallPrimes = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
  for (const p of smallPrimes) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }

  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }

  const witnesses = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
  for (const a of witnesses) {
    if (a >= n) break;
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let composite = true;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        composite = false;
        break;
      }
    }
    if (composite) return false;
  }
  return true;
}

/** Brent-Pollard's Rho factorization helper for composite BigInt n */
function pollardRho(n: bigint): bigint {
  if (n % 2n === 0n) return 2n;
  if (n % 3n === 0n) return 3n;

  for (let c = 1n; c < 64n; c++) {
    let y = 2n;
    let m = 128n;
    let g = 1n;
    let r = 1n;
    let q = 1n;
    let x = y;
    let ys = y;

    const f = (v: bigint) => (v * v + c) % n;

    while (g === 1n) {
      x = y;
      for (let i = 0n; i < r; i++) y = f(y);
      let k = 0n;
      while (k < r && g === 1n) {
        ys = y;
        const limit = m < r - k ? m : r - k;
        for (let i = 0n; i < limit; i++) {
          y = f(y);
          q = (q * absBigInt(x - y)) % n;
        }
        g = gcdBigInt(q, n);
        k += m;
      }
      r <<= 1n;
    }

    if (g === n) {
      do {
        ys = f(ys);
        g = gcdBigInt(absBigInt(x - ys), n);
      } while (g === 1n);
    }

    if (g !== n && g > 1n) {
      return g;
    }
  }

  // Fallback deterministic step if Rho cycles exhaust
  const limit = isqrtBigInt(n);
  for (let d = 5n; d <= limit; d += 6n) {
    if (n % d === 0n) return d;
    if (n % (d + 2n) === 0n) return d + 2n;
  }
  return n;
}

function collectPrimeFactors(n: bigint, out: Map<bigint, number>): void {
  if (n <= 1n) return;
  if (isProbablePrime(n)) {
    out.set(n, (out.get(n) ?? 0) + 1);
    return;
  }
  const factor = pollardRho(n);
  collectPrimeFactors(factor, out);
  collectPrimeFactors(n / factor, out);
}

/**
 * Prime factorization (`FACT`) using optimized 6k±1 trial division up to 1000
 * followed by Miller-Rabin + Brent-Pollard's Rho for large composites.
 * Example: FACT(120) -> "2^3 × 3 × 5"
 */
export function factorizeBigInt(input: bigint): FactorizationResult {
  if (input === 0n) {
    return { input: 0n, sign: 1, factors: [], text: '0', latex: '0' };
  }
  const sign: 1 | -1 = input < 0n ? -1 : 1;
  let rem = absBigInt(input);
  if (rem === 1n) {
    const str = sign < 0 ? '-1' : '1';
    return { input, sign, factors: [], text: str, latex: str };
  }

  const counts = new Map<bigint, number>();

  // Fast wheel trial division (2, 3, and 6k ± 1 up to 1000)
  for (const small of [2n, 3n]) {
    while (rem % small === 0n) {
      counts.set(small, (counts.get(small) ?? 0) + 1);
      rem /= small;
    }
  }
  let d = 5n;
  while (d * d <= rem && d <= 1000n) {
    while (rem % d === 0n) {
      counts.set(d, (counts.get(d) ?? 0) + 1);
      rem /= d;
    }
    const d2 = d + 2n;
    while (rem % d2 === 0n) {
      counts.set(d2, (counts.get(d2) ?? 0) + 1);
      rem /= d2;
    }
    d += 6n;
  }

  if (rem > 1n) {
    collectPrimeFactors(rem, counts);
  }

  const factors: PrimeFactor[] = Array.from(counts.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([prime, exponent]) => ({ prime, exponent }));

  const prefix = sign < 0 ? '-' : '';
  const text =
    prefix +
    factors
      .map((f) => (f.exponent === 1 ? f.prime.toString() : `${f.prime.toString()}^${f.exponent}`))
      .join(' × ');
  const latex =
    prefix +
    factors
      .map((f) => (f.exponent === 1 ? f.prime.toString() : `${f.prime.toString()}^{${f.exponent}}`))
      .join(' \\times ');

  return { input, sign, factors, text, latex };
}
