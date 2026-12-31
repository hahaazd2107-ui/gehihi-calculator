import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlotRequest } from '../../canvas2d/types';
import {
  ROW1_LEFT,
  ROW1_RIGHT,
  ROW2_LEFT,
  ROW2_RIGHT,
  ROW3_KEYS,
  ROW4_KEYS,
  ROW5_KEYS,
  ROW6_KEYS,
  ROW7_KEYS,
  ROW8_KEYS,
  ROW9_KEYS,
} from '../../data/keypad';
import { MENU_ITEMS } from '../../data/menuItems';
import type { BaseNRadix, DisplayFormatMode, MemorySlot } from '../../engine';
import { MathEngine, MemoryStore, formatDecimalDisplay } from '../../engine';
import { loadFromStorage, saveToStorage } from '../../hooks/useUndoableStorage';
import type { AngleUnit, CalculatorState, HistoryEntry, KeyDef } from '../../types/calculator';
import { DPad } from './DPad';
import type { DPadDirection } from './DPad';
import { KeyButton } from './KeyButton';
import { LcdDisplay } from './LcdDisplay';
import './Calculator.css';

interface CalculatorProps {
  angleUnit: AngleUnit;
  onAngleUnitChange: (unit: AngleUnit) => void;
  onPlotToCanvas: (req: PlotRequest) => void;
}

const HISTORY_STORAGE_KEY = 'gehihi-calc-history-v1';
const MEMORY_STORAGE_KEY = 'gehihi-calc-memory-v1';
const ANGLE_CYCLE: AngleUnit[] = ['D', 'R', 'G'];

/** Maps a key press in pending STO/RECALL mode to its variable slot (A-F, x, y, z, M) */
const KEY_TO_MEMORY_SLOT: Record<string, MemorySlot> = {
  neg: 'A',
  dms: 'B',
  inv: 'C',
  sin: 'D',
  cos: 'E',
  tan: 'F',
  lparen: 'x',
  'key-x': 'x',
  rparen: 'y',
  sd: 'z',
  mplus: 'M',
};

function createInitialState(angleUnit: AngleUnit): CalculatorState {
  return {
    shiftActive: false,
    alphaActive: false,
    memoryActive: false,
    mathIO: true,
    angleUnit,
    displayFormat: 'NORM1',
    fixDigits: 2,
    sciDigits: 3,
    complexMode: false,
    complexDisplay: 'rectangular',
    polarMode: false,
    menuOpen: false,
    selectedMenuIndex: 0,
    activeModeCode: '1',
    expression: '',
    cursorPos: 0,
    insertMode: true,
    powerOff: false,
    lastResult: null,
    sdMode: 'primary',
    statusMessage: '',
    isError: false,
    pendingAction: 'none',
    overlay: 'none',
    baseNRadix: 'DEC',
    historyCursor: -1,
  };
}

/** Detect if expression is a coordinate pair like "(2, 3)" or "A(2, -1)" */
function parsePointExpression(expr: string): { x: number; y: number; name?: string } | null {
  const m = expr.trim().match(/^([A-Z])?\s*\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*\)$/);
  if (!m) return null;
  const x = Number.parseFloat(m[2]);
  const y = Number.parseFloat(m[3]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, name: m[1] || undefined };
}

