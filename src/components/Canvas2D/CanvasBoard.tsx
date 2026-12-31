import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  FormEvent,
  PointerEvent as ReactPointerEvent,
  WheelEvent as ReactWheelEvent,
} from 'react';
import {
  Circle,
  Compass,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  FunctionSquare,
  Grid3x3,
  Hand,
  MoreHorizontal,
  PenTool,
  Plus,
  Redo2,
  Ruler,
  Shapes,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  angleBetweenTwoLines,
  computeAngleBisector,
  computeCircleTangents,
  computePerpBisector,
  describeLineEquation,
  dist2D,
  distancePointToLine,
  measureAngleDeg,
  nextPointLabel,
  recognizeSmartShape,
} from '../../canvas2d/geometryMath';
import type { CompiledRealFn } from '../../canvas2d/graphMath';
import {
  compileGraphFunction,
  computeGraphFeaturePoints,
  detectAsymptotes,
  formatCoordNum,
} from '../../canvas2d/graphMath';
import type {
  CanvasDisplayOptions,
  CanvasScene,
  CanvasTool,
  FeaturePoint,
  GeoObject,
  GeoPoint,
  GraphFunction,
  OxyQuickCalcResult,
  WorldPoint,
} from '../../canvas2d/types';
import type { AngleUnit, ThemeMode } from '../../types/calculator';
import './CanvasBoard.css';

interface CanvasBoardProps {
  theme: ThemeMode;
  angleUnit: AngleUnit;
  scene: CanvasScene;
  onChangeScene: (updater: CanvasScene | ((prev: CanvasScene) => CanvasScene)) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  externalFocusTrigger?: { centerX: number; centerY: number; scale?: number; nonce: number } | null;
}

interface ViewTransform {
  centerX: number;
  centerY: number;
  /** Single shared scale (CSS px per math unit) enforcing strict 1:1 Ox:Oy ratio */
  scale: number;
}

interface HoverReadout {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  label: string;
  color: string;
  isFeature: boolean;
}

const DEFAULT_VIEW: ViewTransform = {
  centerX: 0,
  centerY: 0,
  scale: 48,
};

const GRAPH_COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];

const CANVAS_PALETTE: Record<
  ThemeMode,
  {
    bg: string;
    minor: string;
    major: string;
    axis: string;
    label: string;
    geoStroke: string;
    geoAccent: string;
    pointFill: string;
    badgeInk: string;
  }
> = {
  dark: {
    bg: '#151920',
    minor: 'rgba(255, 255, 255, 0.048)',
    major: 'rgba(255, 255, 255, 0.12)',
    axis: 'rgba(232, 239, 248, 0.72)',
    label: 'rgba(210, 220, 232, 0.78)',
    geoStroke: '#60a5fa',
    geoAccent: '#f59e0b',
    pointFill: '#38bdf8',
    badgeInk: '#eef2f6',
  },
  light: {
    bg: '#fbfcfe',
    minor: 'rgba(30, 50, 80, 0.055)',
    major: 'rgba(30, 50, 80, 0.12)',
    axis: 'rgba(28, 39, 54, 0.8)',
    label: 'rgba(45, 58, 76, 0.8)',
    geoStroke: '#1d4ed8',
    geoAccent: '#d97706',
    pointFill: '#0284c7',
    badgeInk: '#161d26',
  },
};

const MIN_SCALE = 8;
const MAX_SCALE = 360;

const GEO_TOOLS: Array<{ id: CanvasTool; label: string; hint: string }> = [
  { id: 'point', label: 'Điểm', hint: 'Chạm để đặt điểm A, B, C...' },
  { id: 'segment', label: 'Đoạn thẳng', hint: 'Chọn 2 điểm' },
  { id: 'line', label: 'Đường thẳng', hint: 'Chọn 2 điểm' },
  { id: 'ray', label: 'Tia', hint: 'Chọn gốc rồi chọn điểm qua' },
  { id: 'circle', label: 'Đường tròn', hint: 'Chọn tâm rồi chọn điểm trên đường tròn' },
  { id: 'triangle', label: 'Tam giác', hint: 'Chọn 3 đỉnh A, B, C' },
  { id: 'angle', label: 'Góc', hint: 'Chọn điểm 1 → đỉnh → điểm 3' },
  { id: 'perpBisector', label: 'Trung trực', hint: 'Chọn 2 đầu đoạn thẳng' },
  { id: 'angleBisector', label: 'Phân giác', hint: 'Chọn điểm 1 → đỉnh → điểm 3' },
  { id: 'tangent', label: 'Tiếp tuyến', hint: 'Chọn đường tròn rồi chọn điểm' },
  { id: 'eraser', label: 'Tẩy xóa', hint: 'Chạm vào điểm/hình để xóa' },
];

function computeNiceStep(scale: number): number {
  const targetSpacing = 68;
  const raw = targetSpacing / scale;
  const exp = Math.floor(Math.log10(raw));
  const pow = 10 ** exp;
  const frac = raw / pow;
  if (frac <= 1.2) return 1 * pow;
  if (frac <= 2.5) return 2 * pow;
  if (frac <= 5.5) return 5 * pow;
  return 10 * pow;
}

