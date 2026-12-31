import { useMemo } from 'react';
import katex from 'katex';
import { LineChart } from 'lucide-react';
import type { PlotRequest } from '../../canvas2d/types';
import type { BaseNRadix, DisplayFormatMode, MathEngine } from '../../engine';
import { MENU_ITEMS } from '../../data/menuItems';
import type { AngleUnit, CalculatorState, HistoryEntry, MenuItem } from '../../types/calculator';
import { MenuModePanel } from './MenuModePanel';
import './LcdDisplay.css';

interface LcdDisplayProps {
  state: CalculatorState;
  engine: MathEngine;
  history: HistoryEntry[];
  onSelectMenuItem: (index: number) => void;
  onToggleAngle: () => void;
  onSetAngleUnit: (u: AngleUnit) => void;
  onSetDisplayFormat: (m: DisplayFormatMode) => void;
  onToggleComplexDisplay: () => void;
  onChangeBaseNRadix: (r: BaseNRadix) => void;
  onInsertSnippet: (snippet: string) => void;
  onCloseOverlay: () => void;
  onPlotToCanvas: (req: PlotRequest) => void;
  canPlotCurrentExpr: boolean;
  onPlotCurrentExpr: () => void;
}

/**
 * Rich MathIO converter turning Casio input string into crisp KaTeX LaTeX:
 * Handles fractions (a/b), √(...), ³√(...), ∫(expr, a, b), d/dx(expr, x0), ∑(expr, a, b), powers.
 */
function toMathIOLatex(expr: string): string | null {
  if (!expr) return null;
  let tex = expr;

  // Integral ∫(body, a, b) -> \int_{a}^{b} body\,dx
  tex = tex.replace(
    /∫\(([^,()]+(?:\([^()]*\)[^,()]*)*),\s*([^,()]+),\s*([^()]+)\)/g,
    '\\int_{$2}^{$3} $1\\,dx'
  );
  // Derivative d/dx(body, x0) -> \left.\frac{d}{dx}\left(body\right)\right|_{x=x0}
  tex = tex.replace(
    /d\/dx\(([^,()]+(?:\([^()]*\)[^,()]*)*),\s*([^()]+)\)/g,
    '\\left.\\frac{d}{dx}\\left($1\\right)\\right|_{x=$2}'
  );
  // Summation ∑(body, a, b) -> \sum_{x=a}^{b} body
  tex = tex.replace(
    /∑\(([^,()]+(?:\([^()]*\)[^,()]*)*),\s*([^,()]+),\s*([^()]+)\)/g,
    '\\sum_{x=$2}^{$3} $1'
  );
  // Product ∏(body, a, b) -> \prod_{x=a}^{b} body
  tex = tex.replace(
    /∏\(([^,()]+(?:\([^()]*\)[^,()]*)*),\s*([^,()]+),\s*([^()]+)\)/g,
    '\\prod_{x=$2}^{$3} $1'
  );

  // Cube root & square root with parentheses
  tex = tex.replace(/³√\(([^()]+)\)/g, '\\sqrt[3]{$1}');
  tex = tex.replace(/√\(([^()]+)\)/g, '\\sqrt{$1}');
  tex = tex.replace(/³√(\d+(?:\.\d+)?|[a-zA-Z])/g, '\\sqrt[3]{$1}');
  tex = tex.replace(/√(\d+(?:\.\d+)?|[a-zA-Z])/g, '\\sqrt{$1}');

  // Simple parenthesized or atomic fractions a/b -> \frac{a}{b}
  tex = tex.replace(
    /(\([^()]+\)|\d+(?:\.\d+)?|[a-zA-Zπ]+)\s*\/\s*(\([^()]+\)|\d+(?:\.\d+)?|[a-zA-Zπ]+)/g,
    (_m, num: string, den: string) => {
      const cleanNum = num.startsWith('(') && num.endsWith(')') ? num.slice(1, -1) : num;
      const cleanDen = den.startsWith('(') && den.endsWith(')') ? den.slice(1, -1) : den;
      return `\\frac{${cleanNum}}{${cleanDen}}`;
    }
  );

  // log_base(x)
  tex = tex.replace(/log_(\w+)\(([^()]+)\)/g, '\\log_{$1}($2)');

  tex = tex
    .replace(/×/g, '\\times ')
    .replace(/÷R/g, '\\;\\div R\\;')
    .replace(/÷/g, '\\div ')
    .replace(/π/g, '\\pi ')
    .replace(/∑/g, '\\sum ')
    .replace(/∏/g, '\\prod ')
    .replace(/∫/g, '\\int ')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(/⇔/g, '\\Leftrightarrow ')
    .replace(/∠/g, '\\angle ')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁻¹/g, '^{-1}')
    .replace(/□/g, '\\square ')
    .replace(/■/g, '\\blacksquare ')
    .replace(/°/g, '^{\\circ}');

  if (/\^(\s|$)/.test(tex)) return null;
  return tex;
}

