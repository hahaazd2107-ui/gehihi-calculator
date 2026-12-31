import { useCallback, useRef, useState } from 'react';
import {
  Box,
  Calculator as CalcIcon,
  LineChart,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
} from 'lucide-react';
import { nextPointLabel } from './canvas2d/geometryMath';
import type { CanvasScene, GeoPoint, GraphFunction, PlotRequest } from './canvas2d/types';
import { buildSolidPreset } from './canvas3d/geometry3d';
import type { Scene3D } from './canvas3d/types';
import { Calculator } from './components/Calculator/Calculator';
import { CanvasBoard } from './components/Canvas2D/CanvasBoard';
import { Canvas3DBoard } from './components/Canvas3D/Canvas3DBoard';
import { ResizeDivider } from './components/ResizeDivider';
import { useContainerWidth } from './hooks/useContainerWidth';
import { useTheme } from './hooks/useTheme';
import { loadFromStorage, saveToStorage, useUndoableStorage } from './hooks/useUndoableStorage';
import type { AngleUnit, CompactTab } from './types/calculator';
import './App.css';

const DEFAULT_EXPANDED_RATIO = 40; // 40% Casio – 60% Canvas
const DEFAULT_MEDIUM_RATIO = 46;
const MIN_RATIO = 28;
const MAX_RATIO = 65;

const ANGLE_STORAGE_KEY = 'gehihi-angle-unit-v1';
const SCENE_2D_STORAGE_KEY = 'gehihi-canvas-scene-v1';
const SCENE_3D_STORAGE_KEY = 'gehihi-scene-3d-v1';
const GRAPH_COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];

const EMPTY_SCENE_2D: CanvasScene = {
  functions: [],
  points: [],
  objects: [],
};

function createStarterScene3D(): Scene3D {
  const { solid, points, edges } = buildSolidPreset('pyramid4');
  return {
    solids: [solid],
    points,
    edges,
    planes: [],
    lines: [],
    spheres: [],
  };
}