function formatTick(value: number): string {
  if (Math.abs(value) < 1e-9) return '0';
  const abs = Math.abs(value);
  if (abs >= 10000 || (abs > 0 && abs < 0.001)) return value.toExponential(1);
  return Number(value.toPrecision(6)).toString();
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function CanvasBoard({
  theme,
  angleUnit,
  scene,
  onChangeScene,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  externalFocusTrigger,
}: CanvasBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const toolbarWrapRef = useRef<HTMLDivElement | null>(null);

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<ViewTransform>(DEFAULT_VIEW);
  const [tool, setTool] = useState<CanvasTool>('pan');
  const [activePopover, setActivePopover] = useState<'none' | 'geo' | 'more'>('none');
  const [fxDrawerOpen, setFxDrawerOpen] = useState(false);
  const [oxyPanelOpen, setOxyPanelOpen] = useState(false);
  const [newExprInput, setNewExprInput] = useState('');
  const [toastMsg, setToastMsg] = useState<string>('');
  const [hoverInfo, setHoverInfo] = useState<HoverReadout | null>(null);

  // Pending selections for multi-click geometry tools
  const [pendingPointIds, setPendingPointIds] = useState<string[]>([]);
  const [pendingCircleId, setPendingCircleId] = useState<string | null>(null);

  // Oxy Quick Calculator state
  const [oxyMode, setOxyMode] = useState<'lineEq' | 'distPtLine' | 'angleLines'>('lineEq');
  const [oxyP1, setOxyP1] = useState('');
  const [oxyP2, setOxyP2] = useState('');
  const [oxyP3, setOxyP3] = useState('');
  const [oxyP4, setOxyP4] = useState('');

  // Display options
  const [opts, setOpts] = useState<CanvasDisplayOptions>({
    showGrid: true,
    showSubGrid: true,
    showAxisLabels: true,
    showPointNames: true,
    showSideLengths: true,
    showAngleMeasures: true,
    showAsymptotes: true,
    snapToGrid: true,
  });

  // Active pointers for pan / pinch-zoom / smart-pen freehand
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [liveStroke, setLiveStroke] = useState<WorldPoint[]>([]);
  const liveStrokeRef = useRef<WorldPoint[]>([]);

  const isNarrowToolbar = size.width > 0 && size.width < 460;

  // Apply external focus requests (e.g. when Casio pushes a point or curve)
  useEffect(() => {
    if (!externalFocusTrigger) return;
    setView((prev) => ({
      centerX: externalFocusTrigger.centerX,
      centerY: externalFocusTrigger.centerY,
      scale: externalFocusTrigger.scale ?? prev.scale,
    }));
  }, [externalFocusTrigger]);

  // Brief toast helper
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(''), 2400);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Clear pending construction picks when switching tools
  const selectTool = useCallback((next: CanvasTool) => {
    setTool(next);
    setPendingPointIds([]);
    setPendingCircleId(null);
    setActivePopover('none');
    if (next === 'oxyCalc') {
      setOxyPanelOpen(true);
    }
  }, []);

  // Keyboard shortcuts Ctrl+Z / Ctrl+Y
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) onRedo();
        else onUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        onRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onUndo, onRedo]);

  // Observe container dimensions strictly without distorting 1:1 scale
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = (w: number, h: number) => {
      setSize((prev) =>
        Math.abs(prev.width - w) < 0.5 && Math.abs(prev.height - h) < 0.5
          ? prev
          : { width: w, height: h }
      );
    };
    const rect = el.getBoundingClientRect();
    updateSize(rect.width, rect.height);
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Close popovers on outside click
  useEffect(() => {
    if (activePopover === 'none') return;
    const onDown = (e: PointerEvent) => {
      if (toolbarWrapRef.current && !toolbarWrapRef.current.contains(e.target as Node)) {
        setActivePopover('none');
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [activePopover]);

  // Compile all visible functions via our AST compiler
  const compiledFunctions = useMemo(() => {
    const map = new Map<string, CompiledRealFn>();
    for (const fn of scene.functions) {
      if (!fn.visible) continue;
      const compiled = compileGraphFunction(fn.expression, angleUnit);
      if (compiled) map.set(fn.id, compiled);
    }
    return map;
  }, [scene.functions, angleUnit]);

  // World bounds from current size + 1:1 view
  const worldBounds = useMemo(() => {
    const w = Math.max(1, size.width);
    const h = Math.max(1, size.height);
    return {
      minX: view.centerX - w / (2 * view.scale),
      maxX: view.centerX + w / (2 * view.scale),
      minY: view.centerY - h / (2 * view.scale),
      maxY: view.centerY + h / (2 * view.scale),
    };
  }, [size, view]);

  // Smart feature points (extrema, Ox/Oy intercepts, pairwise intersections)
  const featurePoints: FeaturePoint[] = useMemo(() => {
    if (compiledFunctions.size === 0 || size.width <= 0) return [];
    return computeGraphFeaturePoints(
      scene.functions,
      compiledFunctions,
      worldBounds.minX,
      worldBounds.maxX,
      worldBounds.minY,
      worldBounds.maxY
    );
  }, [scene.functions, compiledFunctions, worldBounds, size.width]);

  // Quick Oxy calculation result
  const pointById = useMemo(() => {
    const m = new Map<string, GeoPoint>();
    for (const p of scene.points) m.set(p.id, p);
    return m;
  }, [scene.points]);

  // Auto-populate default Oxy point dropdowns when points exist
  useEffect(() => {
    if (scene.points.length >= 1 && !pointById.has(oxyP1)) setOxyP1(scene.points[0].id);
    if (scene.points.length >= 2 && !pointById.has(oxyP2)) setOxyP2(scene.points[1].id);
    if (scene.points.length >= 3 && !pointById.has(oxyP3)) setOxyP3(scene.points[2].id);
    if (scene.points.length >= 4 && !pointById.has(oxyP4)) setOxyP4(scene.points[3].id);
  }, [scene.points, pointById, oxyP1, oxyP2, oxyP3, oxyP4]);

  const oxyResult: OxyQuickCalcResult | null = useMemo(() => {
    if (!oxyPanelOpen) return null;
    const p1 = pointById.get(oxyP1);
    const p2 = pointById.get(oxyP2);
    const p3 = pointById.get(oxyP3);
    const p4 = pointById.get(oxyP4);
    if (oxyMode === 'lineEq' && p1 && p2) {
      return describeLineEquation(p1, p2);
    }
    if (oxyMode === 'distPtLine' && p1 && p2 && p3) {
      return distancePointToLine(p1, p2, p3);
    }
    if (oxyMode === 'angleLines' && p1 && p2 && p3 && p4) {
      return angleBetweenTwoLines(p1, p2, p3, p4);
    }
    return null;
  }, [oxyPanelOpen, oxyMode, oxyP1, oxyP2, oxyP3, oxyP4, pointById]);

  // Coordinate transforms (strictly SAME scale on X and Y!)
  const toScreen = useCallback(
    (wx: number, wy: number) => ({
      x: size.width / 2 + (wx - view.centerX) * view.scale,
      y: size.height / 2 - (wy - view.centerY) * view.scale,
    }),
    [size, view]
  );

  const toWorld = useCallback(
    (sx: number, sy: number): WorldPoint => ({
      x: view.centerX + (sx - size.width / 2) / view.scale,
      y: view.centerY - (sy - size.height / 2) / view.scale,
    }),
    [size, view]
  );

  // Main 60fps Canvas Renderer (requestAnimationFrame-batched)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) return;

    const rafId = window.requestAnimationFrame(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(size.width * dpr);
      canvas.height = Math.round(size.height * dpr);

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const palette = CANVAS_PALETTE[theme];
      const { width, height } = size;
      const { centerX, centerY, scale } = view;
      const { minX, maxX, minY, maxY } = worldBounds;

      const sxOf = (wx: number) => width / 2 + (wx - centerX) * scale;
      const syOf = (wy: number) => height / 2 - (wy - centerY) * scale;

      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, width, height);

      const majorStep = computeNiceStep(scale);
      const minorStep = majorStep / 5;

      // 1. Minor grid
      if (opts.showGrid && opts.showSubGrid) {
        ctx.strokeStyle = palette.minor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const startX = Math.floor(minX / minorStep) * minorStep;
        for (let x = startX; x <= maxX + minorStep * 0.5; x += minorStep) {
          const sx = Math.round(sxOf(x)) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, height);
        }
        const startY = Math.floor(minY / minorStep) * minorStep;
        for (let y = startY; y <= maxY + minorStep * 0.5; y += minorStep) {
          const sy = Math.round(syOf(y)) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
        }
        ctx.stroke();
      }

      // 2. Major grid
      if (opts.showGrid) {
        ctx.strokeStyle = palette.major;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const startX = Math.floor(minX / majorStep) * majorStep;
        for (let x = startX; x <= maxX + majorStep * 0.5; x += majorStep) {
          const sx = Math.round(sxOf(x)) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, height);
        }
        const startY = Math.floor(minY / majorStep) * majorStep;
        for (let y = startY; y <= maxY + majorStep * 0.5; y += majorStep) {
          const sy = Math.round(syOf(y)) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
        }
        ctx.stroke();
      }

      // 3. Axes Oxy
      const ox = sxOf(0);
      const oy = syOf(0);
      ctx.strokeStyle = palette.axis;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (oy >= 0 && oy <= height) {
        ctx.moveTo(0, oy);
        ctx.lineTo(width, oy);
        ctx.moveTo(width - 9, oy - 4.5);
        ctx.lineTo(width - 1.5, oy);
        ctx.lineTo(width - 9, oy + 4.5);
      }
      if (ox >= 0 && ox <= width) {
        ctx.moveTo(ox, height);
        ctx.lineTo(ox, 0);
        ctx.moveTo(ox - 4.5, 9);
        ctx.lineTo(ox, 1.5);
        ctx.lineTo(ox + 4.5, 9);
      }
      ctx.stroke();

      // 4. Axis Ticks & Labels
      if (opts.showAxisLabels) {
        ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = palette.label;
        const labelYPos = Math.min(Math.max(oy + 14, 16), height - 8);
        const labelXPos = Math.min(Math.max(ox - 7, 30), width - 8);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const startX = Math.floor(minX / majorStep) * majorStep;
        for (let x = startX; x <= maxX + majorStep * 0.5; x += majorStep) {
          if (Math.abs(x) < majorStep * 0.01) continue;
          const sx = sxOf(x);
          if (sx < 22 || sx > width - 22) continue;
          if (oy >= 0 && oy <= height) {
            ctx.strokeStyle = palette.axis;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(sx, oy - 3.5);
            ctx.lineTo(sx, oy + 3.5);
            ctx.stroke();
          }
          ctx.fillText(formatTick(x), sx, Math.min(labelYPos - 8, height - 15));
        }

        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const startY = Math.floor(minY / majorStep) * majorStep;
        for (let y = startY; y <= maxY + majorStep * 0.5; y += majorStep) {
          if (Math.abs(y) < majorStep * 0.01) continue;
          const sy = syOf(y);
          if (sy < 18 || sy > height - 18) continue;
          if (ox >= 0 && ox <= width) {
            ctx.strokeStyle = palette.axis;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(ox - 3.5, sy);
            ctx.lineTo(ox + 3.5, sy);
            ctx.stroke();
          }
          ctx.fillText(formatTick(y), labelXPos, sy);
        }

        if (ox >= 14 && ox <= width - 8 && oy >= 8 && oy <= height - 16) {
          ctx.textAlign = 'right';
          ctx.textBaseline = 'top';
          ctx.fillText('O', ox - 6, oy + 5);
        }

        ctx.font = 'italic 700 13px Georgia, "Times New Roman", serif';
        ctx.fillStyle = palette.axis;
        if (oy >= 12 && oy <= height - 12) {
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillText('x', width - 10, oy - 8);
        }
        if (ox >= 10 && ox <= width - 16) {
          ctx.textAlign = 'right';
          ctx.textBaseline = 'top';
          ctx.fillText('y', ox - 8, 8);
        }
      }

      // Helper to draw infinite line from anchor + direction vector
      const drawInfiniteLine = (anchor: WorldPoint, dir: WorldPoint, color: string, dashed = false) => {
        const span = Math.max(maxX - minX, maxY - minY) * 2.5;
        const pA = { x: anchor.x - dir.x * span, y: anchor.y - dir.y * span };
        const pB = { x: anchor.x + dir.x * span, y: anchor.y + dir.y * span };
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = dashed ? 1.5 : 2;
        if (dashed) ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(sxOf(pA.x), syOf(pA.y));
        ctx.lineTo(sxOf(pB.x), syOf(pB.y));
        ctx.stroke();
        ctx.restore();
      };

      // 5. Function Curves & Dashed Asymptotes
      const viewHeightWorld = maxY - minY;
      for (const fn of scene.functions) {
        if (!fn.visible) continue;
        const compiled = compiledFunctions.get(fn.id);
        if (!compiled) continue;

        // Asymptotes (dashed vertical + horizontal/oblique)
        const asym = opts.showAsymptotes && fn.showAsymptotes
          ? detectAsymptotes(compiled, minX, maxX, viewHeightWorld)
          : { verticals: [], obliques: [] };

        if (opts.showAsymptotes && fn.showAsymptotes) {
          ctx.save();
          ctx.strokeStyle = fn.color;
          ctx.globalAlpha = 0.52;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([6, 5]);
          for (const xv of asym.verticals) {
            const sx = sxOf(xv);
            ctx.beginPath();
            ctx.moveTo(sx, 0);
            ctx.lineTo(sx, height);
            ctx.stroke();
          }
          for (const ob of asym.obliques) {
            ctx.beginPath();
            ctx.moveTo(sxOf(minX), syOf(ob.m * minX + ob.b));
            ctx.lineTo(sxOf(maxX), syOf(ob.m * maxX + ob.b));
            ctx.stroke();
          }
          ctx.restore();
        }

        // Smooth pixel-step curve sampling with strict discontinuity breaking
        ctx.save();
        ctx.strokeStyle = fn.color;
        ctx.lineWidth = 2.3;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();

        const stepPx = 1.5;
        let drawing = false;
        let prevY = Number.NaN;
        let prevX = Number.NaN;
        const jumpCutoff = height * 1.15;

        for (let sx = 0; sx <= width + stepPx; sx += stepPx) {
          const wx = centerX + (sx - width / 2) / scale;
          const wy = compiled(wx);
          if (!Number.isFinite(wy)) {
            drawing = false;
            prevY = Number.NaN;
            continue;
          }
          const sy = syOf(wy);
          // Break curve across detected vertical asymptotes or massive vertical screen jump
          const crossedPole =
            Number.isFinite(prevX) &&
            asym.verticals.some((xv) => (prevX - xv) * (wx - xv) <= 0);
          const jumped =
            drawing &&
            (crossedPole ||
              Math.abs(sy - prevY) > jumpCutoff ||
              (sy < -height * 2 && prevY > height * 2) ||
              (sy > height * 2 && prevY < -height * 2));

          if (!drawing || jumped) {
            ctx.moveTo(sx, sy);
            drawing = true;
          } else {
            ctx.lineTo(sx, sy);
          }
          prevY = sy;
          prevX = wx;
        }
        ctx.stroke();
        ctx.restore();
      }

      // 6. Smart Feature Point Dots (extrema, Ox/Oy intercepts, graph intersections)
      for (const fp of featurePoints) {
        const s = { x: sxOf(fp.x), y: syOf(fp.y) };
        ctx.save();
        ctx.fillStyle = palette.bg;
        ctx.strokeStyle = fp.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 7. Geometry Objects
      const drawLengthBadge = (a: WorldPoint, b: WorldPoint, color: string) => {
        if (!opts.showSideLengths) return;
        const midX = sxOf((a.x + b.x) / 2);
        const midY = syOf((a.y + b.y) / 2);
        const txt = formatCoordNum(dist2D(a, b));
        ctx.save();
        ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(txt, midX, midY - 4);
        ctx.restore();
      };

      const drawAngleArc = (a: WorldPoint, b: WorldPoint, c: WorldPoint, color: string) => {
        const deg = measureAngleDeg(a, b, c);
        const sB = { x: sxOf(b.x), y: syOf(b.y) };
        const ang1 = Math.atan2(-(a.y - b.y), a.x - b.x);
        const ang2 = Math.atan2(-(c.y - b.y), c.x - b.x);
        let diff = ang2 - ang1;
        while (diff <= -Math.PI) diff += 2 * Math.PI;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        const anticlockwise = diff < 0;
        const rPx = 22;

        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = `${color}28`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sB.x, sB.y);
        ctx.arc(sB.x, sB.y, rPx, ang1, ang2, anticlockwise);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sB.x, sB.y, rPx, ang1, ang2, anticlockwise);
        ctx.stroke();

        if (opts.showAngleMeasures) {
          const midAng = ang1 + diff / 2;
          ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
          ctx.fillStyle = color;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${formatCoordNum(deg)}°`, sB.x + Math.cos(midAng) * (rPx + 14), sB.y + Math.sin(midAng) * (rPx + 14));
        }
        ctx.restore();
      };

      for (const obj of scene.objects) {
        switch (obj.kind) {
          case 'segment': {
            const p1 = pointById.get(obj.p1Id);
            const p2 = pointById.get(obj.p2Id);
            if (!p1 || !p2) break;
            ctx.save();
            ctx.strokeStyle = obj.color;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(sxOf(p1.x), syOf(p1.y));
            ctx.lineTo(sxOf(p2.x), syOf(p2.y));
            ctx.stroke();
            ctx.restore();
            drawLengthBadge(p1, p2, obj.color);
            break;
          }
          case 'line': {
            const p1 = pointById.get(obj.p1Id);
            const p2 = pointById.get(obj.p2Id);
            if (!p1 || !p2) break;
            const len = dist2D(p1, p2);
            if (len < 1e-9) break;
            drawInfiniteLine(p1, { x: (p2.x - p1.x) / len, y: (p2.y - p1.y) / len }, obj.color);
            break;
          }
          case 'ray': {
            const o = pointById.get(obj.originId);
            const th = pointById.get(obj.throughId);
            if (!o || !th) break;
            const len = dist2D(o, th);
            if (len < 1e-9) break;
            const span = Math.max(maxX - minX, maxY - minY) * 2.5;
            const far = { x: o.x + ((th.x - o.x) / len) * span, y: o.y + ((th.y - o.y) / len) * span };
            ctx.save();
            ctx.strokeStyle = obj.color;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(sxOf(o.x), syOf(o.y));
            ctx.lineTo(sxOf(far.x), syOf(far.y));
            ctx.stroke();
            ctx.restore();
            break;
          }
          case 'circle': {
            const c = pointById.get(obj.centerId);
            const e = pointById.get(obj.edgePointId);
            if (!c || !e) break;
            const rWorld = dist2D(c, e);
            ctx.save();
            ctx.strokeStyle = obj.color;
            ctx.lineWidth = 2.1;
            ctx.beginPath();
            ctx.arc(sxOf(c.x), syOf(c.y), rWorld * scale, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            if (opts.showSideLengths) {
              ctx.save();
              ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
              ctx.fillStyle = obj.color;
              ctx.fillText(`R=${formatCoordNum(rWorld)}`, sxOf(c.x) + rWorld * scale * 0.72 + 4, syOf(c.y) - 6);
              ctx.restore();
            }
            break;
          }
          case 'triangle': {
            const p1 = pointById.get(obj.p1Id);
            const p2 = pointById.get(obj.p2Id);
            const p3 = pointById.get(obj.p3Id);
            if (!p1 || !p2 || !p3) break;
            ctx.save();
            ctx.strokeStyle = obj.color;
            ctx.fillStyle = `${obj.color}18`;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(sxOf(p1.x), syOf(p1.y));
            ctx.lineTo(sxOf(p2.x), syOf(p2.y));
            ctx.lineTo(sxOf(p3.x), syOf(p3.y));
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            drawLengthBadge(p1, p2, obj.color);
            drawLengthBadge(p2, p3, obj.color);
            drawLengthBadge(p3, p1, obj.color);
            if (opts.showAngleMeasures) {
              drawAngleArc(p2, p1, p3, obj.color);
              drawAngleArc(p1, p2, p3, obj.color);
              drawAngleArc(p1, p3, p2, obj.color);
            }
            break;
          }
          case 'angle': {
            const p1 = pointById.get(obj.p1Id);
            const v = pointById.get(obj.vertexId);
            const p3 = pointById.get(obj.p3Id);
            if (!p1 || !v || !p3) break;
            ctx.save();
            ctx.strokeStyle = obj.color;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(sxOf(p1.x), syOf(p1.y));
            ctx.lineTo(sxOf(v.x), syOf(v.y));
            ctx.lineTo(sxOf(p3.x), syOf(p3.y));
            ctx.stroke();
            ctx.restore();
            drawAngleArc(p1, v, p3, obj.color);
            break;
          }
          case 'perpBisector': {
            const p1 = pointById.get(obj.p1Id);
            const p2 = pointById.get(obj.p2Id);
            if (!p1 || !p2) break;
            const pb = computePerpBisector(p1, p2);
            if (pb) drawInfiniteLine(pb.mid, pb.dir, obj.color, true);
            break;
          }
          case 'angleBisector': {
            const p1 = pointById.get(obj.p1Id);
            const v = pointById.get(obj.vertexId);
            const p3 = pointById.get(obj.p3Id);
            if (!p1 || !v || !p3) break;
            const ab = computeAngleBisector(p1, v, p3);
            if (ab) drawInfiniteLine(ab.origin, ab.dir, obj.color, true);
            break;
          }
          case 'tangent': {
            const circleObj = scene.objects.find((o) => o.id === obj.circleId && o.kind === 'circle');
            const pt = pointById.get(obj.pointId);
            if (!circleObj || circleObj.kind !== 'circle' || !pt) break;
            const c = pointById.get(circleObj.centerId);
            const e = pointById.get(circleObj.edgePointId);
            if (!c || !e) break;
            const tangents = computeCircleTangents(c, dist2D(c, e), pt);
            for (const tg of tangents) {
              drawInfiniteLine(tg.anchor, tg.dir, obj.color, true);
              // Touch point indicator
              ctx.save();
              ctx.fillStyle = obj.color;
              ctx.beginPath();
              ctx.arc(sxOf(tg.touchPoint.x), syOf(tg.touchPoint.y), 3.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
            break;
          }
          case 'freehand': {
            if (obj.stroke.length < 2) break;
            ctx.save();
            ctx.strokeStyle = obj.color;
            ctx.lineWidth = 2.2;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(sxOf(obj.stroke[0].x), syOf(obj.stroke[0].y));
            for (let i = 1; i < obj.stroke.length; i++) {
              ctx.lineTo(sxOf(obj.stroke[i].x), syOf(obj.stroke[i].y));
            }
            ctx.stroke();
            ctx.restore();
            break;
          }
        }
      }

      // 8. Oxy Quick Calc Highlight (perpendicular distance PH)
      if (oxyResult?.highlightSegment) {
        const { p1, p2 } = oxyResult.highlightSegment;
        ctx.save();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(sxOf(p1.x), syOf(p1.y));
        ctx.lineTo(sxOf(p2.x), syOf(p2.y));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(sxOf(p2.x), syOf(p2.y), 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 9. Named Geometric Points (A, B, C...)
      for (const pt of scene.points) {
        const sx = sxOf(pt.x);
        const sy = syOf(pt.y);
        const isPending = pendingPointIds.includes(pt.id);
        ctx.save();
        if (isPending) {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx, sy, 8.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = pt.color;
        ctx.strokeStyle = palette.bg;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (opts.showPointNames) {
          ctx.font = '700 12px Inter, system-ui, sans-serif';
          ctx.fillStyle = palette.badgeInk;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(
            `${pt.name}(${formatCoordNum(pt.x)}, ${formatCoordNum(pt.y)})`,
            sx + 7,
            sy - 5
          );
        }
        ctx.restore();
      }

      // 10. Live Smart Pen stroke preview
      if (liveStroke.length >= 2) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(sxOf(liveStroke[0].x), syOf(liveStroke[0].y));
        for (let i = 1; i < liveStroke.length; i++) {
          ctx.lineTo(sxOf(liveStroke[i].x), syOf(liveStroke[i].y));
        }
        ctx.stroke();
        ctx.restore();
      }

      // 11. Hover / Smart Snap Ring
      if (hoverInfo) {
        ctx.save();
        ctx.strokeStyle = hoverInfo.color;
        ctx.fillStyle = hoverInfo.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hoverInfo.screenX, hoverInfo.screenY, hoverInfo.isFeature ? 7 : 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hoverInfo.screenX, hoverInfo.screenY, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [
    size,
    view,
    theme,
    opts,
    scene,
    compiledFunctions,
    worldBounds,
    featurePoints,
    pointById,
    pendingPointIds,
    liveStroke,
    hoverInfo,
    oxyResult,
  ]);

  /* ---------------- Interaction Helpers ---------------- */

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const py = clientY !== undefined ? clientY - rect.top : rect.height / 2;

    setView((prev) => {
      const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev.scale * factor));
      const wx = prev.centerX + (px - rect.width / 2) / prev.scale;
      const wy = prev.centerY - (py - rect.height / 2) / prev.scale;
      return {
        scale: nextScale,
        centerX: wx - (px - rect.width / 2) / nextScale,
        centerY: wy + (py - rect.height / 2) / nextScale,
      };
    });
  }, []);

  const findPointNearScreen = useCallback(
    (sx: number, sy: number, maxPx = 16): GeoPoint | null => {
      let best: GeoPoint | null = null;
      let bestDist = maxPx;
      for (const p of scene.points) {
        const ps = toScreen(p.x, p.y);
        const d = Math.hypot(ps.x - sx, ps.y - sy);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      return best;
    },
    [scene.points, toScreen]
  );

  const findCircleNearScreen = useCallback(
    (sx: number, sy: number, maxPx = 16): GeoObject | null => {
      for (const obj of scene.objects) {
        if (obj.kind !== 'circle') continue;
        const c = pointById.get(obj.centerId);
        const e = pointById.get(obj.edgePointId);
        if (!c || !e) continue;
        const sc = toScreen(c.x, c.y);
        const rPx = dist2D(c, e) * view.scale;
        const distFromEdge = Math.abs(Math.hypot(sx - sc.x, sy - sc.y) - rPx);
        if (distFromEdge <= maxPx) return obj;
      }
      return null;
    },
    [scene.objects, pointById, toScreen, view.scale]
  );

  /** Create or pick a point on canvas (snapping to existing point, feature point, or half-grid) */
  const resolveOrAddPoint = useCallback(
    (sx: number, sy: number): { pointId: string; createdPoint?: GeoPoint } => {
      const existing = findPointNearScreen(sx, sy, 15);
      if (existing) return { pointId: existing.id };

      // Check feature point snap
      for (const fp of featurePoints) {
        const s = toScreen(fp.x, fp.y);
        if (Math.hypot(s.x - sx, s.y - sy) < 15) {
          const newPt: GeoPoint = {
            id: makeId('pt'),
            name: nextPointLabel(scene.points),
            x: fp.x,
            y: fp.y,
            color: CANVAS_PALETTE[theme].pointFill,
          };
          return { pointId: newPt.id, createdPoint: newPt };
        }
      }

      const w = toWorld(sx, sy);
      let x = w.x;
      let y = w.y;
      if (opts.snapToGrid) {
        const rx = Math.round(x * 2) / 2;
        const ry = Math.round(y * 2) / 2;
        if (Math.abs(x - rx) * view.scale < 10) x = rx;
        if (Math.abs(y - ry) * view.scale < 10) y = ry;
      }

      const newPt: GeoPoint = {
        id: makeId('pt'),
        name: nextPointLabel(scene.points),
        x,
        y,
        color: CANVAS_PALETTE[theme].pointFill,
      };
      return { pointId: newPt.id, createdPoint: newPt };
    },
    [findPointNearScreen, featurePoints, toScreen, scene.points, theme, toWorld, opts.snapToGrid, view.scale]
  );

  const handleGeometryTap = useCallback(
    (sx: number, sy: number) => {
      const strokeColor = CANVAS_PALETTE[theme].geoStroke;

      if (tool === 'eraser') {
        const nearPt = findPointNearScreen(sx, sy, 16);
        if (nearPt) {
          onChangeScene((prev) => ({
            ...prev,
            points: prev.points.filter((p) => p.id !== nearPt.id),
            objects: prev.objects.filter((o) => {
              if (o.kind === 'freehand' || o.kind === 'tangent') return o.kind === 'tangent' ? o.pointId !== nearPt.id : true;
              if (o.kind === 'circle') return o.centerId !== nearPt.id && o.edgePointId !== nearPt.id;
              if (o.kind === 'ray') return o.originId !== nearPt.id && o.throughId !== nearPt.id;
              if (o.kind === 'angle' || o.kind === 'angleBisector')
                return o.p1Id !== nearPt.id && o.vertexId !== nearPt.id && o.p3Id !== nearPt.id;
              if (o.kind === 'triangle')
                return o.p1Id !== nearPt.id && o.p2Id !== nearPt.id && o.p3Id !== nearPt.id;
              return o.p1Id !== nearPt.id && o.p2Id !== nearPt.id;
            }),
          }));
          showToast(`Đã xóa điểm ${nearPt.name}`);
          return;
        }
        const nearCircle = findCircleNearScreen(sx, sy, 16);
        if (nearCircle) {
          onChangeScene((prev) => ({
            ...prev,
            objects: prev.objects.filter((o) => o.id !== nearCircle.id),
          }));
          showToast('Đã xóa đường tròn');
          return;
        }
        // Erase nearest freehand stroke
        const w = toWorld(sx, sy);
        const freehandHit = scene.objects.find(
          (o) =>
            o.kind === 'freehand' &&
            o.stroke.some((pt) => Math.hypot(pt.x - w.x, pt.y - w.y) * view.scale < 16)
        );
        if (freehandHit) {
          onChangeScene((prev) => ({
            ...prev,
            objects: prev.objects.filter((o) => o.id !== freehandHit.id),
          }));
          showToast('Đã xóa nét vẽ');
        }
        return;
      }

      if (tool === 'tangent') {
        if (!pendingCircleId) {
          const hit = findCircleNearScreen(sx, sy, 20);
          if (hit) {
            setPendingCircleId(hit.id);
            showToast('Đã chọn đường tròn — chọn điểm tiếp tuyến');
          } else {
            showToast('Chạm vào viền một đường tròn trước');
          }
          return;
        }
        const { pointId, createdPoint } = resolveOrAddPoint(sx, sy);
        const newObj: GeoObject = {
          id: makeId('tan'),
          kind: 'tangent',
          circleId: pendingCircleId,
          pointId,
          color: CANVAS_PALETTE[theme].geoAccent,
        };
        onChangeScene((prev) => ({
          ...prev,
          points: createdPoint ? [...prev.points, createdPoint] : prev.points,
          objects: [...prev.objects, newObj],
        }));
        setPendingCircleId(null);
        showToast('Đã vẽ tiếp tuyến');
        return;
      }

      const { pointId, createdPoint } = resolveOrAddPoint(sx, sy);

      if (tool === 'point') {
        if (createdPoint) {
          onChangeScene((prev) => ({ ...prev, points: [...prev.points, createdPoint] }));
        }
        return;
      }

      // Add newly created point immediately so user sees it as they pick vertices
      if (createdPoint) {
        onChangeScene((prev) => ({ ...prev, points: [...prev.points, createdPoint] }));
      }

      const nextPending = [...pendingPointIds, pointId];
      const requiredCount =
        tool === 'triangle' || tool === 'angle' || tool === 'angleBisector' ? 3 : 2;

      if (nextPending.length < requiredCount) {
        setPendingPointIds(nextPending);
        return;
      }

      let newObj: GeoObject | null = null;
      if (tool === 'segment') {
        newObj = { id: makeId('seg'), kind: 'segment', p1Id: nextPending[0], p2Id: nextPending[1], color: strokeColor };
      } else if (tool === 'line') {
        newObj = { id: makeId('lin'), kind: 'line', p1Id: nextPending[0], p2Id: nextPending[1], color: strokeColor };
      } else if (tool === 'ray') {
        newObj = { id: makeId('ray'), kind: 'ray', originId: nextPending[0], throughId: nextPending[1], color: strokeColor };
      } else if (tool === 'circle') {
        newObj = { id: makeId('cir'), kind: 'circle', centerId: nextPending[0], edgePointId: nextPending[1], color: strokeColor };
      } else if (tool === 'perpBisector') {
        newObj = { id: makeId('pb'), kind: 'perpBisector', p1Id: nextPending[0], p2Id: nextPending[1], color: CANVAS_PALETTE[theme].geoAccent };
      } else if (tool === 'triangle') {
        newObj = { id: makeId('tri'), kind: 'triangle', p1Id: nextPending[0], p2Id: nextPending[1], p3Id: nextPending[2], color: strokeColor };
      } else if (tool === 'angle') {
        newObj = { id: makeId('ang'), kind: 'angle', p1Id: nextPending[0], vertexId: nextPending[1], p3Id: nextPending[2], color: CANVAS_PALETTE[theme].geoAccent };
      } else if (tool === 'angleBisector') {
        newObj = { id: makeId('ab'), kind: 'angleBisector', p1Id: nextPending[0], vertexId: nextPending[1], p3Id: nextPending[2], color: CANVAS_PALETTE[theme].geoAccent };
      }

      if (newObj) {
        onChangeScene((prev) => ({ ...prev, objects: [...prev.objects, newObj!] }));
      }
      setPendingPointIds([]);
    },
    [
      theme,
      tool,
      findPointNearScreen,
      findCircleNearScreen,
      onChangeScene,
      showToast,
      toWorld,
      scene.objects,
      view.scale,
      pendingCircleId,
      resolveOrAddPoint,
      pendingPointIds,
    ]
  );

  // Compute smart hover readout (feature points first, then curve trace)
  const updateHoverAt = useCallback(
    (sx: number, sy: number) => {
      // 1. Snap to smart feature point (extrema, Ox/Oy, intersection)
      let bestFeat: FeaturePoint | null = null;
      let bestDist = 16;
      for (const fp of featurePoints) {
        const s = toScreen(fp.x, fp.y);
        const d = Math.hypot(s.x - sx, s.y - sy);
        if (d < bestDist) {
          bestDist = d;
          bestFeat = fp;
        }
      }
      if (bestFeat) {
        const s = toScreen(bestFeat.x, bestFeat.y);
        setHoverInfo({
          screenX: s.x,
          screenY: s.y,
          worldX: bestFeat.x,
          worldY: bestFeat.y,
          label: bestFeat.label,
          color: bestFeat.color,
          isFeature: true,
        });
        return;
      }

      // 2. Trace closest curve within 14px
      const wx = view.centerX + (sx - size.width / 2) / view.scale;
      let bestCurve: HoverReadout | null = null;
      let bestCurveDist = 14;
      for (const fn of scene.functions) {
        if (!fn.visible) continue;
        const compiled = compiledFunctions.get(fn.id);
        if (!compiled) continue;
        const wy = compiled(wx);
        if (!Number.isFinite(wy)) continue;
        const syCurve = size.height / 2 - (wy - view.centerY) * view.scale;
        const d = Math.abs(syCurve - sy);
        if (d < bestCurveDist) {
          bestCurveDist = d;
          bestCurve = {
            screenX: sx,
            screenY: syCurve,
            worldX: wx,
            worldY: wy,
            label: `(${formatCoordNum(wx)}, ${formatCoordNum(wy)})`,
            color: fn.color,
            isFeature: false,
          };
        }
      }
      setHoverInfo(bestCurve);
    },
    [featurePoints, toScreen, view, size, scene.functions, compiledFunctions]
  );

  /* ---------------- Pointer & Wheel Handlers ---------------- */

  const handleWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomAt(factor, e.clientX, e.clientY);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2-finger pinch always zooms cleanly regardless of active tool
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      pinchStartDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      liveStrokeRef.current = [];
      setLiveStroke([]);
      return;
    }

    if (tool === 'smartPen') {
      const w = toWorld(sx, sy);
      liveStrokeRef.current = [w];
      setLiveStroke([w]);
      return;
    }

    if (tool !== 'pan' && tool !== 'oxyCalc') {
      handleGeometryTap(sx, sy);
      return;
    }

    setIsPanning(true);
    updateHoverAt(sx, sy);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const prevPt = pointersRef.current.get(e.pointerId);
    if (!prevPt) {
      // Passive hover: smart feature-point snapping!
      if (tool === 'pan') {
        updateHoverAt(sx, sy);
      }
      return;
    }

    const nextPt = { x: e.clientX, y: e.clientY };
    pointersRef.current.set(e.pointerId, nextPt);

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      if (pinchStartDistRef.current && pinchStartDistRef.current > 10) {
        zoomAt(dist / pinchStartDistRef.current, midX, midY);
      }
      pinchStartDistRef.current = dist;
      return;
    }

    if (tool === 'smartPen' && liveStrokeRef.current.length > 0) {
      const w = toWorld(sx, sy);
      const last = liveStrokeRef.current[liveStrokeRef.current.length - 1];
      if (Math.hypot(w.x - last.x, w.y - last.y) * view.scale > 3) {
        liveStrokeRef.current = [...liveStrokeRef.current, w];
        setLiveStroke(liveStrokeRef.current);
      }
      return;
    }

    if (tool === 'pan' || tool === 'oxyCalc') {
      const dx = nextPt.x - prevPt.x;
      const dy = nextPt.y - prevPt.y;
      setView((prev) => ({
        ...prev,
        centerX: prev.centerX - dx / prev.scale,
        centerY: prev.centerY + dy / prev.scale,
      }));
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartDistRef.current = null;
    if (pointersRef.current.size === 0) setIsPanning(false);

    if (tool === 'smartPen' && liveStrokeRef.current.length >= 3) {
      const stroke = liveStrokeRef.current;
      liveStrokeRef.current = [];
      setLiveStroke([]);

      const recognized = recognizeSmartShape(stroke, opts.snapToGrid);
      const geoColor = CANVAS_PALETTE[theme].geoStroke;
      const ptColor = CANVAS_PALETTE[theme].pointFill;

      onChangeScene((prev) => {
        const pts = [...prev.points];
        const addPt = (w: WorldPoint): GeoPoint => {
          const p: GeoPoint = { id: makeId('pt'), name: nextPointLabel(pts), x: w.x, y: w.y, color: ptColor };
          pts.push(p);
          return p;
        };

        if (recognized.kind === 'segment') {
          const p1 = addPt(recognized.p1);
          const p2 = addPt(recognized.p2);
          showToast(`Snap to Shape: Đoạn thẳng ${p1.name}${p2.name}`);
          return {
            ...prev,
            points: pts,
            objects: [...prev.objects, { id: makeId('seg'), kind: 'segment', p1Id: p1.id, p2Id: p2.id, color: geoColor }],
          };
        }
        if (recognized.kind === 'circle') {
          const c = addPt(recognized.center);
          const edge = addPt(recognized.edge);
          showToast(`Snap to Shape: Đường tròn tâm ${c.name} (R=${formatCoordNum(recognized.radius)})`);
          return {
            ...prev,
            points: pts,
            objects: [...prev.objects, { id: makeId('cir'), kind: 'circle', centerId: c.id, edgePointId: edge.id, color: geoColor }],
          };
        }
        if (recognized.kind === 'triangle') {
          const p1 = addPt(recognized.p1);
          const p2 = addPt(recognized.p2);
          const p3 = addPt(recognized.p3);
          showToast(`Snap to Shape: Tam giác ${p1.name}${p2.name}${p3.name}`);
          return {
            ...prev,
            points: pts,
            objects: [
              ...prev.objects,
              { id: makeId('tri'), kind: 'triangle', p1Id: p1.id, p2Id: p2.id, p3Id: p3.id, color: geoColor },
            ],
          };
        }
        return {
          ...prev,
          objects: [...prev.objects, { id: makeId('ink'), kind: 'freehand', stroke: recognized.stroke, color: geoColor }],
        };
      });
    } else if (tool === 'smartPen') {
      liveStrokeRef.current = [];
      setLiveStroke([]);
    }
  };

  /* ---------------- Function List Actions ---------------- */

  const handleAddFunction = (e: FormEvent) => {
    e.preventDefault();
    const expr = newExprInput.trim();
    if (!expr) return;
    const compiled = compileGraphFunction(expr, angleUnit);
    if (!compiled) {
      showToast('Biểu thức hàm số không hợp lệ');
      return;
    }
    const color = GRAPH_COLORS[scene.functions.length % GRAPH_COLORS.length];
    const nextFn: GraphFunction = {
      id: makeId('fn'),
      expression: expr,
      label: `y = ${expr}`,
      color,
      visible: true,
      showAsymptotes: true,
    };
    onChangeScene((prev) => ({ ...prev, functions: [...prev.functions, nextFn] }));
    setNewExprInput('');
  };

  const toggleFunctionVisible = (id: string) => {
    onChangeScene((prev) => ({
      ...prev,
      functions: prev.functions.map((f) => (f.id === id ? { ...f, visible: !f.visible } : f)),
    }));
  };

  const removeFunction = (id: string) => {
    onChangeScene((prev) => ({
      ...prev,
      functions: prev.functions.filter((f) => f.id !== id),
    }));
  };

  const clearCanvasObjects = () => {
    onChangeScene({ functions: [], points: [], objects: [] });
    setPendingPointIds([]);
    setPendingCircleId(null);
    showToast('Đã xóa toàn bộ bảng vẽ');
  };

  const niceStep = computeNiceStep(view.scale);
  const activeGeoInfo = GEO_TOOLS.find((t) => t.id === tool);

  return (
    <section ref={containerRef} className="canvas-board" aria-label="Bảng vẽ đồ thị và hình học Oxy 2D">
      <canvas
        ref={canvasRef}
        id="gehihi-canvas-2d"
        className={`canvas-surface${isPanning ? ' is-panning' : ''}${tool === 'smartPen' ? ' is-pen' : tool !== 'pan' ? ' is-crosshair' : ''}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => setHoverInfo(null)}
      />

      {/* Smart Hover / Feature Point Coordinate Tooltip */}
      {hoverInfo && (
        <div
          className="canvas-hover-tooltip"
          style={{
            left: Math.min(Math.max(hoverInfo.screenX + 12, 8), Math.max(8, size.width - 170)),
            top: Math.max(hoverInfo.screenY - 34, 8),
            borderColor: hoverInfo.color,
          }}
        >
          <span className="tooltip-dot" style={{ background: hoverInfo.color }} />
          <span>{hoverInfo.label}</span>
        </div>
      )}

      {/* Top-Left Collapsible Function Drawer f(x) */}
      {fxDrawerOpen && (
        <div className="canvas-floating-card canvas-fx-card" id="canvas-fx-drawer">
          <div className="card-header">
            <span className="card-title">Đồ thị hàm số y = f(x)</span>
            <button type="button" className="card-close-btn" onClick={() => setFxDrawerOpen(false)} aria-label="Đóng">
              <X size={14} />
            </button>
          </div>
          <form className="fx-add-row" onSubmit={handleAddFunction}>
            <input
              id="canvas-fx-input"
              className="fx-input"
              value={newExprInput}
              onChange={(e) => setNewExprInput(e.target.value)}
              placeholder="VD: (x+1)/(x-1), x^3-3x, sin(x)"
            />
            <button type="submit" id="canvas-fx-add-btn" className="fx-add-btn" aria-label="Thêm hàm số">
              <Plus size={14} />
            </button>
          </form>
          <div className="fx-list">
            {scene.functions.length === 0 ? (
              <div className="fx-empty">Chưa có hàm số. Nhập ở trên hoặc bấm "Vẽ đồ thị ngay" từ Casio.</div>
            ) : (
              scene.functions.map((fn) => (
                <div key={fn.id} className="fx-item">
                  <span className="fx-swatch" style={{ background: fn.color }} />
                  <span className="fx-expr" title={fn.expression}>
                    y = {fn.expression}
                  </span>
                  <button
                    type="button"
                    className="fx-icon-btn"
                    onClick={() => toggleFunctionVisible(fn.id)}
                    title={fn.visible ? 'Ẩn' : 'Hiện'}
                  >
                    {fn.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                  <button
                    type="button"
                    className="fx-icon-btn"
                    onClick={() => removeFunction(fn.id)}
                    title="Xóa hàm"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Top-Left Oxy Quick Calculator Card */}
      {oxyPanelOpen && (
        <div
          className={`canvas-floating-card canvas-oxy-card${fxDrawerOpen ? ' is-shifted' : ''}`}
          id="canvas-oxy-card"
        >
          <div className="card-header">
            <span className="card-title">Tính nhanh Oxy</span>
            <button type="button" className="card-close-btn" onClick={() => setOxyPanelOpen(false)} aria-label="Đóng">
              <X size={14} />
            </button>
          </div>
          <div className="oxy-mode-tabs">
            <button
              type="button"
              className={`oxy-tab${oxyMode === 'lineEq' ? ' is-active' : ''}`}
              onClick={() => setOxyMode('lineEq')}
            >
              PT đường thẳng
            </button>
            <button
              type="button"
              className={`oxy-tab${oxyMode === 'distPtLine' ? ' is-active' : ''}`}
              onClick={() => setOxyMode('distPtLine')}
            >
              d(P, Δ)
            </button>
            <button
              type="button"
              className={`oxy-tab${oxyMode === 'angleLines' ? ' is-active' : ''}`}
              onClick={() => setOxyMode('angleLines')}
            >
              Góc 2 ĐT
            </button>
          </div>
          {scene.points.length < (oxyMode === 'lineEq' ? 2 : oxyMode === 'distPtLine' ? 3 : 4) ? (
            <div className="fx-empty">
              Đặt ít nhất {oxyMode === 'lineEq' ? 2 : oxyMode === 'distPtLine' ? 3 : 4} điểm trên bảng vẽ để tính tự động.
            </div>
          ) : (
            <>
              <div className="oxy-select-row">
                <select value={oxyP1} onChange={(e) => setOxyP1(e.target.value)} className="oxy-select" aria-label="Điểm 1">
                  {scene.points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {oxyMode === 'distPtLine' ? `P=${p.name}` : p.name}
                    </option>
                  ))}
                </select>
                <select value={oxyP2} onChange={(e) => setOxyP2(e.target.value)} className="oxy-select" aria-label="Điểm 2">
                  {scene.points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {(oxyMode === 'distPtLine' || oxyMode === 'angleLines') && (
                  <select value={oxyP3} onChange={(e) => setOxyP3(e.target.value)} className="oxy-select" aria-label="Điểm 3">
                    {scene.points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
                {oxyMode === 'angleLines' && (
                  <select value={oxyP4} onChange={(e) => setOxyP4(e.target.value)} className="oxy-select" aria-label="Điểm 4">
                    {scene.points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {oxyResult ? (
                <div className="oxy-result-box">
                  <div className="oxy-formula">{oxyResult.formula}</div>
                  <div className="oxy-sub">{oxyResult.valueText}</div>
                  {oxyResult.extraText && <div className="oxy-sub">{oxyResult.extraText}</div>}
                </div>
              ) : (
                <div className="fx-empty">Chọn các điểm phân biệt để tính.</div>
              )}
            </>
          )}
        </div>
      )}

      {/* Top-right status badge confirming strict 1:1 Ox:Oy ratio */}
      <div className="canvas-info-badge" aria-live="polite">
        <span>{isNarrowToolbar ? '1:1' : 'Oxy • Tỉ lệ 1:1'}</span>
        <span className="badge-dot">•</span>
        <span>{isNarrowToolbar ? formatTick(niceStep) : `Bước: ${formatTick(niceStep)}`}</span>
      </div>

      {/* Active tool / Snap-to-Shape feedback pill */}
      {(toastMsg || activeGeoInfo || tool === 'smartPen') && (
        <div className="canvas-hint-pill" aria-live="polite">
          {toastMsg ||
            (tool === 'smartPen'
              ? 'Bút thông minh: vẽ tay đoạn thẳng / đường tròn / tam giác để tự nắn chuẩn'
              : `${activeGeoInfo?.label}: ${activeGeoInfo?.hint}`)}
        </div>
      )}

      {/* StarNote-style Bottom-Center Floating Pill Toolbar */}
      <div className="starnote-toolbar-wrap" ref={toolbarWrapRef}>
        <div className="starnote-toolbar" role="toolbar" aria-label="Thanh công cụ bảng vẽ StarNote">
          <button
            type="button"
            id="canvas-tool-pan"
            className={`toolbar-btn${tool === 'pan' ? ' is-active' : ''}`}
            title="Di chuyển & bắt điểm thông minh"
            aria-label="Di chuyển và bắt điểm"
            onClick={() => selectTool('pan')}
          >
            <Hand size={16} />
          </button>

          <button
            type="button"
            id="canvas-tool-smartpen"
            className={`toolbar-btn${tool === 'smartPen' ? ' is-active' : ''}`}
            title="Bút thông minh (Snap to Shape: đoạn thẳng, đường tròn, tam giác)"
            aria-label="Bút vẽ thông minh Snap to Shape"
            onClick={() => selectTool('smartPen')}
          >
            <PenTool size={16} />
          </button>

          <button
            type="button"
            id="canvas-tool-geo"
            className={`toolbar-btn${activePopover === 'geo' || activeGeoInfo ? ' is-active' : ''}`}
            title="Công cụ hình học phẳng Oxy"
            aria-label="Công cụ hình học phẳng"
            onClick={() => setActivePopover((p) => (p === 'geo' ? 'none' : 'geo'))}
          >
            <Shapes size={16} />
          </button>

          <button
            type="button"
            id="canvas-tool-fx"
            className={`toolbar-btn${fxDrawerOpen ? ' is-toggled' : ''}`}
            title="Danh sách đồ thị hàm số f(x)"
            aria-label="Đồ thị hàm số"
            onClick={() => setFxDrawerOpen((v) => !v)}
          >
            <FunctionSquare size={16} />
          </button>

          {!isNarrowToolbar && (
            <>
              <button
                type="button"
                id="canvas-tool-oxy"
                className={`toolbar-btn${oxyPanelOpen ? ' is-toggled' : ''}`}
                title="Công cụ tính nhanh Oxy (khoảng cách, góc, PT đường thẳng)"
                aria-label="Tính nhanh Oxy"
                onClick={() => setOxyPanelOpen((v) => !v)}
              >
                <Ruler size={16} />
              </button>
              <span className="toolbar-sep" aria-hidden="true" />
            </>
          )}

          <button
            type="button"
            id="canvas-tool-undo"
            className="toolbar-btn"
            disabled={!canUndo}
            title="Hoàn tác (Undo)"
            aria-label="Hoàn tác"
            onClick={onUndo}
          >
            <Undo2 size={15} />
          </button>

          {!isNarrowToolbar && (
            <>
              <button
                type="button"
                id="canvas-tool-redo"
                className="toolbar-btn"
                disabled={!canRedo}
                title="Làm lại (Redo)"
                aria-label="Làm lại"
                onClick={onRedo}
              >
                <Redo2 size={15} />
              </button>
              <span className="toolbar-sep" aria-hidden="true" />
              <button
                type="button"
                id="canvas-tool-zoom-in"
                className="toolbar-btn"
                title="Phóng to"
                aria-label="Phóng to"
                onClick={() => zoomAt(1.22)}
              >
                <ZoomIn size={16} />
              </button>
              <button
                type="button"
                id="canvas-tool-zoom-out"
                className="toolbar-btn"
                title="Thu nhỏ"
                aria-label="Thu nhỏ"
                onClick={() => zoomAt(1 / 1.22)}
              >
                <ZoomOut size={16} />
              </button>
              <button
                type="button"
                id="canvas-tool-reset"
                className="toolbar-btn"
                title="Đưa gốc O về giữa"
                aria-label="Đưa gốc O về giữa"
                onClick={() => setView(DEFAULT_VIEW)}
              >
                <Crosshair size={16} />
              </button>
            </>
          )}

          <span className="toolbar-sep" aria-hidden="true" />

          <button
            type="button"
            id="canvas-tool-more"
            className={`toolbar-btn${activePopover === 'more' ? ' is-toggled' : ''}`}
            title="Hiển thị & tùy chọn thêm"
            aria-label="Thêm công cụ"
            aria-expanded={activePopover === 'more'}
            onClick={() => setActivePopover((p) => (p === 'more' ? 'none' : 'more'))}
          >
            <MoreHorizontal size={16} />
          </button>
        </div>

        {/* Geometry Tool Picker Popover */}
        {activePopover === 'geo' && (
          <div className="starnote-overflow-menu starnote-geo-grid" role="menu">
            {GEO_TOOLS.map((item) => (
              <button
                key={item.id}
                type="button"
                id={`geo-pick-${item.id}`}
                className={`overflow-item${tool === item.id ? ' is-on' : ''}`}
                onClick={() => selectTool(item.id)}
              >
                {item.id === 'eraser' ? (
                  <Eraser size={14} />
                ) : item.id === 'circle' ? (
                  <Circle size={14} />
                ) : (
                  <Compass size={14} />
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Overflow (...) Popover: Display Toggles + Collapsed Narrow Controls */}
        {activePopover === 'more' && (
          <div className="starnote-overflow-menu" role="menu">
            {isNarrowToolbar && (
              <div className="overflow-quick-row">
                <button
                  type="button"
                  className="toolbar-btn"
                  disabled={!canRedo}
                  title="Làm lại"
                  onClick={onRedo}
                >
                  <Redo2 size={15} />
                </button>
                <button
                  type="button"
                  className={`toolbar-btn${oxyPanelOpen ? ' is-toggled' : ''}`}
                  title="Tính nhanh Oxy"
                  onClick={() => {
                    setOxyPanelOpen((v) => !v);
                    setActivePopover('none');
                  }}
                >
                  <Ruler size={15} />
                </button>
                <button type="button" className="toolbar-btn" title="Phóng to" onClick={() => zoomAt(1.22)}>
                  <ZoomIn size={15} />
                </button>
                <button type="button" className="toolbar-btn" title="Thu nhỏ" onClick={() => zoomAt(1 / 1.22)}>
                  <ZoomOut size={15} />
                </button>
                <button type="button" className="toolbar-btn" title="Về gốc O" onClick={() => setView(DEFAULT_VIEW)}>
                  <Crosshair size={15} />
                </button>
              </div>
            )}

            <button
              type="button"
              className={`overflow-item${opts.showPointNames ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showPointNames: !o.showPointNames }))}
            >
              <span>{opts.showPointNames ? '✓' : '○'} Nhãn điểm (A, B, C...)</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showSideLengths ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showSideLengths: !o.showSideLengths }))}
            >
              <span>{opts.showSideLengths ? '✓' : '○'} Độ dài cạnh / Bán kính</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showAngleMeasures ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showAngleMeasures: !o.showAngleMeasures }))}
            >
              <span>{opts.showAngleMeasures ? '✓' : '○'} Số đo góc (°)</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showAsymptotes ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showAsymptotes: !o.showAsymptotes }))}
            >
              <span>{opts.showAsymptotes ? '✓' : '○'} Tiệm cận nét đứt</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showGrid ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showGrid: !o.showGrid }))}
            >
              <Grid3x3 size={14} />
              <span>{opts.showGrid ? '✓' : '○'} Lưới tọa độ</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.snapToGrid ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, snapToGrid: !o.snapToGrid }))}
            >
              <span>{opts.snapToGrid ? '✓' : '○'} Hút lưới thông minh</span>
            </button>
            <button
              type="button"
              className="overflow-item overflow-item--danger"
              onClick={() => {
                clearCanvasObjects();
                setActivePopover('none');
              }}
            >
              <Trash2 size={14} />
              <span>Xóa toàn bộ bảng vẽ</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
