import type Decimal from 'decimal.js';
import { ComplexDecimal } from './complex';
import { DEC_ZERO, toDecimal } from './decimalConfig';
import { ExactScalar } from './exact';
import { Fraction } from './fraction';
import type { DecimalInput, MemorySlot } from './types';

export interface StoredValue {
  decimal: Decimal;
  exact: ExactScalar | null;
  complex?: ComplexDecimal;
}

const ALL_SLOTS: readonly MemorySlot[] = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'x',
  'y',
  'z',
  'M',
  'Ans',
  'PreAns',
];

function zeroEntry(): StoredValue {
  return { decimal: DEC_ZERO, exact: ExactScalar.ZERO };
}

/**
 * Variable Memory Manager for Casio fx-580VN X:
 * Supports A-F, x, y, z, M, Ans, PreAns with exact + 30-digit decimal preservation.
 */
export class MemoryStore {
  private readonly slots = new Map<MemorySlot, StoredValue>();

  constructor() {
    this.resetAll();
  }

  static normalizeSlot(name: string): MemorySlot | null {
    const trimmed = name.trim();
    if (trimmed === 'Ans' || trimmed.toLowerCase() === 'ans') return 'Ans';
    if (trimmed === 'PreAns' || trimmed.toLowerCase() === 'preans') return 'PreAns';
    const upper = trimmed.toUpperCase();
    if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D' || upper === 'E' || upper === 'F' || upper === 'M') {
      return upper;
    }
    const lower = trimmed.toLowerCase();
    if (lower === 'x' || lower === 'y' || lower === 'z') {
      return lower;
    }
    return null;
  }

  get(slot: MemorySlot): StoredValue {
    return this.slots.get(slot) ?? zeroEntry();
  }

  set(slot: MemorySlot, value: StoredValue): void {
    this.slots.set(slot, value);
  }

  /** Store a scalar value (string / Decimal / Fraction / bigint / number) into a variable (STO) */
  sto(slot: MemorySlot, value: DecimalInput | Fraction | ExactScalar | StoredValue): void {
    if (typeof value === 'object' && value !== null && 'decimal' in value && 'exact' in value) {
      this.slots.set(slot, value);
      return;
    }
    if (value instanceof ExactScalar) {
      this.slots.set(slot, { decimal: value.toDecimal(), exact: value });
      return;
    }
    if (value instanceof Fraction) {
      const ex = ExactScalar.fromFraction(value);
      this.slots.set(slot, { decimal: ex.toDecimal(), exact: ex });
      return;
    }
    const dec = toDecimal(value);
    let exact: ExactScalar | null = null;
    try {
      exact = ExactScalar.fromFraction(Fraction.fromDecimal(dec));
    } catch {
      exact = null;
    }
    this.slots.set(slot, { decimal: dec, exact });
  }

  /** Recall a variable (RCL) */
  rcl(slot: MemorySlot): StoredValue {
    return this.get(slot);
  }

  /** M+ : add value into independent memory M */
  mPlus(value: StoredValue): StoredValue {
    const cur = this.get('M');
    const nextDec = cur.decimal.add(value.decimal);
    const nextExact = cur.exact && value.exact ? cur.exact.add(value.exact) : null;
    const nextComplex =
      cur.complex || value.complex
        ? (cur.complex ?? new ComplexDecimal(cur.decimal)).add(
            value.complex ?? new ComplexDecimal(value.decimal)
          )
        : undefined;
    const entry: StoredValue = { decimal: nextDec, exact: nextExact, complex: nextComplex };
    this.slots.set('M', entry);
    return entry;
  }

  /** M- : subtract value from independent memory M */
  mMinus(value: StoredValue): StoredValue {
    const cur = this.get('M');
    const nextDec = cur.decimal.sub(value.decimal);
    const nextExact = cur.exact && value.exact ? cur.exact.sub(value.exact) : null;
    const nextComplex =
      cur.complex || value.complex
        ? (cur.complex ?? new ComplexDecimal(cur.decimal)).sub(
            value.complex ?? new ComplexDecimal(value.decimal)
          )
        : undefined;
    const entry: StoredValue = { decimal: nextDec, exact: nextExact, complex: nextComplex };
    this.slots.set('M', entry);
    return entry;
  }

  /** Commit latest evaluation result: previous Ans shifts into PreAns */
  pushAns(value: StoredValue): void {
    const prevAns = this.get('Ans');
    this.slots.set('PreAns', prevAns);
    this.slots.set('Ans', value);
  }

  clearMemoryM(): void {
    this.slots.set('M', zeroEntry());
  }

  resetAll(): void {
    for (const slot of ALL_SLOTS) {
      this.slots.set(slot, zeroEntry());
    }
  }

  snapshot(): Record<MemorySlot, StoredValue> {
    const out = {} as Record<MemorySlot, StoredValue>;
    for (const slot of ALL_SLOTS) {
      out[slot] = this.get(slot);
    }
    return out;
  }
}
