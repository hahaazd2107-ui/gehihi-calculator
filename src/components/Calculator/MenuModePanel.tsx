import { useState } from 'react';
import { LineChart } from 'lucide-react';
import type { PlotRequest } from '../../canvas2d/types';
import type {
  BaseNBinaryOp,
  BaseNRadix,
  InequalityOperator,
  MathEngine,
  RatioForm,
} from '../../engine';
import { formatDecimalDisplay } from '../../engine';
import type { CalculatorState } from '../../types/calculator';

interface MenuModePanelProps {
  modeCode: string;
  engine: MathEngine;
  calcState: CalculatorState;
  onChangeBaseNRadix: (radix: BaseNRadix) => void;
  onPlotToCanvas: (req: PlotRequest) => void;
}

/**
 * Interactive Casio fx-580VN X LCD workspace for Menu modes 3..C.
 * Compact, scrollable inside the LCD bezel so the 9-row keypad NEVER overflows.
 */
export function MenuModePanel({
  modeCode,
  engine,
  calcState,
  onChangeBaseNRadix,
  onPlotToCanvas,
}: MenuModePanelProps) {
  switch (modeCode) {
    case '3':
      return (
        <BaseNPanel
          engine={engine}
          radix={calcState.baseNRadix}
          onChangeRadix={onChangeBaseNRadix}
        />
      );
    case '4':
      return <MatrixPanel engine={engine} />;
    case '5':
      return <VectorPanel engine={engine} />;
    case '6':
      return <StatsPanel engine={engine} onPlotToCanvas={onPlotToCanvas} />;
    case '7':
      return <DistributionPanel engine={engine} />;
    case '8':
      return <TablePanel engine={engine} onPlotToCanvas={onPlotToCanvas} />;
    case '9':
      return <EquationPanel engine={engine} onPlotToCanvas={onPlotToCanvas} />;
    case 'A':
      return <InequalityPanel engine={engine} onPlotToCanvas={onPlotToCanvas} />;
    case 'B':
      return <VerifyPanel engine={engine} />;
    case 'C':
      return <RatioPanel engine={engine} />;
    default:
      return null;
  }
}

