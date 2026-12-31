export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type SolidKind =
  | 'pyramid3'
  | 'pyramid4'
  | 'prism3'
  | 'box'
  | 'sphere'
  | 'cone'
  | 'cylinder';

export interface Point3D {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  color: string;
  solidId?: string;
}

export interface Edge3D {
  id: string;
  p1Id: string;
  p2Id: string;
  color: string;
  solidId?: string;
}

export interface Solid3D {
  id: string;
  kind: SolidKind;
  name: string;
  center: Vec3;
  /** Base radius or edge length */
  size: number;
  /** Height along Oz */
  height: number;
  color: string;
  visible: boolean;
  /** Associated vertex Point3D IDs (e.g. S, A, B, C, D...) */
  vertexIds: string[];
}

/** Plane Ax + By + Cz + D = 0 */
export interface Plane3D {
  id: string;
  name: string;
  a: number;
  b: number;
  c: number;
  d: number;
  color: string;
  visible: boolean;
}

/** Space Line P(t) = point + t * dir */
export interface Line3D {
  id: string;
  name: string;
  point: Vec3;
  dir: Vec3;
  color: string;
  visible: boolean;
}

/** Analytic Sphere (x - cx)^2 + (y - cy)^2 + (z - cz)^2 = radius^2 */
export interface Sphere3D {
  id: string;
  name: string;
  center: Vec3;
  radius: number;
  color: string;
  visible: boolean;
}

export interface Scene3D {
  solids: Solid3D[];
  points: Point3D[];
  edges: Edge3D[];
  planes: Plane3D[];
  lines: Line3D[];
  spheres: Sphere3D[];
}

export interface Display3DOptions {
  showAxes: boolean;
  showGridOxy: boolean;
  showVertexLabels: boolean;
  showHiddenDashed: boolean;
  showFaces: boolean;
  showIntersections: boolean;
}

export type Intersection3D =
  | {
      id: string;
      kind: 'point';
      position: Vec3;
      label: string;
      detail: string;
      color: string;
    }
  | {
      id: string;
      kind: 'line';
      point: Vec3;
      dir: Vec3;
      label: string;
      detail: string;
      color: string;
    }
  | {
      id: string;
      kind: 'circle';
      center: Vec3;
      normal: Vec3;
      radius: number;
      label: string;
      detail: string;
      color: string;
    };