function renderKatexSafe(latex: string | null): string | null {
  if (!latex) return null;
  try {
    return katex.renderToString(latex, {
      throwOnError: true,
      displayMode: false,
      strict: 'ignore',
    });
  } catch {
    return null;
  }
}

const CONST_ITEMS = [
  { label: 'c (ánh sáng)', value: '299792458' },
  { label: 'g (trọng trường)', value: '9.80665' },
  { label: 'h (Planck)', value: '6.62607015e-34' },
  { label: 'Nₐ (Avogadro)', value: '6.02214076e23' },
  { label: 'R (khí lý tưởng)', value: '8.314462618' },
  { label: 'e (điện tích)', value: '1.602176634e-19' },
];

const CONV_ITEMS = [
  { label: 'in → cm (×2.54)', value: '×2.54' },
  { label: 'km/h → m/s (÷3.6)', value: '÷3.6' },
  { label: 'rad → deg (×180/π)', value: '×180/π' },
  { label: 'deg → rad (×π/180)', value: '×π/180' },
  { label: 'atm → Pa (×101325)', value: '×101325' },
  { label: 'cal → J (×4.184)', value: '×4.184' },
];

const OPTN_ITEMS = [
  { label: '∫(f,a,b)', value: '∫(sin(x), 0, π)' },
  { label: 'd/dx(f,x0)', value: 'd/dx(x^3, 2)' },
  { label: '∑(f,a,b)', value: '∑(x, 1, 10)' },
  { label: 'FACT(', value: 'FACT(' },
  { label: 'GCD(', value: 'GCD(' },
  { label: 'LCM(', value: 'LCM(' },
  { label: 'Conjg(', value: 'Conjg(' },
  { label: 'Arg(', value: 'Arg(' },
];

function MenuGlyph({ iconKey }: { iconKey: MenuItem['iconKey'] }) {
  switch (iconKey) {
    case 'calc':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <path d="M5 8h6M8 5v6M13 8h6M5 16h6M13 15l6 4M19 15l-6 4" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'complex':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <text x="12" y="17" textAnchor="middle" fontSize="16" fontStyle="italic" fontWeight="700" fill="currentColor">i</text>
          <path d="M5 19h14" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" />
        </svg>
      );
    case 'basen':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <text x="12" y="11" textAnchor="middle" fontSize="8" fontWeight="700" fill="currentColor">1010</text>
          <text x="12" y="19" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor">HEX</text>
        </svg>
      );
    case 'matrix':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <path d="M7 5H4v14h3M17 5h3v14h-3" stroke="currentColor" strokeWidth="1.8" fill="none" />
          <circle cx="9.5" cy="9" r="1.4" fill="currentColor" />
          <circle cx="14.5" cy="9" r="1.4" fill="currentColor" />
          <circle cx="9.5" cy="15" r="1.4" fill="currentColor" />
          <circle cx="14.5" cy="15" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'vector':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <path d="M5 17L18 7M13 7h5v5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'stats':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <rect x="4" y="12" width="3.5" height="7" fill="currentColor" />
          <rect x="10.2" y="7" width="3.5" height="12" fill="currentColor" />
          <rect x="16.5" y="10" width="3.5" height="9" fill="currentColor" />
        </svg>
      );
    case 'dist':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <path d="M3 18c3 0 5-12 9-12s6 12 9 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
          <path d="M3 19h18" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
    case 'table':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <rect x="4" y="5" width="16" height="14" rx="1" stroke="currentColor" strokeWidth="1.6" fill="none" />
          <path d="M4 10h16M11 5v14" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'eq':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <text x="12" y="16" textAnchor="middle" fontSize="11" fontStyle="italic" fontWeight="700" fill="currentColor">xy=0</text>
        </svg>
      );
    case 'ineq':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <text x="12" y="16" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">a&gt;b</text>
        </svg>
      );
    case 'verify':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'ratio':
      return (
        <svg viewBox="0 0 24 24" className="lcd-menu-glyph" aria-hidden="true">
          <text x="12" y="16" textAnchor="middle" fontSize="11" fontWeight="700" fill="currentColor">a:b</text>
        </svg>
      );
  }
}