const DEFAULT_SCENE_3D: Scene3D = createStarterScene3D();

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function App() {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const { theme, toggleTheme } = useTheme();
  const { layoutMode } = useContainerWidth(shellRef);

  const [compactTab, setCompactTab] = useState<CompactTab>('calculator');
  const [canvasDim, setCanvasDim] = useState<'2d' | '3d'>('2d');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [splitRatio, setSplitRatio] = useState<number>(DEFAULT_EXPANDED_RATIO);
  const [isDragging, setIsDragging] = useState(false);

  const [angleUnit, setAngleUnitState] = useState<AngleUnit>(() =>
    loadFromStorage<AngleUnit>(ANGLE_STORAGE_KEY, 'D')
  );

  const setAngleUnit = useCallback((u: AngleUnit) => {
    setAngleUnitState(u);
    saveToStorage(ANGLE_STORAGE_KEY, u);
  }, []);

  const {
    value: scene2D,
    set: setScene2D,
    undo: undoScene2D,
    redo: redoScene2D,
    canUndo: canUndo2D,
    canRedo: canRedo2D,
  } = useUndoableStorage<CanvasScene>(SCENE_2D_STORAGE_KEY, EMPTY_SCENE_2D);

  const {
    value: scene3D,
    set: setScene3D,
    undo: undoScene3D,
    redo: redoScene3D,
    canUndo: canUndo3D,
    canRedo: canRedo3D,
  } = useUndoableStorage<Scene3D>(SCENE_3D_STORAGE_KEY, DEFAULT_SCENE_3D);

  const [focusTrigger, setFocusTrigger] = useState<{
    centerX: number;
    centerY: number;
    scale?: number;
    nonce: number;
  } | null>(null);

  const handleResize = useCallback((clientX: number) => {
    const el = workspaceRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(MAX_RATIO, Math.max(MIN_RATIO, pct));
    setSplitRatio(clamped);
  }, []);

  /** 1-tap bridge: push y = f(x), g(x), and/or coordinate points A(x, y) from Casio straight to Canvas 2D */
  const handlePlotToCanvas = useCallback(
    (req: PlotRequest) => {
      setScene2D((prev) => {
        const nextFunctions: GraphFunction[] = [...prev.functions];
        if (req.functions) {
          for (const item of req.functions) {
            const expr = item.expression.trim();
            if (!expr) continue;
            const existingIdx = nextFunctions.findIndex(
              (f) => f.expression.replace(/\s+/g, '') === expr.replace(/\s+/g, '')
            );
            if (existingIdx >= 0) {
              nextFunctions[existingIdx] = { ...nextFunctions[existingIdx], visible: true };
            } else {
              nextFunctions.push({
                id: makeId('fn'),
                expression: expr,
                label: item.label ?? `y = ${expr}`,
                color: GRAPH_COLORS[nextFunctions.length % GRAPH_COLORS.length],
                visible: true,
                showAsymptotes: true,
              });
            }
          }
        }

        const nextPoints: GeoPoint[] = [...prev.points];
        if (req.points) {
          for (const pt of req.points) {
            if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
            const dup = nextPoints.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 1e-4);
            if (!dup) {
              nextPoints.push({
                id: makeId('pt'),
                name: pt.name ?? nextPointLabel(nextPoints),
                x: pt.x,
                y: pt.y,
                color: '#0ea5e9',
              });
            }
          }
        }

        return {
          ...prev,
          functions: nextFunctions,
          points: nextPoints,
        };
      });

      if (req.focusView) {
        setFocusTrigger({ ...req.focusView, nonce: Date.now() });
      } else if (req.points && req.points.length === 1 && (!req.functions || req.functions.length === 0)) {
        setFocusTrigger({
          centerX: req.points[0].x,
          centerY: req.points[0].y,
          nonce: Date.now(),
        });
      }

      setCanvasDim('2d');
      if (layoutMode === 'compact') {
        setCompactTab('canvas');
      }
    },
    [setScene2D, layoutMode]
  );

  const effectiveRatio =
    layoutMode === 'medium'
      ? Math.min(58, Math.max(36, splitRatio === DEFAULT_EXPANDED_RATIO ? DEFAULT_MEDIUM_RATIO : splitRatio))
      : splitRatio;

  const isCompact = layoutMode === 'compact';
  const isMedium = layoutMode === 'medium';

  return (
    <div ref={shellRef} className={`app-shell layout-${layoutMode}${isDragging ? ' is-dragging' : ''}`}>
      {/* Slim adaptive top bar */}
      <header className="app-topbar">
        <div className="topbar-left">
          <h1 className="app-title">Gehihi Calculator</h1>

          {isMedium && (
            <button
              type="button"
              id="btn-toggle-drawer"
              className="topbar-chip"
              onClick={() => setDrawerOpen((v) => !v)}
              aria-expanded={drawerOpen}
              title={drawerOpen ? 'Thu gọn máy tính' : 'Mở ngăn kéo máy tính'}
            >
              {drawerOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
              <span>{drawerOpen ? 'Thu gọn' : 'Mở máy tính'}</span>
            </button>
          )}
        </div>

        {/* Compact (< 550dp): Quick tabs at the top */}
        {isCompact && (
          <nav className="compact-tabs" aria-label="Chuyển nhanh giao diện">
            <button
              type="button"
              id="tab-calculator"
              className={`compact-tab${compactTab === 'calculator' ? ' is-active' : ''}`}
              aria-pressed={compactTab === 'calculator'}
              onClick={() => setCompactTab('calculator')}
            >
              <CalcIcon size={14} />
              <span>Máy tính</span>
            </button>
            <button
              type="button"
              id="tab-canvas"
              className={`compact-tab${compactTab === 'canvas' ? ' is-active' : ''}`}
              aria-pressed={compactTab === 'canvas'}
              onClick={() => setCompactTab('canvas')}
            >
              <LineChart size={14} />
              <span>Đồ thị 2D/3D</span>
            </button>
          </nav>
        )}

        <div className="topbar-right">
          <span className="mode-pill" aria-hidden="true">
            {layoutMode === 'compact' ? 'Nhỏ gọn' : layoutMode === 'medium' ? 'Cửa sổ vừa' : 'Đầy đủ'}
          </span>
          <button
            type="button"
            id="btn-toggle-theme"
            className="icon-toggle-btn"
            aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </header>

      {/* Main Workspace — panes stay mounted so resizing never loses state */}
      <main
        ref={workspaceRef}
        className={`app-workspace${isMedium && !drawerOpen ? ' is-drawer-collapsed' : ''}`}
      >
        <div
          className={`pane pane-calculator${
            isCompact && compactTab !== 'calculator' ? ' is-hidden' : ''
          }${isMedium && !drawerOpen ? ' is-collapsed' : ''}`}
          style={!isCompact && !(isMedium && !drawerOpen) ? { flexBasis: `${effectiveRatio}%` } : undefined}
        >
          <Calculator
            angleUnit={angleUnit}
            onAngleUnitChange={setAngleUnit}
            onPlotToCanvas={handlePlotToCanvas}
          />
        </div>

        {!isCompact && !(isMedium && !drawerOpen) && (
          <ResizeDivider onResize={handleResize} onDragStateChange={setIsDragging} />
        )}

        <div
          className={`pane pane-canvas${
            isCompact && compactTab !== 'canvas' ? ' is-hidden' : ''
          }`}
        >
          {/* Floating Segmented Switcher: [2D Oxy] | [3D Oxyz] */}
          <div className="dim-switcher" role="tablist" aria-label="Chuyển đổi bảng vẽ 2D và 3D">
            <button
              type="button"
              id="btn-mode-2d"
              role="tab"
              aria-selected={canvasDim === '2d'}
              className={`dim-tab${canvasDim === '2d' ? ' is-active' : ''}`}
              onClick={() => setCanvasDim('2d')}
            >
              <LineChart size={13} />
              <span>2D Oxy</span>
            </button>
            <button
              type="button"
              id="btn-mode-3d"
              role="tab"
              aria-selected={canvasDim === '3d'}
              className={`dim-tab${canvasDim === '3d' ? ' is-active' : ''}`}
              onClick={() => setCanvasDim('3d')}
            >
              <Box size={13} />
              <span>3D Oxyz</span>
            </button>
          </div>

          {canvasDim === '2d' ? (
            <CanvasBoard
              theme={theme}
              angleUnit="R"
              scene={scene2D}
              onChangeScene={setScene2D}
              onUndo={undoScene2D}
              onRedo={redoScene2D}
              canUndo={canUndo2D}
              canRedo={canRedo2D}
              externalFocusTrigger={focusTrigger}
            />
          ) : (
            <Canvas3DBoard
              theme={theme}
              scene={scene3D}
              onChangeScene={setScene3D}
              onUndo={undoScene3D}
              onRedo={redoScene3D}
              canUndo={canUndo3D}
              canRedo={canRedo3D}
            />
          )}
        </div>
      </main>
    </div>
  );
}