/* ---------------- MENU 3: BASE-N (DEC / HEX / BIN / OCT) ---------------- */
function BaseNPanel({
  engine,
  radix,
  onChangeRadix,
}: {
  engine: MathEngine;
  radix: BaseNRadix;
  onChangeRadix: (r: BaseNRadix) => void;
}) {
  const [valA, setValA] = useState('255');
  const [valB, setValB] = useState('15');
  const [op, setOp] = useState<BaseNBinaryOp | 'CONV' | 'NOT' | 'NEG'>('CONV');

  let outputText = '';
  let allBases: Record<BaseNRadix, string> | null = null;
  let errorText = '';

  try {
    const a = engine.baseN.parse(valA || '0', radix);
    let res = a;
    if (op === 'NOT') res = engine.baseN.unary(a, 'NOT');
    else if (op === 'NEG') res = engine.baseN.unary(a, 'NEG');
    else if (op !== 'CONV') {
      const b = engine.baseN.parse(valB || '0', radix);
      res = engine.baseN.binary(a, b, op);
    }
    allBases = {
      DEC: engine.baseN.format(res, 'DEC'),
      HEX: engine.baseN.format(res, 'HEX'),
      BIN: engine.baseN.format(res, 'BIN'),
      OCT: engine.baseN.format(res, 'OCT'),
    };
    outputText = `${radix}: ${allBases[radix]}`;
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  return (
    <div className="lcd-panel" id="lcd-panel-basen">
      <div className="lcd-panel-row">
        {(['DEC', 'HEX', 'BIN', 'OCT'] as BaseNRadix[]).map((r) => (
          <button
            key={r}
            type="button"
            className={`lcd-mini-btn${radix === r ? ' is-selected' : ''}`}
            onClick={() => onChangeRadix(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <div className="lcd-panel-row">
        <input
          className="lcd-input"
          value={valA}
          onChange={(e) => setValA(e.target.value)}
          aria-label="Giá trị A"
          placeholder="Số A"
        />
        <select
          className="lcd-select"
          value={op}
          onChange={(e) => setOp(e.target.value as typeof op)}
          aria-label="Phép toán hệ cơ số"
        >
          <option value="CONV">Đổi cơ số</option>
          <option value="ADD">+</option>
          <option value="SUB">-</option>
          <option value="MUL">×</option>
          <option value="DIV">÷</option>
          <option value="AND">AND</option>
          <option value="OR">OR</option>
          <option value="XOR">XOR</option>
          <option value="XNOR">XNOR</option>
          <option value="NOT">NOT</option>
          <option value="NEG">NEG</option>
        </select>
        {op !== 'CONV' && op !== 'NOT' && op !== 'NEG' && (
          <input
            className="lcd-input"
            value={valB}
            onChange={(e) => setValB(e.target.value)}
            aria-label="Giá trị B"
            placeholder="Số B"
          />
        )}
      </div>
      {errorText ? (
        <div className="lcd-panel-err">{errorText}</div>
      ) : (
        allBases && (
          <div className="lcd-basen-grid">
            <span>
              <b>DEC</b> {allBases.DEC}
            </span>
            <span>
              <b>HEX</b> {allBases.HEX}
            </span>
            <span>
              <b>OCT</b> {allBases.OCT}
            </span>
            <span className="lcd-basen-bin" title={outputText}>
              <b>BIN</b> {allBases.BIN}
            </span>
          </div>
        )
      )}
    </div>
  );
}

/* ---------------- MENU 4: MATRIX (Exact Fraction BigInt) ---------------- */
function MatrixPanel({ engine }: { engine: MathEngine }) {
  const [size, setSize] = useState<2 | 3>(2);
  const [matA, setMatA] = useState<string[][]>([
    ['4', '7', '2'],
    ['3', '6', '1'],
    ['2', '5', '3'],
  ]);
  const [action, setAction] = useState<'det' | 'inv' | 'trans' | 'sq'>('det');

  const subA = matA.slice(0, size).map((row) => row.slice(0, size));

  let resultLines: string[] = [];
  let errorText = '';
  try {
    if (action === 'det') {
      const d = engine.matrix.determinant(subA);
      const rk = engine.matrix.rank(subA);
      const tr = engine.matrix.trace(subA);
      resultLines = [`det(A) = ${d.toString()}`, `rank = ${rk} | tr = ${tr.toString()}`];
    } else if (action === 'inv') {
      const inv = engine.matrix.inverse(subA);
      resultLines = inv.map((r) => `[ ${r.map((c) => c.toString()).join(', ')} ]`);
    } else if (action === 'trans') {
      const tr = engine.matrix.transpose(subA);
      resultLines = tr.map((r) => `[ ${r.map((c) => c.toString()).join(', ')} ]`);
    } else {
      const sq = engine.matrix.power(subA, 2);
      resultLines = sq.map((r) => `[ ${r.map((c) => c.toString()).join(', ')} ]`);
    }
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  const updateCell = (r: number, c: number, val: string) => {
    setMatA((prev) => prev.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? val : cell)) : row)));
  };

  return (
    <div className="lcd-panel" id="lcd-panel-matrix">
      <div className="lcd-panel-row">
        <button
          type="button"
          className={`lcd-mini-btn${size === 2 ? ' is-selected' : ''}`}
          onClick={() => setSize(2)}
        >
          2×2
        </button>
        <button
          type="button"
          className={`lcd-mini-btn${size === 3 ? ' is-selected' : ''}`}
          onClick={() => setSize(3)}
        >
          3×3
        </button>
        {(['det', 'inv', 'trans', 'sq'] as const).map((a) => (
          <button
            key={a}
            type="button"
            className={`lcd-mini-btn${action === a ? ' is-selected' : ''}`}
            onClick={() => setAction(a)}
          >
            {a === 'det' ? 'det' : a === 'inv' ? 'A⁻¹' : a === 'trans' ? 'Aᵀ' : 'A²'}
          </button>
        ))}
      </div>
      <div className="lcd-matrix-wrap">
        <div
          className="lcd-matrix-grid"
          style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
        >
          {subA.map((row, r) =>
            row.map((val, c) => (
              <input
                key={`${r}-${c}`}
                className="lcd-input lcd-input--cell"
                value={val}
                onChange={(e) => updateCell(r, c, e.target.value)}
                aria-label={`MatA hàng ${r + 1} cột ${c + 1}`}
              />
            ))
          )}
        </div>
        <div className="lcd-panel-out">
          {errorText ? (
            <span className="lcd-panel-err">{errorText}</span>
          ) : (
            resultLines.map((line, i) => <div key={i}>{line}</div>)
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- MENU 5: VECTOR 2D / 3D ---------------- */
function VectorPanel({ engine }: { engine: MathEngine }) {
  const [dim, setDim] = useState<2 | 3>(3);
  const [a, setA] = useState(['1', '2', '3']);
  const [b, setB] = useState(['4', '-5', '6']);

  let summary = '';
  let crossStr = '';
  let errorText = '';
  try {
    const va = a.slice(0, dim);
    const vb = b.slice(0, dim);
    const dot = engine.vector.dot(va, vb);
    const normA = engine.vector.norm(va);
    const angle = engine.vector.angle(va, vb);
    summary = `A·B=${formatDecimalDisplay(dot)} | |A|=${formatDecimalDisplay(normA)} | ∠=${formatDecimalDisplay(angle)}`;
    const cr = engine.vector.cross(va, vb);
    crossStr = `A×B = (${cr.map((d) => formatDecimalDisplay(d)).join(', ')})`;
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  return (
    <div className="lcd-panel" id="lcd-panel-vector">
      <div className="lcd-panel-row">
        <button type="button" className={`lcd-mini-btn${dim === 2 ? ' is-selected' : ''}`} onClick={() => setDim(2)}>
          2D
        </button>
        <button type="button" className={`lcd-mini-btn${dim === 3 ? ' is-selected' : ''}`} onClick={() => setDim(3)}>
          3D
        </button>
        <span className="lcd-micro-tag">A:</span>
        {a.slice(0, dim).map((v, i) => (
          <input
            key={`a${i}`}
            className="lcd-input lcd-input--cell"
            value={v}
            onChange={(e) => setA((prev) => prev.map((x, idx) => (idx === i ? e.target.value : x)))}
          />
        ))}
      </div>
      <div className="lcd-panel-row">
        <span className="lcd-micro-tag">B:</span>
        {b.slice(0, dim).map((v, i) => (
          <input
            key={`b${i}`}
            className="lcd-input lcd-input--cell"
            value={v}
            onChange={(e) => setB((prev) => prev.map((x, idx) => (idx === i ? e.target.value : x)))}
          />
        ))}
      </div>
      {errorText ? (
        <div className="lcd-panel-err">{errorText}</div>
      ) : (
        <div className="lcd-panel-out">
          <div>{summary}</div>
          <div>{crossStr}</div>
        </div>
      )}
    </div>
  );
}

/* ---------------- MENU 6: STATISTICS (1-Var & 2-Var Regression) ---------------- */
function StatsPanel({
  engine,
  onPlotToCanvas,
}: {
  engine: MathEngine;
  onPlotToCanvas: (req: PlotRequest) => void;
}) {
  const [sub, setSub] = useState<'1var' | '2var'>('1var');
  const [xText, setXText] = useState('2, 4, 4, 4, 5, 5, 7, 9');
  const [yText, setYText] = useState('5, 8, 11, 14');

  let outLines: string[] = [];
  let regPlotExpr: string | null = null;
  let errorText = '';

  try {
    const xs = xText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sub === '1var') {
      const r = engine.statistics.oneVar(xs);
      outLines = [
        `n=${formatDecimalDisplay(r.n)} | x̄=${formatDecimalDisplay(r.mean)} | Med=${formatDecimalDisplay(r.median)}`,
        `σx=${formatDecimalDisplay(r.popStdDev)} | sx=${r.sampleStdDev ? formatDecimalDisplay(r.sampleStdDev) : '—'} | Q1=${formatDecimalDisplay(r.q1)} Q3=${formatDecimalDisplay(r.q3)}`,
      ];
    } else {
      const x2 = xText
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 4);
      const ys = yText
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const len = Math.min(x2.length, ys.length);
      const r = engine.statistics.twoVar(x2.slice(0, len), ys.slice(0, len));
      if (r.regression) {
        const aS = formatDecimalDisplay(r.regression.a);
        const bS = formatDecimalDisplay(r.regression.b);
        regPlotExpr = `${aS} + ${bS}*x`;
        outLines = [
          `y = ${aS} + ${bS}x | r = ${formatDecimalDisplay(r.regression.r)}`,
          `x̄=${formatDecimalDisplay(r.meanX)} | ȳ=${formatDecimalDisplay(r.meanY)}`,
        ];
      }
    }
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  return (
    <div className="lcd-panel" id="lcd-panel-stats">
      <div className="lcd-panel-row">
        <button
          type="button"
          className={`lcd-mini-btn${sub === '1var' ? ' is-selected' : ''}`}
          onClick={() => {
            setSub('1var');
            setXText('2, 4, 4, 4, 5, 5, 7, 9');
          }}
        >
          1 biến
        </button>
        <button
          type="button"
          className={`lcd-mini-btn${sub === '2var' ? ' is-selected' : ''}`}
          onClick={() => {
            setSub('2var');
            setXText('1, 2, 3, 4');
            setYText('5, 8, 11, 14');
          }}
        >
          Hồi quy y=a+bx
        </button>
        {regPlotExpr && (
          <button
            type="button"
            className="lcd-plot-btn"
            onClick={() => onPlotToCanvas({ functions: [{ expression: regPlotExpr!, label: 'Hồi quy' }] })}
          >
            <LineChart size={11} />
            <span>Vẽ</span>
          </button>
        )}
      </div>
      <div className="lcd-panel-row">
        <span className="lcd-micro-tag">X:</span>
        <input className="lcd-input" value={xText} onChange={(e) => setXText(e.target.value)} />
        {sub === '2var' && (
          <>
            <span className="lcd-micro-tag">Y:</span>
            <input className="lcd-input" value={yText} onChange={(e) => setYText(e.target.value)} />
          </>
        )}
      </div>
      {errorText ? (
        <div className="lcd-panel-err">{errorText}</div>
      ) : (
        <div className="lcd-panel-out">
          {outLines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- MENU 7: DISTRIBUTIONS ---------------- */
function DistributionPanel({ engine }: { engine: MathEngine }) {
  const [dist, setDist] = useState<'normCD' | 'normPD' | 'invNorm' | 'binomPD' | 'poisPD'>('normCD');
  const [p1, setP1] = useState('-1');
  const [p2, setP2] = useState('1');
  const [p3, setP3] = useState('1');
  const [p4, setP4] = useState('0');

  let out = '';
  let errorText = '';
  try {
    if (dist === 'normCD') {
      const v = engine.distribution.normalCD(p1, p2, p3, p4);
      out = `P(${p1} ≤ X ≤ ${p2}) = ${formatDecimalDisplay(v)}`;
    } else if (dist === 'normPD') {
      const v = engine.distribution.normalPD(p1, p2, p3);
      out = `f(${p1}) = ${formatDecimalDisplay(v)}`;
    } else if (dist === 'invNorm') {
      const v = engine.distribution.inverseNormal(p1, p2, p3);
      out = `x = ${formatDecimalDisplay(v)}`;
    } else if (dist === 'binomPD') {
      const v = engine.distribution.binomialPD(Number(p1), Number(p2), p3);
      const cd = engine.distribution.binomialCD(Number(p1), Number(p2), p3);
      out = `PD=${formatDecimalDisplay(v)} | CD=${formatDecimalDisplay(cd)}`;
    } else {
      const v = engine.distribution.poissonPD(Number(p1), p2);
      const cd = engine.distribution.poissonCD(Number(p1), p2);
      out = `PD=${formatDecimalDisplay(v)} | CD=${formatDecimalDisplay(cd)}`;
    }
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  return (
    <div className="lcd-panel" id="lcd-panel-dist">
      <div className="lcd-panel-row">
        <select
          className="lcd-select"
          value={dist}
          onChange={(e) => {
            const next = e.target.value as typeof dist;
            setDist(next);
            if (next === 'normCD') {
              setP1('-1');
              setP2('1');
              setP3('1');
              setP4('0');
            } else if (next === 'invNorm') {
              setP1('0.975');
              setP2('1');
              setP3('0');
            } else if (next === 'binomPD') {
              setP1('2');
              setP2('4');
              setP3('0.5');
            } else if (next === 'poisPD') {
              setP1('2');
              setP2('3');
            } else {
              setP1('0');
              setP2('1');
              setP3('0');
            }
          }}
        >
          <option value="normCD">Chuẩn CD</option>
          <option value="normPD">Chuẩn PD</option>
          <option value="invNorm">Chuẩn ngược</option>
          <option value="binomPD">Nhị thức</option>
          <option value="poisPD">Poisson</option>
        </select>
        <input className="lcd-input lcd-input--cell" value={p1} onChange={(e) => setP1(e.target.value)} title="Tham số 1" />
        <input className="lcd-input lcd-input--cell" value={p2} onChange={(e) => setP2(e.target.value)} title="Tham số 2" />
        {dist !== 'poisPD' && (
          <input className="lcd-input lcd-input--cell" value={p3} onChange={(e) => setP3(e.target.value)} title="Tham số 3" />
        )}
        {dist === 'normCD' && (
          <input className="lcd-input lcd-input--cell" value={p4} onChange={(e) => setP4(e.target.value)} title="μ" />
        )}
      </div>
      {errorText ? <div className="lcd-panel-err">{errorText}</div> : <div className="lcd-panel-out">{out}</div>}
    </div>
  );
}

/* ---------------- MENU 8: TABLE f(x), g(x) + 1-Tap Plot Bridge ---------------- */
function TablePanel({
  engine,
  onPlotToCanvas,
}: {
  engine: MathEngine;
  onPlotToCanvas: (req: PlotRequest) => void;
}) {
  const [fx, setFx] = useState('x^3 - 3x + 1');
  const [gx, setGx] = useState('x + 1');
  const [start, setStart] = useState('-2');
  const [end, setEnd] = useState('2');
  const [step, setStep] = useState('1');

  let rows: ReturnType<MathEngine['table']> = [];
  let errorText = '';
  try {
    rows = engine.table({
      fxExpr: fx,
      gxExpr: gx.trim() || undefined,
      start,
      end,
      step,
      maxRows: 40,
    });
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  const handlePlotNow = () => {
    const funcs: Array<{ expression: string; label?: string }> = [];
    if (fx.trim()) funcs.push({ expression: fx.trim(), label: `f(x) = ${fx.trim()}` });
    if (gx.trim()) funcs.push({ expression: gx.trim(), label: `g(x) = ${gx.trim()}` });
    if (funcs.length > 0) {
      onPlotToCanvas({ functions: funcs });
    }
  };

  return (
    <div className="lcd-panel" id="lcd-panel-table">
      <div className="lcd-panel-row">
        <span className="lcd-micro-tag">f(x)=</span>
        <input className="lcd-input" value={fx} onChange={(e) => setFx(e.target.value)} aria-label="Hàm f(x)" />
        <span className="lcd-micro-tag">g(x)=</span>
        <input className="lcd-input" value={gx} onChange={(e) => setGx(e.target.value)} aria-label="Hàm g(x)" />
        <button
          type="button"
          id="btn-table-plot-now"
          className="lcd-plot-btn"
          onClick={handlePlotNow}
          title="Đẩy f(x), g(x) sang Canvas 2D"
        >
          <LineChart size={11} />
          <span>Vẽ đồ thị ngay</span>
        </button>
      </div>
      <div className="lcd-panel-row">
        <span className="lcd-micro-tag">Từ</span>
        <input className="lcd-input lcd-input--cell" value={start} onChange={(e) => setStart(e.target.value)} />
        <span className="lcd-micro-tag">Đến</span>
        <input className="lcd-input lcd-input--cell" value={end} onChange={(e) => setEnd(e.target.value)} />
        <span className="lcd-micro-tag">Bước</span>
        <input className="lcd-input lcd-input--cell" value={step} onChange={(e) => setStep(e.target.value)} />
      </div>
      {errorText ? (
        <div className="lcd-panel-err">{errorText}</div>
      ) : (
        <div className="lcd-table-scroll">
          <table className="lcd-table">
            <thead>
              <tr>
                <th>x</th>
                <th>f(x)</th>
                {gx.trim() && <th>g(x)</th>}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 12).map((row, idx) => (
                <tr key={idx}>
                  <td>{formatDecimalDisplay(row.x)}</td>
                  <td>{row.fx !== null ? formatDecimalDisplay(row.fx) : 'ERR'}</td>
                  {gx.trim() && <td>{row.gx != null ? formatDecimalDisplay(row.gx) : 'ERR'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ---------------- MENU 9: LINEAR SYSTEMS (2-4) & POLYNOMIALS (2-4) ---------------- */
function EquationPanel({
  engine,
  onPlotToCanvas,
}: {
  engine: MathEngine;
  onPlotToCanvas: (req: PlotRequest) => void;
}) {
  const [tab, setTab] = useState<'poly' | 'sys'>('poly');
  const [deg, setDeg] = useState<2 | 3 | 4>(3);
  const [polyCoeffs, setPolyCoeffs] = useState(['1', '-6', '11', '-6', '0']);

  const [sysN, setSysN] = useState<2 | 3>(2);
  const [sysMat, setSysMat] = useState([
    ['2', '1', '-1', '5'],
    ['1', '-1', '2', '1'],
    ['3', '2', '1', '4'],
  ]);

  let lines: string[] = [];
  let polyExprToPlot: string | null = null;
  let polyExtremaPts: Array<{ x: number; y: number; name?: string }> = [];
  let errorText = '';

  try {
    if (tab === 'poly') {
      const c = polyCoeffs;
      const sol =
        deg === 2
          ? engine.polynomial.quadratic(c[0], c[1], c[2])
          : deg === 3
            ? engine.polynomial.cubic(c[0], c[1], c[2], c[3])
            : engine.polynomial.quartic(c[0], c[1], c[2], c[3], c[4]);

      lines = [
        sol.roots.map((r, i) => `x${i + 1}=${r.format()}`).join(' ; '),
        ...sol.extrema.map(
          (ex) =>
            `${ex.kind === 'max' ? 'CĐ' : 'CT'}(${formatDecimalDisplay(ex.x)}, ${formatDecimalDisplay(ex.y)})`
        ),
      ];
      polyExprToPlot =
        deg === 2
          ? `(${c[0]})*x^2 + (${c[1]})*x + (${c[2]})`
          : deg === 3
            ? `(${c[0]})*x^3 + (${c[1]})*x^2 + (${c[2]})*x + (${c[3]})`
            : `(${c[0]})*x^4 + (${c[1]})*x^3 + (${c[2]})*x^2 + (${c[3]})*x + (${c[4]})`;
      polyExtremaPts = sol.extrema.map((ex, i) => ({
        x: ex.x.toNumber(),
        y: ex.y.toNumber(),
        name: ex.kind === 'max' ? `CĐ${i + 1}` : `CT${i + 1}`,
      }));
    } else {
      const A = sysMat.slice(0, sysN).map((r) => r.slice(0, sysN));
      const b = sysMat.slice(0, sysN).map((r) => r[sysN]);
      const sol = engine.solveLinearSystem(A, b);
      if (sol.status === 'no_solution') lines = ['Vô nghiệm'];
      else if (sol.status === 'infinite') lines = ['Vô số nghiệm'];
      else {
        const names = ['x', 'y', 'z', 'w'];
        lines = [
          sol.exact!.map((f, i) => `${names[i]} = ${f.toString()}`).join(' ; '),
        ];
      }
    }
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  return (
    <div className="lcd-panel" id="lcd-panel-equation">
      <div className="lcd-panel-row">
        <button type="button" className={`lcd-mini-btn${tab === 'poly' ? ' is-selected' : ''}`} onClick={() => setTab('poly')}>
          Đa thức
        </button>
        <button type="button" className={`lcd-mini-btn${tab === 'sys' ? ' is-selected' : ''}`} onClick={() => setTab('sys')}>
          Hệ PT
        </button>
        {tab === 'poly' ? (
          <>
            {([2, 3, 4] as const).map((d) => (
              <button
                key={d}
                type="button"
                className={`lcd-mini-btn${deg === d ? ' is-selected' : ''}`}
                onClick={() => {
                  setDeg(d);
                  if (d === 2) setPolyCoeffs(['1', '-5', '6', '0', '0']);
                  if (d === 3) setPolyCoeffs(['1', '-6', '11', '-6', '0']);
                  if (d === 4) setPolyCoeffs(['1', '-8', '15', '4', '-20']);
                }}
              >
                Bậc {d}
              </button>
            ))}
            {polyExprToPlot && (
              <button
                type="button"
                className="lcd-plot-btn"
                onClick={() =>
                  onPlotToCanvas({
                    functions: [{ expression: polyExprToPlot!, label: `P(x) bậc ${deg}` }],
                    points: polyExtremaPts,
                  })
                }
              >
                <LineChart size={11} />
                <span>Vẽ</span>
              </button>
            )}
          </>
        ) : (
          ([2, 3] as const).map((n) => (
            <button key={n} type="button" className={`lcd-mini-btn${sysN === n ? ' is-selected' : ''}`} onClick={() => setSysN(n)}>
              {n} ẩn
            </button>
          ))
        )}
      </div>

      {tab === 'poly' ? (
        <div className="lcd-panel-row">
          {polyCoeffs.slice(0, deg + 1).map((val, idx) => (
            <input
              key={idx}
              className="lcd-input lcd-input--cell"
              value={val}
              title={`Hệ số bậc ${deg - idx}`}
              onChange={(e) =>
                setPolyCoeffs((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))
              }
            />
          ))}
        </div>
      ) : (
        <div
          className="lcd-matrix-grid"
          style={{ gridTemplateColumns: `repeat(${sysN + 1}, minmax(0, 1fr))` }}
        >
          {sysMat.slice(0, sysN).map((row, r) =>
            row.slice(0, sysN + 1).map((cell, c) => (
              <input
                key={`${r}-${c}`}
                className="lcd-input lcd-input--cell"
                value={cell}
                onChange={(e) =>
                  setSysMat((prev) =>
                    prev.map((rw, ri) =>
                      ri === r ? rw.map((v, ci) => (ci === c ? e.target.value : v)) : rw
                    )
                  )
                }
              />
            ))
          )}
        </div>
      )}

      {errorText ? (
        <div className="lcd-panel-err">{errorText}</div>
      ) : (
        <div className="lcd-panel-out">
          {lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- MENU A: POLYNOMIAL INEQUALITIES ---------------- */
function InequalityPanel({
  engine,
  onPlotToCanvas,
}: {
  engine: MathEngine;
  onPlotToCanvas: (req: PlotRequest) => void;
}) {
  const [coeffs, setCoeffs] = useState(['1', '-5', '6']);
  const [op, setOp] = useState<InequalityOperator>('>');

  let out = '';
  let errorText = '';
  try {
    const sol = engine.solveInequality(coeffs, op);
    out = sol.text;
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  return (
    <div className="lcd-panel" id="lcd-panel-ineq">
      <div className="lcd-panel-row">
        {coeffs.map((c, idx) => (
          <input
            key={idx}
            className="lcd-input lcd-input--cell"
            value={c}
            onChange={(e) => setCoeffs((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))}
          />
        ))}
        <select className="lcd-select" value={op} onChange={(e) => setOp(e.target.value as InequalityOperator)}>
          <option value=">">&gt; 0</option>
          <option value="<">&lt; 0</option>
          <option value=">=">≥ 0</option>
          <option value="<=">≤ 0</option>
        </select>
        <button
          type="button"
          className="lcd-plot-btn"
          onClick={() =>
            onPlotToCanvas({
              functions: [{ expression: `(${coeffs[0]})*x^2 + (${coeffs[1]})*x + (${coeffs[2]})`, label: 'BPT' }],
            })
          }
        >
          <LineChart size={11} />
          <span>Vẽ</span>
        </button>
      </div>
      {errorText ? <div className="lcd-panel-err">{errorText}</div> : <div className="lcd-panel-out">{out}</div>}
    </div>
  );
}

/* ---------------- MENU B: VERIFY (Đúng / Sai) ---------------- */
function VerifyPanel({ engine }: { engine: MathEngine }) {
  const [stmt, setStmt] = useState('sin(30°) = 0.5');

  let out = '';
  let errorText = '';
  try {
    const res = engine.verify(stmt);
    out = `${res.labelVi}  (${formatDecimalDisplay(res.leftValue)} ${res.operator} ${formatDecimalDisplay(res.rightValue)})`;
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Syntax ERROR';
  }

  return (
    <div className="lcd-panel" id="lcd-panel-verify">
      <div className="lcd-panel-row">
        <input
          className="lcd-input"
          value={stmt}
          onChange={(e) => setStmt(e.target.value)}
          placeholder="VD: 0.1 + 0.2 = 0.3"
        />
      </div>
      {errorText ? <div className="lcd-panel-err">{errorText}</div> : <div className="lcd-panel-out">{out}</div>}
    </div>
  );
}

/* ---------------- MENU C: RATIO (Tỉ lệ thức) ---------------- */
function RatioPanel({ engine }: { engine: MathEngine }) {
  const [form, setForm] = useState<RatioForm>('A:B=X:D');
  const [a, setA] = useState('3');
  const [b, setB] = useState('4');
  const [third, setThird] = useState('10');

  let out = '';
  let errorText = '';
  try {
    const res = engine.solveRatio(form, a, b, third);
    out = `X = ${res.text} (≈ ${formatDecimalDisplay(res.decimal)})`;
  } catch (e) {
    errorText = e instanceof Error ? e.message : 'Math ERROR';
  }

  return (
    <div className="lcd-panel" id="lcd-panel-ratio">
      <div className="lcd-panel-row">
        <select className="lcd-select" value={form} onChange={(e) => setForm(e.target.value as RatioForm)}>
          <option value="A:B=X:D">A:B = X:D</option>
          <option value="A:B=C:X">A:B = C:X</option>
        </select>
        <input className="lcd-input lcd-input--cell" value={a} onChange={(e) => setA(e.target.value)} title="A" />
        <input className="lcd-input lcd-input--cell" value={b} onChange={(e) => setB(e.target.value)} title="B" />
        <input
          className="lcd-input lcd-input--cell"
          value={third}
          onChange={(e) => setThird(e.target.value)}
          title={form === 'A:B=X:D' ? 'D' : 'C'}
        />
      </div>
      {errorText ? <div className="lcd-panel-err">{errorText}</div> : <div className="lcd-panel-out">{out}</div>}
    </div>
  );
}