export function LcdDisplay({
  state,
  engine,
  history,
  onSelectMenuItem,
  onToggleAngle,
  onSetAngleUnit,
  onSetDisplayFormat,
  onToggleComplexDisplay,
  onChangeBaseNRadix,
  onInsertSnippet,
  onCloseOverlay,
  onPlotToCanvas,
  canPlotCurrentExpr,
  onPlotCurrentExpr,
}: LcdDisplayProps) {
  const renderedExprKatex = useMemo(
    () => renderKatexSafe(toMathIOLatex(state.expression)),
    [state.expression]
  );

  // Determine active result string & KaTeX based on S<=>D mode
  const resultPresentation = useMemo(() => {
    const r = state.lastResult;
    if (!r) return null;
    if (state.sdMode === 'mixed' && r.exact?.mixedLatex && r.exact.mixedText) {
      return {
        text: r.exact.mixedText,
        html: renderKatexSafe(r.exact.mixedLatex),
      };
    }
    if (state.sdMode === 'decimal') {
      return {
        text: r.sdAlternateText,
        html: renderKatexSafe(r.sdAlternateLatex),
      };
    }
    return {
      text: r.displayText,
      html: renderKatexSafe(r.displayLatex),
    };
  }, [state.lastResult, state.sdMode]);

  const activeMenuItem = MENU_ITEMS.find((item) => item.code === state.activeModeCode) ?? MENU_ITEMS[0];
  const selectedMenuItem = MENU_ITEMS[state.selectedMenuIndex] ?? MENU_ITEMS[0];
  const isSpecialPanelMode =
    !state.menuOpen &&
    state.overlay === 'none' &&
    state.activeModeCode !== '1' &&
    state.activeModeCode !== '2';

  return (
    <div className="lcd-bezel">
      <div className={`lcd-screen${state.powerOff ? ' is-off' : ''}`}>
        {/* Top status bar with ALL required indicators */}
        <div className="lcd-status-bar" aria-label="Thanh trạng thái máy tính">
          <div className="lcd-status-group">
            <span className={`lcd-flag${state.shiftActive ? ' is-boxed' : ''}`}>S</span>
            <span className={`lcd-flag${state.alphaActive ? ' is-boxed' : ''}`}>A</span>
            <span className={`lcd-flag${state.memoryActive ? ' is-on' : ''}`}>M</span>
            <span className={`lcd-flag${state.mathIO ? ' is-on' : ''}`} title="MathIO">√</span>
            <button
              type="button"
              id="lcd-flag-angle"
              className="lcd-flag lcd-flag-btn is-boxed"
              title="Đổi đơn vị góc D / R / G"
              onClick={onToggleAngle}
            >
              {state.angleUnit}
            </button>
            <span className={`lcd-flag${state.displayFormat === 'FIX' ? ' is-on' : ''}`}>FIX</span>
            <span className={`lcd-flag${state.displayFormat === 'SCI' ? ' is-on' : ''}`}>SCI</span>
            <span className={`lcd-flag${state.complexMode || state.activeModeCode === '2' ? ' is-on' : ''}`}>i</span>
            <span className={`lcd-flag${state.polarMode || state.complexDisplay === 'polar' ? ' is-on' : ''}`}>∠</span>
            {state.pendingAction !== 'none' && (
              <span className="lcd-flag is-boxed">
                {state.pendingAction === 'sto' ? 'STO' : 'RCL'}
              </span>
            )}
          </div>
          <div className="lcd-scroll-arrows" aria-hidden="true">
            <span className={state.cursorPos > 0 ? 'is-on' : ''}>◀</span>
            <span className={state.menuOpen || history.length > 0 ? 'is-on' : ''}>▲</span>
            <span className={state.menuOpen || state.historyCursor >= 0 ? 'is-on' : ''}>▼</span>
            <span className={state.cursorPos < state.expression.length ? 'is-on' : ''}>▶</span>
          </div>
        </div>

        {/* Main LCD content */}
        {state.powerOff ? (
          <div className="lcd-off-hint">Nhấn ON để bật</div>
        ) : state.menuOpen ? (
          <div className="lcd-menu-view" role="grid" aria-label="Menu chức năng Casio fx-580VN X">
            <div className="lcd-menu-grid">
              {MENU_ITEMS.map((item, idx) => {
                const selected = idx === state.selectedMenuIndex;
                return (
                  <button
                    key={item.code}
                    type="button"
                    id={`menu-item-${item.code}`}
                    className={`lcd-menu-tile${selected ? ' is-selected' : ''}`}
                    title={item.title}
                    onClick={() => onSelectMenuItem(idx)}
                  >
                    <span className="lcd-menu-code">{item.code}</span>
                    <MenuGlyph iconKey={item.iconKey} />
                    <span className="lcd-menu-short">{item.shortLabel}</span>
                  </button>
                );
              })}
            </div>
            <div className="lcd-menu-caption" aria-live="polite">
              {selectedMenuItem.title}
            </div>
          </div>
        ) : state.overlay !== 'none' ? (
          <div className="lcd-overlay-box">
            <div className="lcd-overlay-head">
              <span>
                {state.overlay === 'setup'
                  ? 'CÀI ĐẶT (SETUP)'
                  : state.overlay === 'optn'
                    ? 'TÙY CHỌN (OPTN)'
                    : state.overlay === 'const'
                      ? 'HẰNG SỐ (CONST)'
                      : 'ĐỔI ĐƠN VỊ (CONV)'}
              </span>
              <button type="button" className="lcd-mini-btn" onClick={onCloseOverlay}>
                Đóng
              </button>
            </div>
            {state.overlay === 'setup' ? (
              <div className="lcd-setup-rows">
                <div className="lcd-panel-row">
                  <span className="lcd-micro-tag">Góc:</span>
                  {(['D', 'R', 'G'] as AngleUnit[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      className={`lcd-mini-btn${state.angleUnit === u ? ' is-selected' : ''}`}
                      onClick={() => onSetAngleUnit(u)}
                    >
                      {u === 'D' ? 'Độ (D)' : u === 'R' ? 'Rad (R)' : 'Grad (G)'}
                    </button>
                  ))}
                </div>
                <div className="lcd-panel-row">
                  <span className="lcd-micro-tag">Số:</span>
                  {(['NORM1', 'FIX', 'SCI'] as DisplayFormatMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`lcd-mini-btn${state.displayFormat === m ? ' is-selected' : ''}`}
                      onClick={() => onSetDisplayFormat(m)}
                    >
                      {m}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`lcd-mini-btn${state.complexDisplay === 'polar' ? ' is-selected' : ''}`}
                    onClick={onToggleComplexDisplay}
                  >
                    {state.complexDisplay === 'polar' ? 'r∠θ' : 'a+bi'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="lcd-chip-grid">
                {(state.overlay === 'optn'
                  ? OPTN_ITEMS
                  : state.overlay === 'const'
                    ? CONST_ITEMS
                    : CONV_ITEMS
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    className="lcd-mini-btn"
                    onClick={() => onInsertSnippet(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : isSpecialPanelMode ? (
          <div className="lcd-special-wrap">
            <div className="lcd-mode-bar">
              <span className="lcd-mode-hint">{activeMenuItem.title}</span>
              <button
                type="button"
                className="lcd-mini-btn"
                onClick={() => onSelectMenuItem(0)}
                title="Quay lại Tính thường"
              >
                Tính thường
              </button>
            </div>
            <MenuModePanel
              modeCode={state.activeModeCode}
              engine={engine}
              calcState={state}
              onChangeBaseNRadix={onChangeBaseNRadix}
              onPlotToCanvas={onPlotToCanvas}
            />
          </div>
        ) : (
          <div className="lcd-math-area">
            <div className="lcd-mode-bar">
              <span className="lcd-mode-hint">
                {activeMenuItem.title}
                {state.statusMessage ? ` • ${state.statusMessage}` : ''}
              </span>
              {canPlotCurrentExpr && (
                <button
                  type="button"
                  id="btn-calc-plot-now"
                  className="lcd-plot-btn"
                  onClick={onPlotCurrentExpr}
                  title="Đẩy hàm số hoặc tọa độ sang Canvas 2D"
                >
                  <LineChart size={11} />
                  <span>Vẽ đồ thị ngay</span>
                </button>
              )}
            </div>

            <div className="lcd-expression-line" id="lcd-expression-display" aria-live="polite">
              {!state.expression ? (
                <span className="lcd-cursor" aria-hidden="true" />
              ) : renderedExprKatex && state.cursorPos === state.expression.length ? (
                <span className="lcd-katex-wrap">
                  <span dangerouslySetInnerHTML={{ __html: renderedExprKatex }} />
                  <span className="lcd-cursor" aria-hidden="true" />
                </span>
              ) : (
                <span className="lcd-raw-wrap">
                  <span>{state.expression.slice(0, state.cursorPos)}</span>
                  <span className="lcd-cursor" aria-hidden="true" />
                  <span>{state.expression.slice(state.cursorPos)}</span>
                </span>
              )}
            </div>

            <div
              className={`lcd-result-line${state.isError ? ' is-error' : ''}`}
              id="lcd-result-display"
              aria-live="polite"
            >
              {state.isError ? (
                <span>{state.statusMessage}</span>
              ) : resultPresentation ? (
                resultPresentation.html ? (
                  <span
                    className="lcd-result-katex"
                    dangerouslySetInnerHTML={{ __html: resultPresentation.html }}
                  />
                ) : (
                  <span>{resultPresentation.text}</span>
                )
              ) : state.statusMessage ? (
                <span className="lcd-result-status">{state.statusMessage}</span>
              ) : (
                <span className="lcd-result-placeholder">MathIO • Sẵn sàng</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
