export interface WorldPoint {
  x: number;
  y: number;
}

export interface GraphFunction {
  id: string;
  expression: string;
  label: string;
  color: string;
  visible: boolean;
  showAsymptotes: boolean;
}

export interface GeoPoint {
  id: string;
  name: string;
  x: number;
  y: number;
  color: string;
}

export type GeoObject =
  | { id: string; kind: 'segment'; p1Id: string; p2Id: string; color: string }
  | { id: string; kind: 'line'; p1Id: string; p2Id: string; color: string }
  | { id: string; kind: 'ray'; originId: string; throughId: string; color: string }
  | { id: string; kind: 'circle'; centerId: string; edgePointId: string; color: string }
  | { id: string; kind: 'triangle'; p1Id: string; p2Id: string; p3Id: string; color: string }
  | { id: string; kind: 'angle'; p1Id: string; vertexId: string; p3Id: string; color: string }
  | { id: string; kind: 'perpBisector'; p1Id: string; p2Id: string; color: string }
  | { id: string; kind: 'angleBisector'; p1Id: string; vertexId: string; p3Id: string; color: string }
  | { id: string; kind: 'tangent'; circleId: string; pointId: string; color: string }
  | { id: string; kind: 'freehand'; stroke: WorldPoint[]; color: string };

export type CanvasTool =
  | 'pan'
  | 'smartPen'
  | 'point'
  | 'segment'
  | 'line'
  | 'ray'
  | 'circle'
  | 'triangle'
  | 'angle'
  | 'perpBisector'
  | 'angleBisector'
  | 'tangent'
  | 'oxyCalc'
  | 'eraser';

export interface CanvasDisplayOptions {
  showGrid: boolean;
  showSubGrid: boolean;
  showAxisLabels: boolean;
  showPointNames: boolean;
  showSideLengths: boolean;
  showAngleMeasures: boolean;
  showAsymptotes: boolean;
  snapToGrid: boolean;
}

export interface CanvasScene {
  functions: GraphFunction[];
  points: GeoPoint[];
  objects: GeoObject[];
}

export type FeaturePointKind =
  | 'extremum-max'
  | 'extremum-min'
  | 'root-ox'
  | 'intercept-oy'
  | 'intersection';

export interface FeaturePoint {
  x: number;
  y: number;
  kind: FeaturePointKind;
  label: string;
  color: string;
}

export interface AsymptoteInfo {
  verticals: number[];
  /** Horizontal (m = 0) or oblique (y = m*x + b) asymptotes */
  obliques: Array<{ m: number; b: number; label: string }>;
}

export interface PlotRequest {
  functions?: Array<{ expression: string; label?: string }>;
  points?: Array<{ x: number; y: number; name?: string }>;
  focusView?: { centerX: number; centerY: number; scale?: number };
}

export interface OxyQuickCalcResult {
  title: string;
  formula: string;
  valueText: string;
  extraText?: string;
  /** Optional foot of perpendicular for visual highlighting on canvas */
  highlightSegment?: { p1: WorldPoint; p2: WorldPoint };
}
