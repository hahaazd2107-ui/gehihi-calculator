import type { BaseNRadix } from './types';
import { MathError, SyntaxErrorCalc } from './types';

/**
 * Menu 3: BASE-N (DEC / HEX / BIN / OCT) + Bitwise Logic
 * Uses Casio fx-580VN X 32-bit signed two's complement semantics backed by BigInt.
 */

const MASK_32 = 0xffffffffn;
const SIGN_BIT_32 = 0x80000000n;
const MOD_32 = 0x100000000n;

const RADIX_MAP: Record<BaseNRadix, number> = {
  DEC: 10,
  HEX: 16,
  BIN: 2,
  OCT: 8,
};

/** Wrap arbitrary BigInt into signed 32-bit integer range [-2^31, 2^31 - 1] */
export function toSignedInt32(n: bigint): bigint {
  const u = n & MASK_32;
  return (u & SIGN_BIT_32) !== 0n ? u - MOD_32 : u;
}

/** Convert signed 32-bit integer to unsigned 32-bit bit pattern [0, 2^32 - 1] */
export function toUnsignedInt32(n: bigint): bigint {
  return n & MASK_32;
}

/** Parse a number string in DEC / HEX / BIN / OCT into signed 32-bit BigInt */
export function parseBaseN(raw: string, base: BaseNRadix): bigint {
  const s = raw.trim().replace(/\s+/g, '').replace(/−/g, '-').toUpperCase();
  if (!s) throw new SyntaxErrorCalc('Syntax ERROR: Empty Base-N input');

  if (base === 'DEC') {
    if (!/^[+-]?\d+$/.test(s)) {
      throw new SyntaxErrorCalc(`Syntax ERROR: Invalid DEC integer "${raw}"`);
    }
    const val = BigInt(s);
    if (val < -SIGN_BIT_32 || val >= SIGN_BIT_32) {
      throw new MathError('Math ERROR: Base-N 32-bit signed overflow');
    }
    return toSignedInt32(val);
  }

  const neg = s.startsWith('-');
  const body = neg || s.startsWith('+') ? s.slice(1) : s;
  const pattern =
    base === 'HEX' ? /^[0-9A-F]+$/ : base === 'OCT' ? /^[0-7]+$/ : /^[01]+$/;

  if (!pattern.test(body)) {
    throw new SyntaxErrorCalc(`Syntax ERROR: Invalid ${base} literal "${raw}"`);
  }

  const prefix = base === 'HEX' ? '0x' : base === 'OCT' ? '0o' : '0b';
  const unsigned = BigInt(`${prefix}${body}`);
  if (unsigned > MASK_32) {
    throw new MathError(`Math ERROR: ${base} exceeds 32-bit width`);
  }
  const signed = toSignedInt32(unsigned);
  return neg ? toSignedInt32(-signed) : signed;
}

/** Format signed 32-bit BigInt into DEC, HEX, BIN, or OCT */
export function formatBaseN(value: bigint, base: BaseNRadix): string {
  const signed = toSignedInt32(value);
  if (base === 'DEC') {
    return signed.toString(10);
  }
  const unsigned = toUnsignedInt32(signed);
  return unsigned.toString(RADIX_MAP[base]).toUpperCase();
}

export function convertBaseN(raw: string, from: BaseNRadix, to: BaseNRadix): string {
  return formatBaseN(parseBaseN(raw, from), to);
}

export type BaseNBinaryOp = 'ADD' | 'SUB' | 'MUL' | 'DIV' | 'AND' | 'OR' | 'XOR' | 'XNOR';
export type BaseNUnaryOp = 'NOT' | 'NEG';

export function baseNBinary(a: bigint, b: bigint, op: BaseNBinaryOp): bigint {
  const sa = toSignedInt32(a);
  const sb = toSignedInt32(b);
  const ua = toUnsignedInt32(sa);
  const ub = toUnsignedInt32(sb);

  switch (op) {
    case 'ADD':
      return toSignedInt32(sa + sb);
    case 'SUB':
      return toSignedInt32(sa - sb);
    case 'MUL':
      return toSignedInt32(sa * sb);
    case 'DIV':
      if (sb === 0n) throw new MathError('Math ERROR: Base-N division by zero');
      return toSignedInt32(sa / sb);
    case 'AND':
      return toSignedInt32(ua & ub);
    case 'OR':
      return toSignedInt32(ua | ub);
    case 'XOR':
      return toSignedInt32(ua ^ ub);
    case 'XNOR':
      return toSignedInt32(~(ua ^ ub) & MASK_32);
  }
}

export function baseNUnary(a: bigint, op: BaseNUnaryOp): bigint {
  const sa = toSignedInt32(a);
  if (op === 'NOT') {
    return toSignedInt32(~toUnsignedInt32(sa) & MASK_32);
  }
  return toSignedInt32(-sa);
}