export function Calculator({ angleUnit, onAngleUnitChange, onPlotToCanvas }: CalculatorProps) {
  const engineRef = useRef<MathEngine | null>(null);
  if (!engineRef.current) {
    const eng = new MathEngine({ angleUnit });
    // Restore saved scalar variables from LocalStorage
    const savedVars = loadFromStorage<Record<string, string>>(MEMORY_STORAGE_KEY, {});
    for (const [k, val] of Object.entries(savedVars)) {
      const slot = MemoryStore.normalizeSlot(k);
      if (slot && val) {
        try {
          eng.sto(slot, val);
        } catch {
          // ignore malformed saved slot
        }
      }
    }
    engineRef.current = eng;
  }
  const engine = engineRef.current;

  const [state, setState] = useState<CalculatorState>(() => ({
    ...createInitialState(angleUnit),
    memoryActive: !engine.rcl('M').decimal.isZero(),
  }));

  const [history, setHistory] = useState<HistoryEntry[]>(() =>
    loadFromStorage<HistoryEntry[]>(HISTORY_STORAGE_KEY, [])
  );
  const exprUndoStackRef = useRef<string[]>([]);

  // Sync external angleUnit changes to MathEngine & CalculatorState
  useEffect(() => {
    engine.setAngleUnit(angleUnit);
    setState((prev) => (prev.angleUnit === angleUnit ? prev : { ...prev, angleUnit }));
  }, [angleUnit, engine]);

  // Persist history
  useEffect(() => {
    saveToStorage(HISTORY_STORAGE_KEY, history.slice(0, 50));
  }, [history]);

  const persistMemory = useCallback(() => {
    const snap = engine.memory.snapshot();
    const out: Record<string, string> = {};
    for (const [slot, val] of Object.entries(snap)) {
      if (!val.decimal.isZero()) {
        out[slot] = val.decimal.toString();
      }
    }
    saveToStorage(MEMORY_STORAGE_KEY, out);
  }, [engine]);

  const insertIntoExpression = useCallback((token: string) => {
    setState((prev) => {
      exprUndoStackRef.current.push(prev.expression);
      if (exprUndoStackRef.current.length > 40) exprUndoStackRef.current.shift();

      const before = prev.expression.slice(0, prev.cursorPos);
      const after = prev.insertMode
        ? prev.expression.slice(prev.cursorPos)
        : prev.expression.slice(Math.min(prev.expression.length, prev.cursorPos + token.length));
      const nextExpr = before + token + after;
      return {
        ...prev,
        expression: nextExpr,
        cursorPos: before.length + token.length,
        shiftActive: false,
        alphaActive: false,
        isError: false,
        statusMessage: '',
        overlay: 'none',
        historyCursor: -1,
      };
    });
  }, []);

  const selectMenuIndex = useCallback(
    (index: number) => {
      const safeIdx = Math.max(0, Math.min(MENU_ITEMS.length - 1, index));
      const item = MENU_ITEMS[safeIdx];
      const isComplex = item.code === '2';
      engine.setComplexMode(isComplex);
      setState((prev) => ({
        ...prev,
        menuOpen: false,
        overlay: 'none',
        selectedMenuIndex: safeIdx,
        activeModeCode: item.code,
        complexMode: isComplex,
        shiftActive: false,
        alphaActive: false,
        pendingAction: 'none',
        isError: false,
        statusMessage: '',
      }));
    },
    [engine]
  );

  const handleSetAngleUnit = useCallback(
    (unit: AngleUnit) => {
      engine.setAngleUnit(unit);
      onAngleUnitChange(unit);
      setState((prev) => ({ ...prev, angleUnit: unit }));
    },
    [engine, onAngleUnitChange]
  );

  const handleToggleAngle = useCallback(() => {
    const next = ANGLE_CYCLE[(ANGLE_CYCLE.indexOf(state.angleUnit) + 1) % ANGLE_CYCLE.length];
    handleSetAngleUnit(next);
  }, [state.angleUnit, handleSetAngleUnit]);

  const handleSetDisplayFormat = useCallback(
    (mode: DisplayFormatMode) => {
      engine.setDisplayFormat(mode, mode === 'FIX' ? 3 : mode === 'SCI' ? 4 : undefined);
      setState((prev) => ({ ...prev, displayFormat: mode }));
    },
    [engine]
  );

  const handleToggleComplexDisplay = useCallback(() => {
    setState((prev) => {
      const next = prev.complexDisplay === 'rectangular' ? 'polar' : 'rectangular';
      engine.setComplexMode(prev.complexMode, next);
      return { ...prev, complexDisplay: next, polarMode: next === 'polar' };
    });
  }, [engine]);

  const handleDirection = useCallback(
    (dir: DPadDirection) => {
      setState((prev) => {
        if (prev.powerOff) return prev;
        if (prev.menuOpen) {
          const cols = 4;
          const rows = 3;
          const row = Math.floor(prev.selectedMenuIndex / cols);
          const col = prev.selectedMenuIndex % cols;
          let nextRow = row;
          let nextCol = col;
          if (dir === 'left') nextCol = (col - 1 + cols) % cols;
          if (dir === 'right') nextCol = (col + 1) % cols;
          if (dir === 'up') nextRow = (row - 1 + rows) % rows;
          if (dir === 'down') nextRow = (row + 1) % rows;
          return { ...prev, selectedMenuIndex: nextRow * cols + nextCol };
        }

        if (dir === 'left') {
          return { ...prev, cursorPos: Math.max(0, prev.cursorPos - 1) };
        }
        if (dir === 'right') {
          return { ...prev, cursorPos: Math.min(prev.expression.length, prev.cursorPos + 1) };
        }
        if (dir === 'up' && history.length > 0) {
          const nextIdx = Math.min(history.length - 1, prev.historyCursor + 1);
          const item = history[nextIdx];
          return {
            ...prev,
            historyCursor: nextIdx,
            expression: item.expression,
            cursorPos: item.expression.length,
            statusMessage: `Lịch sử #${nextIdx + 1}: ${item.resultText}`,
            isError: false,
          };
        }
        if (dir === 'down') {
          if (prev.historyCursor <= 0) {
            return { ...prev, historyCursor: -1, expression: '', cursorPos: 0, statusMessage: '' };
          }
          const nextIdx = prev.historyCursor - 1;
          const item = history[nextIdx];
          return {
            ...prev,
            historyCursor: nextIdx,
            expression: item.expression,
            cursorPos: item.expression.length,
            statusMessage: `Lịch sử #${nextIdx + 1}: ${item.resultText}`,
            isError: false,
          };
        }
        return prev;
      });
    },
    [history]
  );

  const evaluateCurrentExpression = useCallback(
    (forceDecimal = false) => {
      setState((prev) => {
        const expr = prev.expression.trim();
        if (!expr) return { ...prev, shiftActive: false, alphaActive: false };

        try {
          // If expression contains '=' in Menu 1, automatically run SOLVE!
          if (expr.includes('=') && !expr.includes('<=') && !expr.includes('>=')) {
            const sol = engine.solve(expr);
            persistMemory();
            const xStr = formatDecimalDisplay(sol.root);
            const errStr = formatDecimalDisplay(sol.leftMinusRight);
            const syntheticRes = {
              decimal: sol.root,
              exact: null,
              decimalText: `x = ${xStr}`,
              displayText: `x = ${xStr}`,
              displayLatex: `x = ${xStr}`,
              sdAlternateText: `L-R = ${errStr}`,
              sdAlternateLatex: `L-R = ${errStr}`,
            };
            return {
              ...prev,
              lastResult: syntheticRes,
              sdMode: 'primary',
              statusMessage: `SOLVE • L-R = ${errStr}`,
              isError: false,
              shiftActive: false,
              alphaActive: false,
            };
          }

          // Check point literal like "(2, 3)"
          const pt = parsePointExpression(expr);
          if (pt) {
            return {
              ...prev,
              lastResult: null,
              statusMessage: `Điểm ${pt.name ?? 'A'}(${pt.x}, ${pt.y}) — bấm "Vẽ đồ thị ngay"`,
              isError: false,
              shiftActive: false,
              alphaActive: false,
            };
          }

          const res = engine.evaluate(expr);
          persistMemory();
          setHistory((h) => [
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              expression: expr,
              resultText: res.displayText,
              resultLatex: res.displayLatex,
              decimalText: res.decimalText,
              modeCode: prev.activeModeCode,
            },
            ...h.slice(0, 49),
          ]);
          return {
            ...prev,
            lastResult: res,
            sdMode: forceDecimal ? 'decimal' : 'primary',
            statusMessage: '',
            isError: false,
            shiftActive: false,
            alphaActive: false,
            historyCursor: -1,
          };
        } catch (err) {
          return {
            ...prev,
            lastResult: null,
            statusMessage: err instanceof Error ? err.message : 'Math ERROR',
            isError: true,
            shiftActive: false,
            alphaActive: false,
          };
        }
      });
    },
    [engine, persistMemory]
  );

  const handleKeyPress = useCallback(
    (keyDef: KeyDef) => {
      // ON always wakes calculator & resets expression
      if (keyDef.action === 'on') {
        setState((prev) => ({
          ...prev,
          powerOff: false,
          menuOpen: false,
          overlay: 'none',
          shiftActive: false,
          alphaActive: false,
          pendingAction: 'none',
          expression: '',
          cursorPos: 0,
          lastResult: null,
          statusMessage: '',
          isError: false,
        }));
        return;
      }

      if (state.powerOff) return;

      // Pending STO or RECALL waiting for variable key (A-F, x, y, z, M)
      if (state.pendingAction !== 'none') {
        const slot = KEY_TO_MEMORY_SLOT[keyDef.id];
        if (slot) {
          if (state.pendingAction === 'sto') {
            try {
              const targetVal = state.expression.trim()
                ? engine.evaluate(state.expression.trim(), { commitAns: false })
                : state.lastResult;
              if (targetVal?.decimal) {
                engine.sto(slot, targetVal.decimal);
                persistMemory();
                setState((prev) => ({
                  ...prev,
                  pendingAction: 'none',
                  shiftActive: false,
                  alphaActive: false,
                  memoryActive: !engine.rcl('M').decimal.isZero(),
                  statusMessage: `Đã lưu ${slot} = ${formatDecimalDisplay(targetVal.decimal!)}`,
                  isError: false,
                }));
              } else {
                setState((prev) => ({
                  ...prev,
                  pendingAction: 'none',
                  statusMessage: 'Không có giá trị để lưu',
                }));
              }
            } catch (e) {
              setState((prev) => ({
                ...prev,
                pendingAction: 'none',
                isError: true,
                statusMessage: e instanceof Error ? e.message : 'Math ERROR',
              }));
            }
          } else {
            // RECALL
            const val = engine.rcl(slot);
            const text = formatDecimalDisplay(val.decimal);
            setState((prev) => ({
              ...prev,
              pendingAction: 'none',
              shiftActive: false,
              alphaActive: false,
              statusMessage: `RCL ${slot} = ${text}`,
              isError: false,
            }));
          }
          return;
        }
        // Any other key cancels pending STO/RCL
        setState((prev) => ({ ...prev, pendingAction: 'none' }));
      }

      // Modifiers SHIFT / ALPHA
      if (keyDef.action === 'shift') {
        setState((prev) => ({ ...prev, shiftActive: !prev.shiftActive, alphaActive: false }));
        return;
      }
      if (keyDef.action === 'alpha') {
        setState((prev) => ({ ...prev, alphaActive: !prev.alphaActive, shiftActive: false }));
        return;
      }

      // MENU / SHIFT+MENU (SETUP)
      if (keyDef.action === 'menu') {
        if (state.shiftActive) {
          setState((prev) => ({
            ...prev,
            shiftActive: false,
            alphaActive: false,
            menuOpen: false,
            overlay: prev.overlay === 'setup' ? 'none' : 'setup',
          }));
          return;
        }
        setState((prev) => ({
          ...prev,
          menuOpen: !prev.menuOpen,
          overlay: 'none',
          shiftActive: false,
          alphaActive: false,
        }));
        return;
      }

      // AC / SHIFT+AC (OFF)
      if (keyDef.action === 'ac') {
        if (state.shiftActive) {
          setState((prev) => ({
            ...prev,
            powerOff: true,
            menuOpen: false,
            overlay: 'none',
            shiftActive: false,
            alphaActive: false,
          }));
          return;
        }
        if (state.menuOpen || state.overlay !== 'none') {
          setState((prev) => ({
            ...prev,
            menuOpen: false,
            overlay: 'none',
            shiftActive: false,
            alphaActive: false,
          }));
          return;
        }
        setState((prev) => ({
          ...prev,
          expression: '',
          cursorPos: 0,
          lastResult: null,
          statusMessage: '',
          isError: false,
          shiftActive: false,
          alphaActive: false,
          historyCursor: -1,
        }));
        return;
      }

      // DEL / SHIFT+DEL (INS) / ALPHA+DEL (UNDO)
      if (keyDef.action === 'del') {
        if (state.menuOpen) {
          setState((prev) => ({ ...prev, menuOpen: false, shiftActive: false, alphaActive: false }));
          return;
        }
        if (state.shiftActive) {
          setState((prev) => ({
            ...prev,
            insertMode: !prev.insertMode,
            shiftActive: false,
            statusMessage: !prev.insertMode ? 'Chế độ chèn (INS)' : 'Chế độ ghi đè',
          }));
          return;
        }
        if (state.alphaActive) {
          const prevExpr = exprUndoStackRef.current.pop();
          if (prevExpr !== undefined) {
            setState((prev) => ({
              ...prev,
              expression: prevExpr,
              cursorPos: prevExpr.length,
              alphaActive: false,
              statusMessage: 'Đã hoàn tác (UNDO)',
            }));
          } else {
            setState((prev) => ({ ...prev, alphaActive: false }));
          }
          return;
        }
        setState((prev) => {
          if (prev.cursorPos <= 0) return { ...prev, shiftActive: false, alphaActive: false };
          exprUndoStackRef.current.push(prev.expression);
          const nextExpr =
            prev.expression.slice(0, prev.cursorPos - 1) + prev.expression.slice(prev.cursorPos);
          return {
            ...prev,
            expression: nextExpr,
            cursorPos: prev.cursorPos - 1,
            isError: false,
            statusMessage: '',
            shiftActive: false,
            alphaActive: false,
          };
        });
        return;
      }

      // Quick MENU selection via 1-9 or A-C or '='
      if (state.menuOpen) {
        if (keyDef.action === 'equals') {
          selectMenuIndex(state.selectedMenuIndex);
          return;
        }
        const candidate = (
          state.alphaActive && keyDef.alpha?.insert ? keyDef.alpha.insert : keyDef.insert
        ).toUpperCase();
        const foundIdx = MENU_ITEMS.findIndex((item) => item.code === candidate);
        if (foundIdx >= 0) {
          selectMenuIndex(foundIdx);
        } else {
          setState((prev) => ({ ...prev, shiftActive: false, alphaActive: false }));
        }
        return;
      }

      // Special functional keys on Rows 2-6
      if (keyDef.id === 'optn') {
        setState((prev) => ({
          ...prev,
          overlay: prev.overlay === 'optn' ? 'none' : 'optn',
          shiftActive: false,
          alphaActive: false,
        }));
        return;
      }

      if (keyDef.id === 'calc') {
        if (state.alphaActive) {
          insertIntoExpression('=');
          return;
        }
        if (state.shiftActive) {
          // SOLVE equation in expression
          if (!state.expression.trim()) {
            insertIntoExpression('2^x = 10');
            return;
          }
          evaluateCurrentExpression(false);
          return;
        }
        // CALC: evaluate using stored variables (x, y, A..F)
        evaluateCurrentExpression(false);
        return;
      }

      if (keyDef.id === 'sto') {
        setState((prev) => ({
          ...prev,
          pendingAction: prev.shiftActive ? 'recall' : 'sto',
          shiftActive: false,
          alphaActive: false,
          statusMessage: prev.shiftActive
            ? 'RCL: bấm phím biến (A-F, x, y, z, M)'
            : 'STO: bấm phím biến (A-F, x, y, z, M)',
        }));
        return;
      }

      // Base-N quick radix switching (DEC/HEX/BIN/OCT via ALPHA or directly in Menu 3)
      if (
        (state.activeModeCode === '3' || state.alphaActive) &&
        (keyDef.id === 'sq' || keyDef.id === 'pow' || keyDef.id === 'logbase' || keyDef.id === 'ln')
      ) {
        const radixMap: Record<string, BaseNRadix> = {
          sq: 'DEC',
          pow: 'HEX',
          logbase: 'BIN',
          ln: 'OCT',
        };
        const targetRadix = radixMap[keyDef.id];
        if (state.activeModeCode === '3') {
          setState((prev) => ({
            ...prev,
            baseNRadix: targetRadix,
            shiftActive: false,
            alphaActive: false,
          }));
          return;
        }
        if (state.alphaActive) {
          // Switch straight to Menu 3 with that radix
          setState((prev) => ({
            ...prev,
            activeModeCode: '3',
            baseNRadix: targetRadix,
            shiftActive: false,
            alphaActive: false,
          }));
          return;
        }
      }

      // S<=>D & SHIFT+S<=>D (mixed fraction a b/c <=> d/c)
      if (keyDef.id === 'sd' && !state.alphaActive) {
        if (state.shiftActive) {
          setState((prev) => {
            if (!prev.lastResult?.exact?.mixedText) {
              return { ...prev, shiftActive: false, statusMessage: 'Không có dạng hỗn số' };
            }
            return {
              ...prev,
              shiftActive: false,
              sdMode: prev.sdMode === 'mixed' ? 'primary' : 'mixed',
            };
          });
          return;
        }
        setState((prev) => ({
          ...prev,
          sdMode: prev.sdMode === 'decimal' ? 'primary' : 'decimal',
        }));
        return;
      }

      // M+ / SHIFT+M-
      if (keyDef.id === 'mplus' && !state.alphaActive) {
        try {
          const val = state.expression.trim()
            ? engine.evaluate(state.expression.trim(), { commitAns: false }).decimal
            : state.lastResult?.decimal;
          if (val) {
            if (state.shiftActive) engine.mMinus(val);
            else engine.mPlus(val);
            persistMemory();
            const mNow = engine.rcl('M').decimal;
            setState((prev) => ({
              ...prev,
              memoryActive: !mNow.isZero(),
              shiftActive: false,
              statusMessage: `M = ${formatDecimalDisplay(mNow)}`,
            }));
          } else {
            setState((prev) => ({ ...prev, shiftActive: false }));
          }
        } catch (e) {
          setState((prev) => ({
            ...prev,
            shiftActive: false,
            isError: true,
            statusMessage: e instanceof Error ? e.message : 'Math ERROR',
          }));
        }
        return;
      }

      // CONST (SHIFT+7), CONV (SHIFT+8), RESET (SHIFT+9)
      if (state.shiftActive && keyDef.id === 'num7') {
        setState((prev) => ({ ...prev, shiftActive: false, overlay: 'const' }));
        return;
      }
      if (state.shiftActive && keyDef.id === 'num8') {
        setState((prev) => ({ ...prev, shiftActive: false, overlay: 'conv' }));
        return;
      }
      if (state.shiftActive && keyDef.id === 'num9') {
        engine.memory.resetAll();
        persistMemory();
        setHistory([]);
        setState((prev) => ({
          ...prev,
          shiftActive: false,
          memoryActive: false,
          expression: '',
          cursorPos: 0,
          lastResult: null,
          statusMessage: 'Đã đặt lại bộ nhớ & lịch sử',
          isError: false,
        }));
        return;
      }

      // Equals / SHIFT + '=' (≈ force decimal)
      if (keyDef.action === 'equals') {
        evaluateCurrentExpression(state.shiftActive);
        return;
      }

      // Standard token insertion (handling SHIFT / ALPHA / base key)
      let token = '';
      if (state.shiftActive && keyDef.shift?.insert !== undefined) {
        token = keyDef.shift.insert;
      } else if (state.alphaActive && keyDef.alpha?.insert !== undefined) {
        token = keyDef.alpha.insert;
      } else {
        // Make Casio template symbols immediately evaluable by MathEngine
        if (keyDef.id === 'frac') token = '/';
        else if (keyDef.id === 'integral') token = '∫(';
        else if (keyDef.id === 'logbase') token = 'log_2(';
        else token = keyDef.insert;
      }

      if (token) {
        insertIntoExpression(token);
      }
    },
    [
      state,
      engine,
      persistMemory,
      selectMenuIndex,
      insertIntoExpression,
      evaluateCurrentExpression,
    ]
  );

  // Determine whether the 1-tap "Vẽ đồ thị ngay" button should show in Menu 1
  const canPlotCurrentExpr = useMemo(() => {
    if (state.activeModeCode !== '1' && state.activeModeCode !== '2') return false;
    const expr = state.expression.trim();
    if (!expr) return Boolean(state.lastResult?.polarTuple || state.lastResult?.rectTuple);
    if (parsePointExpression(expr)) return true;
    if (/\bx\b/i.test(expr) || /\d+x/i.test(expr) || expr.includes('sin(') || expr.includes('cos(')) {
      return true;
    }
    return Boolean(state.lastResult?.polarTuple || state.lastResult?.rectTuple);
  }, [state.activeModeCode, state.expression, state.lastResult]);

  const handlePlotCurrentExpr = useCallback(() => {
    const expr = state.expression.trim();
    const pt = parsePointExpression(expr);
    if (pt) {
      onPlotToCanvas({ points: [pt] });
      return;
    }
    if (state.lastResult?.rectTuple) {
      onPlotToCanvas({
        points: [
          {
            x: state.lastResult.rectTuple.x.toNumber(),
            y: state.lastResult.rectTuple.y.toNumber(),
          },
        ],
      });
      return;
    }
    if (state.lastResult?.polarTuple) {
      const r = state.lastResult.polarTuple.r.toNumber();
      const th = state.lastResult.polarTuple.theta.toNumber();
      const rad = state.angleUnit === 'D' ? (th * Math.PI) / 180 : state.angleUnit === 'G' ? (th * Math.PI) / 200 : th;
      onPlotToCanvas({ points: [{ x: r * Math.cos(rad), y: r * Math.sin(rad) }] });
      return;
    }
    if (expr) {
      onPlotToCanvas({ functions: [{ expression: expr, label: `y = ${expr}` }] });
    }
  }, [state.expression, state.lastResult, state.angleUnit, onPlotToCanvas]);

  return (
    <section className="calc-chassis" aria-label="Máy tính Gehihi Calculator">
      {/* Matte top nameplate */}
      <header className="calc-header">
        <div className="calc-brand-block">
          <span className="calc-brand-name">Gehihi Calculator</span>
          <span className="calc-brand-model">fx-580VN X • MathIO</span>
        </div>
        <div className="calc-solar-cell" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
      </header>

      {/* Authentic LCD Display */}
      <div className="calc-lcd-zone">
        <LcdDisplay
          state={state}
          engine={engine}
          history={history}
          onSelectMenuItem={selectMenuIndex}
          onToggleAngle={handleToggleAngle}
          onSetAngleUnit={handleSetAngleUnit}
          onSetDisplayFormat={handleSetDisplayFormat}
          onToggleComplexDisplay={handleToggleComplexDisplay}
          onChangeBaseNRadix={(r) => setState((prev) => ({ ...prev, baseNRadix: r }))}
          onInsertSnippet={insertIntoExpression}
          onCloseOverlay={() => setState((prev) => ({ ...prev, overlay: 'none' }))}
          onPlotToCanvas={onPlotToCanvas}
          canPlotCurrentExpr={canPlotCurrentExpr}
          onPlotCurrentExpr={handlePlotCurrentExpr}
        />
      </div>

      {/* 9-row proportional zero-overflow keypad */}
      <div className="calc-keypad" role="group" aria-label="Bàn phím Casio fx-580VN X">
        <div className="keypad-zone-top">
          <div className="top-slot top-slot--r1l">
            {ROW1_LEFT.map((k) => (
              <KeyButton
                key={k.id}
                keyDef={k}
                shiftActive={state.shiftActive}
                alphaActive={state.alphaActive}
                onPress={handleKeyPress}
              />
            ))}
          </div>

          <div className="top-slot top-slot--dpad">
            <DPad onDirection={handleDirection} />
          </div>

          <div className="top-slot top-slot--r1r">
            {ROW1_RIGHT.map((k) => (
              <KeyButton
                key={k.id}
                keyDef={k}
                shiftActive={state.shiftActive}
                alphaActive={state.alphaActive}
                onPress={handleKeyPress}
              />
            ))}
          </div>

          <div className="top-slot top-slot--r2l">
            {ROW2_LEFT.map((k) => (
              <KeyButton
                key={k.id}
                keyDef={k}
                shiftActive={state.shiftActive}
                alphaActive={state.alphaActive}
                onPress={handleKeyPress}
              />
            ))}
          </div>

          <div className="top-slot top-slot--r2r">
            {ROW2_RIGHT.map((k) => (
              <KeyButton
                key={k.id}
                keyDef={k}
                shiftActive={state.shiftActive}
                alphaActive={state.alphaActive}
                onPress={handleKeyPress}
              />
            ))}
          </div>
        </div>

        <div className="keypad-zone-fn">
          {[ROW3_KEYS, ROW4_KEYS, ROW5_KEYS].map((row, rowIdx) => (
            <div key={rowIdx} className="keypad-row keypad-row--6">
              {row.map((k) => (
                <KeyButton
                  key={k.id}
                  keyDef={k}
                  shiftActive={state.shiftActive}
                  alphaActive={state.alphaActive}
                  onPress={handleKeyPress}
                />
              ))}
            </div>
          ))}
        </div>

        <div className="keypad-zone-num">
          {[ROW6_KEYS, ROW7_KEYS, ROW8_KEYS, ROW9_KEYS].map((row, rowIdx) => (
            <div key={rowIdx} className="keypad-row keypad-row--5">
              {row.map((k) => (
                <KeyButton
                  key={k.id}
                  keyDef={k}
                  shiftActive={state.shiftActive}
                  alphaActive={state.alphaActive}
                  onPress={handleKeyPress}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
