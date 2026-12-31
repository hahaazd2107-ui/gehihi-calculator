import type { BaseNRadix, ComplexDisplayFormat, DisplayFormatMode, EvalResult } from '../engine/types';

export type ThemeMode = 'dark' | 'light';

export type LayoutMode = 'compact' | 'medium' | 'expanded';

export type CompactTab = 'calculator' | 'canvas';

export type AngleUnit = 'D' | 'R' | 'G';

export type SubLabelTone = 'alpha' | 'base' | 'cmplx';

export type KeyVariant =
  | 'metallic-round'
  | 'dark-top'
  | 'dark-fn'
  | 'white-num'
  | 'blue-action'
  | 'white-op';

export interface SubLabel {
  text: string;
  tone?: SubLabelTone;
  insert?: string;
}

export interface KeyDef {
  id: string;
  label: string;
  displayType?:
    | 'text'
    | 'fraction'
    | 'sqrt'
    | 'x2'
    | 'xpow'
    | 'logbase'
    | 'ln'
    | 'integral'
    | 'inv'
    | 'dms'
    | 'sd'
    | 'tenpow'
    | 'shift-lbl'
    | 'alpha-lbl';
  shift?: SubLabel;
  alpha?: SubLabel;
  insert: string;
  latex?: string;
  variant: KeyVariant;
  action?:
    | 'shift'
    | 'alpha'
    | 'menu'
    | 'on'
    | 'del'
    | 'ac'
    | 'equals'
    | 'angle'
    | 'noop';
  ariaLabel: string;
}

export interface MenuItem {
  code: string;
  title: string;
  shortLabel: string;
  iconKey:
    | 'calc'
    | 'complex'
    | 'basen'
    | 'matrix'
    | 'vector'
    | 'stats'
    | 'dist'
    | 'table'
    | 'eq'
    | 'ineq'
    | 'verify'
    | 'ratio';
}

export interface HistoryEntry {
  id: string;
  expression: string;
  resultText: string;
  resultLatex: string;
  decimalText: string;
  modeCode: string;
}

export type PendingKeyAction = 'none' | 'sto' | 'recall';

export type LcdOverlay = 'none' | 'setup' | 'optn' | 'const' | 'conv';

export interface CalculatorState {
  shiftActive: boolean;
  alphaActive: boolean;
  memoryActive: boolean;
  mathIO: boolean;
  angleUnit: AngleUnit;
  displayFormat: DisplayFormatMode;
  fixDigits: number;
  sciDigits: number;
  complexMode: boolean;
  complexDisplay: ComplexDisplayFormat;
  polarMode: boolean;
  menuOpen: boolean;
  selectedMenuIndex: number;
  activeModeCode: string;
  expression: string;
  cursorPos: number;
  insertMode: boolean;
  powerOff: boolean;
  /** Latest evaluation result from MathEngine */
  lastResult: EvalResult | null;
  /** S<=>D mode: 'primary' (exact), 'decimal', or 'mixed' */
  sdMode: 'primary' | 'decimal' | 'mixed';
  /** Status / error / info banner text inside LCD */
  statusMessage: string;
  isError: boolean;
  /** Pending STO or RECALL waiting for variable key A-F, x, y, z, M */
  pendingAction: PendingKeyAction;
  /** Active overlay inside LCD (SETUP / OPTN / CONST / CONV) */
  overlay: LcdOverlay;
  /** Base-N active radix for Menu 3 */
  baseNRadix: BaseNRadix;
  /** History index (-1 = live input, 0..N-1 = browsing past expressions) */
  historyCursor: number;
}
