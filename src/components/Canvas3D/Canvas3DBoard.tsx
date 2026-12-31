import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  Compass,
  Eye,
  EyeOff,
  GitCommitHorizontal,
  Layers,
  MoreHorizontal,
  Plus,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  buildSolidPreset,
  computeAllIntersections3D,
  formatPlaneEq,
  formatSphereEq,
  formatVec3,
  getPolyhedronTopology,
  mathToThreeTuple,
  parsePlaneEquation,
} from '../../canvas3d/geometry3d';
import type {
  Display3DOptions,
  Line3D,
  Plane3D,
  Point3D,
  Scene3D,
  SolidKind,
  Sphere3D,
} from '../../canvas3d/types';
import type { ThemeMode } from '../../types/calculator';
import './Canvas3DBoard.css';

interface Canvas3DBoardProps {
  theme: ThemeMode;
  scene: Scene3D;
  onChangeScene: (updater: Scene3D | ((prev: Scene3D) => Scene3D)) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

interface LabelDescriptor {
  id: string;
  text: string;
  pos: THREE.Vector3;
  kind: 'axis' | 'vertex' | 'intersection';
  color?: string;
}

interface DynamicSilhouette {
  kind: 'cone' | 'cylinder';
  center: THREE.Vector3; // Three.js base center
  radius: number;
  height: number;
  lineSolid: THREE.LineSegments;
  lineDashed: THREE.LineSegments;
}

const SOLID_MENU_ITEMS: Array<{ kind: SolidKind; label: string }> = [
  { kind: 'pyramid3', label: 'Chóp tam giác S.ABC' },
  { kind: 'pyramid4', label: 'Chóp tứ giác S.ABCD' },
  { kind: 'prism3', label: 'Lăng trụ ABC.A\'B\'C\'' },
  { kind: 'box', label: 'Hình hộp ABCD.A\'B\'C\'D\'' },
  { kind: 'sphere', label: 'Mặt cầu tâm I' },
  { kind: 'cone', label: 'Hình nón S.O' },
  { kind: 'cylinder', label: 'Hình trụ O.O\'' },
];

const ANALYTIC_COLORS = ['#3b82f6', '#ef4444', '#10b981', '#8b5cf6', '#f59e0b', '#06b6d4'];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function toThreeVec(x: number, y: number, z: number): THREE.Vector3 {
  const [tx, ty, tz] = mathToThreeTuple({ x, y, z });
  return new THREE.Vector3(tx, ty, tz);
}

/** Build a closed 3D circle point buffer perpendicular to `normal` in Three.js space */
function buildCirclePoints(
  center: THREE.Vector3,
  normal: THREE.Vector3,
  radius: number,
  segments = 64
): THREE.Vector3[] {
  const n = normal.clone().normalize();
  const helper = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(n, helper).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();

  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const p = center
      .clone()
      .addScaledVector(u, Math.cos(theta) * radius)
      .addScaledVector(v, Math.sin(theta) * radius);
    pts.push(p);
  }
  return pts;
}

/** Helper creating a Two-Pass Depth-Test Edge Pair (Hidden Dashed + Visible Solid) */
function createTwoPassLine(
  geometry: THREE.BufferGeometry,
  color: string | number,
  isSegments: boolean,
  showHiddenDashed: boolean,
  solidOpacity = 0.96
): THREE.Object3D[] {
  const solidMat = new THREE.LineBasicMaterial({
    color,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    transparent: solidOpacity < 1,
    opacity: solidOpacity,
  });

  const solidObj = isSegments
    ? new THREE.LineSegments(geometry, solidMat)
    : new THREE.Line(geometry, solidMat);
  solidObj.renderOrder = 4;

  if (!showHiddenDashed) {
    return [solidObj];
  }

  const dashedGeo = geometry.clone();
  const dashedMat = new THREE.LineDashedMaterial({
    color,
    dashSize: 0.22,
    gapSize: 0.14,
    depthTest: true,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    transparent: true,
    opacity: 0.68,
  });

  const dashedObj = isSegments
    ? new THREE.LineSegments(dashedGeo, dashedMat)
    : new THREE.Line(dashedGeo, dashedMat);
  dashedObj.computeLineDistances();
  dashedObj.renderOrder = 3;

  return [dashedObj, solidObj];
}

function disposeObjectTree(group: THREE.Group) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if ('geometry' in obj && obj.geometry instanceof THREE.BufferGeometry) {
        obj.geometry.dispose();
      }
      if ('material' in obj && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m: THREE.Material) => m.dispose());
      }
    });
  }
}

export function Canvas3DBoard({
  theme,
  scene,
  onChangeScene,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: Canvas3DBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const toolbarWrapRef = useRef<HTMLDivElement | null>(null);
  const labelElsRef = useRef<Map<string, HTMLSpanElement>>(new Map());

  // Three.js mutable refs (kept outside React render loop for steady 60fps)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const threeSceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const axesGroupRef = useRef<THREE.Group | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const silhouettesRef = useRef<DynamicSilhouette[]>([]);
  const labelsDataRef = useRef<LabelDescriptor[]>([]);

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [webglError, setWebglError] = useState<string | null>(null);
  const [activePopover, setActivePopover] = useState<'none' | 'solids' | 'more'>('none');
  const [pointsDrawerOpen, setPointsDrawerOpen] = useState(false);
  const [oxyzDrawerOpen, setOxyzDrawerOpen] = useState(false);
  const [oxyzTab, setOxyzTab] = useState<'plane' | 'line' | 'sphere'>('plane');
  const [toastMsg, setToastMsg] = useState('');

  // Form inputs: Points & Edges
  const [ptName, setPtName] = useState('M');
  const [ptX, setPtX] = useState('1');
  const [ptY, setPtY] = useState('2');
  const [ptZ, setPtZ] = useState('1');
  const [edgeP1, setEdgeP1] = useState('');
  const [edgeP2, setEdgeP2] = useState('');

  // Form inputs: Analytic Oxyz
  const [planeEqInput, setPlaneEqInput] = useState('x + y + z - 3 = 0');
  const [lineOrigin, setLineOrigin] = useState(['0', '0', '0']);
  const [lineDir, setLineDir] = useState(['1', '1', '1']);
  const [sphereCenter, setSphereCenter] = useState(['0', '0', '1.5']);
  const [sphereRadius, setSphereRadius] = useState('2');

  const [opts, setOpts] = useState<Display3DOptions>({
    showAxes: true,
    showGridOxy: true,
    showVertexLabels: true,
    showHiddenDashed: true,
    showFaces: true,
    showIntersections: true,
  });

  const isNarrow = size.width > 0 && size.width < 460;

  // Brief toast cleanup
  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(''), 2400);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Close bottom popovers on outside click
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

  // Auto-select edge endpoints when points change
  useEffect(() => {
    if (scene.points.length >= 1 && !scene.points.some((p) => p.id === edgeP1)) {
      setEdgeP1(scene.points[0].id);
    }
    if (scene.points.length >= 2 && !scene.points.some((p) => p.id === edgeP2)) {
      setEdgeP2(scene.points[1].id);
    }
  }, [scene.points, edgeP1, edgeP2]);

  // Compute analytic intersections (Plane∩Plane, Line∩Plane, Plane∩Sphere, Line∩Sphere, Sphere∩Sphere)
  const intersections = useMemo(() => computeAllIntersections3D(scene), [scene]);

  // Compute label descriptors for projected 2D crisp text overlay
  const labelDescriptors = useMemo<LabelDescriptor[]>(() => {
    const list: LabelDescriptor[] = [];
    if (opts.showAxes) {
      list.push(
        { id: 'ax-x', text: 'x', pos: toThreeVec(5.45, 0, 0), kind: 'axis', color: '#ef4444' },
        { id: 'ax-y', text: 'y', pos: toThreeVec(0, 5.45, 0), kind: 'axis', color: '#10b981' },
        { id: 'ax-z', text: 'z', pos: toThreeVec(0, 0, 5.45), kind: 'axis', color: '#3b82f6' },
        { id: 'ax-o', text: 'O', pos: toThreeVec(-0.22, -0.25, -0.2), kind: 'axis' }
      );
    }
    if (opts.showVertexLabels) {
      for (const p of scene.points) {
        list.push({
          id: `v-${p.id}`,
          text: p.name,
          pos: toThreeVec(p.x, p.y, p.z).add(new THREE.Vector3(0, 0.22, 0)),
          kind: 'vertex',
          color: p.color,
        });
      }
    }
    if (opts.showIntersections) {
      for (const it of intersections) {
        if (it.kind === 'point') {
          list.push({
            id: `int-${it.id}`,
            text: it.label,
            pos: toThreeVec(it.position.x, it.position.y, it.position.z).add(new THREE.Vector3(0, 0.26, 0)),
            kind: 'intersection',
            color: it.color,
          });
        }
      }
    }
    return list;
  }, [opts.showAxes, opts.showVertexLabels, opts.showIntersections, scene.points, intersections]);

  useEffect(() => {
    labelsDataRef.current = labelDescriptors;
  }, [labelDescriptors]);

  // Initialize Three.js WebGLRenderer, Camera, Lighting, OrbitControls & 60fps loop
  useEffect(() => {
    const host = canvasHostRef.current;
    const outer = containerRef.current;
    if (!host || !outer) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('Thiết bị không hỗ trợ WebGL để hiển thị 3D.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.sortObjects = true;
    renderer.domElement.className = 'canvas3d-webgl';
    renderer.domElement.id = 'gehihi-canvas-3d';
    host.appendChild(renderer.domElement);

    const threeScene = new THREE.Scene();

    const rect = outer.getBoundingClientRect();
    const initW = Math.max(1, rect.width);
    const initH = Math.max(1, rect.height);
    setSize({ width: initW, height: initH });

    const camera = new THREE.PerspectiveCamera(44, initW / initH, 0.1, 200);
    // Textbook first-octant camera looking down cleanly onto Oxyz
    camera.position.set(6.8, 5.4, 7.2);
    camera.lookAt(0, 1.0, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 0.95;
    controls.panSpeed = 0.8;
    controls.minDistance = 2.2;
    controls.maxDistance = 42;
    controls.target.set(0, 1.0, 0);
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // Clean balanced textbook lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.78);
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.65);
    dirLight.position.set(8, 14, 10);
    threeScene.add(ambient, dirLight);

    const axesGroup = new THREE.Group();
    const dynamicGroup = new THREE.Group();
    threeScene.add(axesGroup, dynamicGroup);

    renderer.setSize(initW, initH, false);

    rendererRef.current = renderer;
    threeSceneRef.current = threeScene;
    cameraRef.current = camera;
    controlsRef.current = controls;
    axesGroupRef.current = axesGroup;
    dynamicGroupRef.current = dynamicGroup;

    // ResizeObserver updates aspect ratio smoothly without resetting orbit or losing scene
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, entry.contentRect.width);
      const h = Math.max(1, entry.contentRect.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      setSize((prev) =>
        Math.abs(prev.width - w) < 0.5 && Math.abs(prev.height - h) < 0.5
          ? prev
          : { width: w, height: h }
      );
    });
    ro.observe(outer);

    // 60fps Animation Loop: updates damped orbit, dynamic cone/cylinder silhouettes & projected 2D labels
    let rafId = 0;
    const projVec = new THREE.Vector3();
    const camHoriz = new THREE.Vector3();
    const perpDir = new THREE.Vector3();

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      controls.update();

      // Update dynamic Cone & Cylinder silhouette generators so contour edges track the live camera!
      for (const sil of silhouettesRef.current) {
        camHoriz.set(camera.position.x - sil.center.x, 0, camera.position.z - sil.center.z);
        const distSq = camHoriz.lengthSq();
        if (distSq > sil.radius * sil.radius + 1e-4) {
          const dist = Math.sqrt(distSq);
          camHoriz.divideScalar(dist);
          perpDir.set(-camHoriz.z, 0, camHoriz.x);
          const cosA = sil.radius / dist;
          const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

          const t1x = sil.center.x + (camHoriz.x * cosA + perpDir.x * sinA) * sil.radius;
          const t1z = sil.center.z + (camHoriz.z * cosA + perpDir.z * sinA) * sil.radius;
          const t2x = sil.center.x + (camHoriz.x * cosA - perpDir.x * sinA) * sil.radius;
          const t2z = sil.center.z + (camHoriz.z * cosA - perpDir.z * sinA) * sil.radius;

          const updatePos = (lineObj: THREE.LineSegments) => {
            const attr = lineObj.geometry.getAttribute('position') as THREE.BufferAttribute;
            if (sil.kind === 'cone') {
              const apexY = sil.center.y + sil.height;
              attr.setXYZ(0, sil.center.x, apexY, sil.center.z);
              attr.setXYZ(1, t1x, sil.center.y, t1z);
              attr.setXYZ(2, sil.center.x, apexY, sil.center.z);
              attr.setXYZ(3, t2x, sil.center.y, t2z);
            } else {
              const topY = sil.center.y + sil.height;
              attr.setXYZ(0, t1x, sil.center.y, t1z);
              attr.setXYZ(1, t1x, topY, t1z);
              attr.setXYZ(2, t2x, sil.center.y, t2z);
              attr.setXYZ(3, t2x, topY, t2z);
            }
            attr.needsUpdate = true;
            lineObj.computeLineDistances();
          };
          updatePos(sil.lineSolid);
          updatePos(sil.lineDashed);
        }
      }

      renderer.render(threeScene, camera);

      // Sync projected 2D DOM label overlays (zero React re-renders per frame!)
      const canvasW = renderer.domElement.clientWidth;
      const canvasH = renderer.domElement.clientHeight;
      if (canvasW > 0 && canvasH > 0) {
        for (const item of labelsDataRef.current) {
          const el = labelElsRef.current.get(item.id);
          if (!el) continue;
          projVec.copy(item.pos).project(camera);
          if (projVec.z > 1 || projVec.z < -1) {
            el.style.opacity = '0';
          } else {
            const sx = (projVec.x * 0.5 + 0.5) * canvasW;
            const sy = (-projVec.y * 0.5 + 0.5) * canvasH;
            el.style.opacity = '1';
            el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
          }
        }
      }
    };

    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      disposeObjectTree(axesGroup);
      disposeObjectTree(dynamicGroup);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild Oxyz Axes & Oxy Grid when theme or visibility toggles change
  useEffect(() => {
    const axesGroup = axesGroupRef.current;
    if (!axesGroup) return;
    disposeObjectTree(axesGroup);

    const gridColorMajor = theme === 'dark' ? 0x334155 : 0xcbd5e1;
    const gridColorMinor = theme === 'dark' ? 0x1e293b : 0xe2e8f0;

    if (opts.showGridOxy) {
      const grid = new THREE.GridHelper(10, 10, gridColorMajor, gridColorMinor);
      grid.position.y = -0.002; // Avoid Z-fighting with Oxy base edges
      grid.renderOrder = 0;
      axesGroup.add(grid);
    }

    if (opts.showAxes) {
      const axisLen = 5.0;
      const makeAxis = (from: THREE.Vector3, to: THREE.Vector3, hex: number) => {
        const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
        const mat = new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: 0.85 });
        const line = new THREE.Line(geo, mat);
        line.renderOrder = 0;
        axesGroup.add(line);

        // Arrowhead cone
        const dir = new THREE.Vector3().subVectors(to, from).normalize();
        const arrowGeo = new THREE.ConeGeometry(0.11, 0.34, 14);
        const arrowMat = new THREE.MeshBasicMaterial({ color: hex });
        const cone = new THREE.Mesh(arrowGeo, arrowMat);
        cone.position.copy(to);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        cone.renderOrder = 0;
        axesGroup.add(cone);
      };

      // Ox (red), Oy (green), Oz (blue)
      makeAxis(toThreeVec(-4.5, 0, 0), toThreeVec(axisLen, 0, 0), 0xef4444);
      makeAxis(toThreeVec(0, -4.5, 0), toThreeVec(0, axisLen, 0), 0x10b981);
      makeAxis(toThreeVec(0, 0, -3.5), toThreeVec(0, 0, axisLen), 0x3b82f6);
    }
  }, [theme, opts.showAxes, opts.showGridOxy]);

  // Rebuild 3D Solids, Points, Edges, Analytic Planes/Lines/Spheres & Intersections
  useEffect(() => {
    const group = dynamicGroupRef.current;
    if (!group) return;
    disposeObjectTree(group);
    silhouettesRef.current = [];

    const pointMap = new Map<string, Point3D>(scene.points.map((p) => [p.id, p]));
    const edgeColorFallback = theme === 'dark' ? '#e2e8f0' : '#0f172a';

    // Helper: add depth-prepass occluder mesh + optional translucent surface mesh
    const addSolidSurface = (geo: THREE.BufferGeometry, colorHex: string, opacity = 0.2) => {
      // Pass 0: Depth-buffer occluder (FrontSide + polygonOffset avoids front-edge Z-fighting!)
      const depthMat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
        side: THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: 2.0,
        polygonOffsetUnits: 4.0,
      });
      const depthMesh = new THREE.Mesh(geo, depthMat);
      depthMesh.renderOrder = 1;
      group.add(depthMesh);

      // Pass 1: Translucent textbook solid shading
      if (opts.showFaces) {
        const faceMat = new THREE.MeshPhongMaterial({
          color: colorHex,
          transparent: true,
          opacity,
          depthWrite: false,
          depthTest: true,
          side: THREE.DoubleSide,
          shininess: 35,
        });
        const faceMesh = new THREE.Mesh(geo.clone(), faceMat);
        faceMesh.renderOrder = 2;
        group.add(faceMesh);
      }
    };

    // 1. Preset 3D Solids
    for (const solid of scene.solids) {
      if (!solid.visible) continue;

      if (solid.kind === 'pyramid3' || solid.kind === 'pyramid4' || solid.kind === 'prism3' || solid.kind === 'box') {
        const topo = getPolyhedronTopology(solid, pointMap);
        if (!topo) continue;
        const posArr: number[] = [];
        for (const [i0, i1, i2] of topo.triangles) {
          const v0 = mathToThreeTuple(topo.vertices[i0]);
          const v1 = mathToThreeTuple(topo.vertices[i1]);
          const v2 = mathToThreeTuple(topo.vertices[i2]);
          posArr.push(...v0, ...v1, ...v2);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
        geo.computeVertexNormals();
        addSolidSurface(geo, solid.color, 0.2);
      } else if (solid.kind === 'sphere') {
        const center = toThreeVec(solid.center.x, solid.center.y, solid.center.z + solid.size);
        const geo = new THREE.SphereGeometry(solid.size, 40, 28);
        geo.translate(center.x, center.y, center.z);
        addSolidSurface(geo, solid.color, 0.16);

        // Equator + 2 meridian rings rendered with Two-Pass Hidden-Line Dashed!
        const rings = [
          buildCirclePoints(center, new THREE.Vector3(0, 1, 0), solid.size + 0.004),
          buildCirclePoints(center, new THREE.Vector3(1, 0, 0), solid.size + 0.004),
          buildCirclePoints(center, new THREE.Vector3(0, 0, 1), solid.size + 0.004),
        ];
        for (const pts of rings) {
          const rGeo = new THREE.BufferGeometry().setFromPoints(pts);
          group.add(...createTwoPassLine(rGeo, solid.color, false, opts.showHiddenDashed));
        }
      } else if (solid.kind === 'cone') {
        const baseCenter = toThreeVec(solid.center.x, solid.center.y, solid.center.z);
        const geo = new THREE.ConeGeometry(solid.size, solid.height, 44, 1, false);
        geo.translate(baseCenter.x, baseCenter.y + solid.height / 2, baseCenter.z);
        addSolidSurface(geo, solid.color, 0.19);

        // Circular base rim (back arc automatically becomes dashed!)
        const baseRing = buildCirclePoints(baseCenter, new THREE.Vector3(0, 1, 0), solid.size + 0.004);
        const ringGeo = new THREE.BufferGeometry().setFromPoints(baseRing);
        group.add(...createTwoPassLine(ringGeo, solid.color, false, opts.showHiddenDashed));

        // Dynamic camera-facing silhouette generators
        const silGeo = new THREE.BufferGeometry();
        silGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
        const silObjs = createTwoPassLine(silGeo, solid.color, true, opts.showHiddenDashed);
        group.add(...silObjs);
        const lineSolid = silObjs[silObjs.length - 1] as THREE.LineSegments;
        const lineDashed = (silObjs.length === 2 ? silObjs[0] : silObjs[0]) as THREE.LineSegments;
        silhouettesRef.current.push({
          kind: 'cone',
          center: baseCenter,
          radius: solid.size,
          height: solid.height,
          lineSolid,
          lineDashed,
        });
      } else if (solid.kind === 'cylinder') {
        const baseCenter = toThreeVec(solid.center.x, solid.center.y, solid.center.z);
        const topCenter = baseCenter.clone().add(new THREE.Vector3(0, solid.height, 0));
        const geo = new THREE.CylinderGeometry(solid.size, solid.size, solid.height, 44, 1, false);
        geo.translate(baseCenter.x, baseCenter.y + solid.height / 2, baseCenter.z);
        addSolidSurface(geo, solid.color, 0.19);

        const botRing = buildCirclePoints(baseCenter, new THREE.Vector3(0, 1, 0), solid.size + 0.004);
        const topRing = buildCirclePoints(topCenter, new THREE.Vector3(0, 1, 0), solid.size + 0.004);
        group.add(
          ...createTwoPassLine(
            new THREE.BufferGeometry().setFromPoints(botRing),
            solid.color,
            false,
            opts.showHiddenDashed
          ),
          ...createTwoPassLine(
            new THREE.BufferGeometry().setFromPoints(topRing),
            solid.color,
            false,
            opts.showHiddenDashed
          )
        );

        const silGeo = new THREE.BufferGeometry();
        silGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
        const silObjs = createTwoPassLine(silGeo, solid.color, true, opts.showHiddenDashed);
        group.add(...silObjs);
        const lineSolid = silObjs[silObjs.length - 1] as THREE.LineSegments;
        const lineDashed = (silObjs.length === 2 ? silObjs[0] : silObjs[0]) as THREE.LineSegments;
        silhouettesRef.current.push({
          kind: 'cylinder',
          center: baseCenter,
          radius: solid.size,
          height: solid.height,
          lineSolid,
          lineDashed,
        });
      }
    }

    // 2. Analytic Spheres (also write depth so hidden arcs/edges inside become dashed!)
    for (const sph of scene.spheres) {
      if (!sph.visible) continue;
      const center = toThreeVec(sph.center.x, sph.center.y, sph.center.z);
      const geo = new THREE.SphereGeometry(sph.radius, 40, 28);
      geo.translate(center.x, center.y, center.z);
      addSolidSurface(geo, sph.color, 0.16);

      const eqPts = buildCirclePoints(center, new THREE.Vector3(0, 1, 0), sph.radius + 0.004);
      const mPts = buildCirclePoints(center, new THREE.Vector3(1, 0, 0), sph.radius + 0.004);
      group.add(
        ...createTwoPassLine(new THREE.BufferGeometry().setFromPoints(eqPts), sph.color, false, opts.showHiddenDashed, 0.72),
        ...createTwoPassLine(new THREE.BufferGeometry().setFromPoints(mPts), sph.color, false, opts.showHiddenDashed, 0.55)
      );
    }

    // 3. All Edges (Solid wireframes + User custom edges) via Two-Pass Depth-Test Dashed/Solid!
    const edgesByColor = new Map<string, number[]>();
    for (const edge of scene.edges) {
      const p1 = pointMap.get(edge.p1Id);
      const p2 = pointMap.get(edge.p2Id);
      if (!p1 || !p2) continue;
      const col = edge.color || edgeColorFallback;
      let arr = edgesByColor.get(col);
      if (!arr) {
        arr = [];
        edgesByColor.set(col, arr);
      }
      arr.push(...mathToThreeTuple(p1), ...mathToThreeTuple(p2));
    }
    for (const [col, coords] of edgesByColor.entries()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
      group.add(...createTwoPassLine(geo, col, true, opts.showHiddenDashed));
    }

    // 4. Analytic Planes Ax + By + Cz + D = 0
    for (const pl of scene.planes) {
      if (!pl.visible) continue;
      const nMath = new THREE.Vector3(pl.a, pl.b, pl.c);
      const nLenSq = nMath.lengthSq();
      if (nLenSq < 1e-10) continue;

      // Closest point to origin on plane: p0 = -D / |n|^2 * n
      const p0Math = nMath.clone().multiplyScalar(-pl.d / nLenSq);
      const p0Three = toThreeVec(p0Math.x, p0Math.y, p0Math.z);
      const nThree = toThreeVec(pl.a, pl.b, pl.c).normalize();

      const patchSize = 7.5;
      const planeGeo = new THREE.PlaneGeometry(patchSize, patchSize);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), nThree);
      planeGeo.applyQuaternion(quat);
      planeGeo.translate(p0Three.x, p0Three.y, p0Three.z);

      const planeMat = new THREE.MeshPhongMaterial({
        color: pl.color,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(planeGeo, planeMat);
      mesh.renderOrder = 2;
      group.add(mesh);

      const borderGeo = new THREE.EdgesGeometry(planeGeo);
      const borderMat = new THREE.LineBasicMaterial({
        color: pl.color,
        transparent: true,
        opacity: 0.65,
      });
      const border = new THREE.LineSegments(borderGeo, borderMat);
      border.renderOrder = 4;
      group.add(border);
    }

    // 5. Analytic Space Lines
    for (const ln of scene.lines) {
      if (!ln.visible) continue;
      const dir = toThreeVec(ln.dir.x, ln.dir.y, ln.dir.z);
      if (dir.lengthSq() < 1e-10) continue;
      dir.normalize();
      const base = toThreeVec(ln.point.x, ln.point.y, ln.point.z);
      const a = base.clone().addScaledVector(dir, -9);
      const b = base.clone().addScaledVector(dir, 9);
      const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
      group.add(...createTwoPassLine(geo, ln.color, false, opts.showHiddenDashed));
    }

    // 6. Named 3D Vertices & Custom Points
    const dotGeo = new THREE.SphereGeometry(0.085, 16, 12);
    for (const pt of scene.points) {
      const mat = new THREE.MeshBasicMaterial({ color: pt.color });
      const dot = new THREE.Mesh(dotGeo.clone(), mat);
      dot.position.copy(toThreeVec(pt.x, pt.y, pt.z));
      dot.renderOrder = 5;
      group.add(dot);
    }
    dotGeo.dispose();

    // 7. Highlighted Intersections (Giao điểm / Giao tuyến / Đường tròn giao tuyến)
    if (opts.showIntersections) {
      for (const inter of intersections) {
        if (inter.kind === 'point') {
          const g = new THREE.SphereGeometry(0.13, 18, 14);
          const m = new THREE.MeshBasicMaterial({ color: inter.color, depthTest: false });
          const mesh = new THREE.Mesh(g, m);
          mesh.position.copy(toThreeVec(inter.position.x, inter.position.y, inter.position.z));
          mesh.renderOrder = 6;
          group.add(mesh);
        } else if (inter.kind === 'line') {
          const base = toThreeVec(inter.point.x, inter.point.y, inter.point.z);
          const dir = toThreeVec(inter.dir.x, inter.dir.y, inter.dir.z).normalize();
          const pts = [base.clone().addScaledVector(dir, -8), base.clone().addScaledVector(dir, 8)];
          const g = new THREE.BufferGeometry().setFromPoints(pts);
          const m = new THREE.LineBasicMaterial({ color: inter.color, depthTest: false });
          const line = new THREE.Line(g, m);
          line.renderOrder = 6;
          group.add(line);
        } else if (inter.kind === 'circle') {
          const c = toThreeVec(inter.center.x, inter.center.y, inter.center.z);
          const n = toThreeVec(inter.normal.x, inter.normal.y, inter.normal.z).normalize();
          const pts = buildCirclePoints(c, n, inter.radius, 72);
          const g = new THREE.BufferGeometry().setFromPoints(pts);
          const m = new THREE.LineBasicMaterial({ color: inter.color, depthTest: false });
          const ring = new THREE.Line(g, m);
          ring.renderOrder = 6;
          group.add(ring);
        }
      }
    }
  }, [scene, theme, opts, intersections]);

  /* ---------------- Actions ---------------- */

  const handleAddSolid = useCallback(
    (kind: SolidKind) => {
      const { solid, points, edges } = buildSolidPreset(kind);
      onChangeScene((prev) => ({
        ...prev,
        solids: [...prev.solids, solid],
        points: [...prev.points, ...points],
        edges: [...prev.edges, ...edges],
      }));
      setActivePopover('none');
      setToastMsg(`Đã tạo ${solid.name}`);
    },
    [onChangeScene]
  );

  const handleAddPoint = (e: FormEvent) => {
    e.preventDefault();
    const x = Number.parseFloat(ptX);
    const y = Number.parseFloat(ptY);
    const z = Number.parseFloat(ptZ);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      setToastMsg('Tọa độ điểm không hợp lệ');
      return;
    }
    const name = ptName.trim() || `P${scene.points.length + 1}`;
    const newPt: Point3D = {
      id: makeId('p3'),
      name,
      x,
      y,
      z,
      color: '#0ea5e9',
    };
    onChangeScene((prev) => ({ ...prev, points: [...prev.points, newPt] }));
    // Suggest next alphabet letter
    const code = name.charCodeAt(0);
    if (name.length === 1 && code >= 65 && code < 90) {
      setPtName(String.fromCharCode(code + 1));
    }
    setToastMsg(`Đã chấm điểm ${name}${formatVec3(newPt)}`);
  };

  const handleConnectEdge = () => {
    if (!edgeP1 || !edgeP2 || edgeP1 === edgeP2) {
      setToastMsg('Chọn 2 điểm khác nhau để nối cạnh');
      return;
    }
    onChangeScene((prev) => ({
      ...prev,
      edges: [
        ...prev.edges,
        {
          id: makeId('e3'),
          p1Id: edgeP1,
          p2Id: edgeP2,
          color: '#f59e0b',
        },
      ],
    }));
    setToastMsg('Đã nối cạnh 3D');
  };

  const handleAddPlane = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parsePlaneEquation(planeEqInput);
    if (!parsed) {
      setToastMsg('PT mặt phẳng không hợp lệ (VD: x + y + z - 3 = 0)');
      return;
    }
    const names = ['(P)', '(Q)', '(R)', '(α)', '(β)'];
    const name = names[scene.planes.length % names.length];
    const color = ANALYTIC_COLORS[scene.planes.length % ANALYTIC_COLORS.length];
    const newPlane: Plane3D = {
      id: makeId('pl'),
      name,
      ...parsed,
      color,
      visible: true,
    };
    onChangeScene((prev) => ({ ...prev, planes: [...prev.planes, newPlane] }));
    setToastMsg(`Đã thêm mặt phẳng ${name}`);
  };

  const handleAddLine = (e: FormEvent) => {
    e.preventDefault();
    const ox = Number.parseFloat(lineOrigin[0]);
    const oy = Number.parseFloat(lineOrigin[1]);
    const oz = Number.parseFloat(lineOrigin[2]);
    const dx = Number.parseFloat(lineDir[0]);
    const dy = Number.parseFloat(lineDir[1]);
    const dz = Number.parseFloat(lineDir[2]);
    if (
      ![ox, oy, oz, dx, dy, dz].every(Number.isFinite) ||
      Math.hypot(dx, dy, dz) < 1e-8
    ) {
      setToastMsg('Đường thẳng cần vectơ chỉ phương khác 0');
      return;
    }
    const newLine: Line3D = {
      id: makeId('ln'),
      name: `d${scene.lines.length + 1}`,
      point: { x: ox, y: oy, z: oz },
      dir: { x: dx, y: dy, z: dz },
      color: '#10b981',
      visible: true,
    };
    onChangeScene((prev) => ({ ...prev, lines: [...prev.lines, newLine] }));
    setToastMsg(`Đã thêm đường thẳng ${newLine.name}`);
  };

  const handleAddSphere = (e: FormEvent) => {
    e.preventDefault();
    const cx = Number.parseFloat(sphereCenter[0]);
    const cy = Number.parseFloat(sphereCenter[1]);
    const cz = Number.parseFloat(sphereCenter[2]);
    const r = Number.parseFloat(sphereRadius);
    if (![cx, cy, cz, r].every(Number.isFinite) || r <= 0) {
      setToastMsg('Bán kính mặt cầu phải > 0');
      return;
    }
    const newSphere: Sphere3D = {
      id: makeId('sp'),
      name: `(S${scene.spheres.length + 1})`,
      center: { x: cx, y: cy, z: cz },
      radius: r,
      color: '#8b5cf6',
      visible: true,
    };
    onChangeScene((prev) => ({ ...prev, spheres: [...prev.spheres, newSphere] }));
    setToastMsg(`Đã thêm mặt cầu ${newSphere.name}`);
  };

  const handleResetCamera = () => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(6.8, 5.4, 7.2);
      controlsRef.current.target.set(0, 1.0, 0);
      controlsRef.current.update();
    }
  };

  const handleClear3D = () => {
    onChangeScene({ solids: [], points: [], edges: [], planes: [], lines: [], spheres: [] });
    setActivePopover('none');
    setToastMsg('Đã xóa toàn bộ không gian 3D');
  };

  return (
    <section ref={containerRef} className="canvas3d-board" aria-label="Không gian Oxyz 3D">
      {/* Three.js WebGL Mount Host */}
      <div ref={canvasHostRef} className="canvas3d-host" />

      {webglError && <div className="canvas3d-error">{webglError}</div>}

      {/* Projected 2D Crisp Label Overlay (updated directly in rAF at 60fps) */}
      <div className="canvas3d-labels" aria-hidden="true">
        {labelDescriptors.map((item) => (
          <span
            key={item.id}
            ref={(el) => {
              if (el) labelElsRef.current.set(item.id, el);
              else labelElsRef.current.delete(item.id);
            }}
            className={`label3d label3d--${item.kind}`}
            style={item.color ? { color: item.color } : undefined}
          >
            {item.text}
          </span>
        ))}
      </div>

      {/* Points & Edge Connector Drawer */}
      {pointsDrawerOpen && (
        <div className="canvas3d-card" id="canvas3d-points-card">
          <div className="card-header">
            <span className="card-title">Điểm &amp; Nối cạnh Oxyz</span>
            <button type="button" className="card-close-btn" onClick={() => setPointsDrawerOpen(false)}>
              <X size={14} />
            </button>
          </div>
          <form className="c3d-form-row" onSubmit={handleAddPoint}>
            <input className="c3d-in c3d-in--sm" value={ptName} onChange={(e) => setPtName(e.target.value)} title="Tên điểm" />
            <input className="c3d-in" value={ptX} onChange={(e) => setPtX(e.target.value)} title="x" placeholder="x" />
            <input className="c3d-in" value={ptY} onChange={(e) => setPtY(e.target.value)} title="y" placeholder="y" />
            <input className="c3d-in" value={ptZ} onChange={(e) => setPtZ(e.target.value)} title="z" placeholder="z" />
            <button type="submit" id="c3d-add-point-btn" className="fx-add-btn" title="Thêm điểm">
              <Plus size={14} />
            </button>
          </form>

          {scene.points.length >= 2 && (
            <div className="c3d-form-row">
              <select className="oxy-select" value={edgeP1} onChange={(e) => setEdgeP1(e.target.value)}>
                {scene.points.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <span className="c3d-sep">—</span>
              <select className="oxy-select" value={edgeP2} onChange={(e) => setEdgeP2(e.target.value)}>
                {scene.points.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button type="button" id="c3d-connect-edge-btn" className="c3d-pill-btn" onClick={handleConnectEdge}>
                Nối cạnh
              </button>
            </div>
          )}

          {scene.solids.length > 0 && (
            <div className="c3d-item-list">
              {scene.solids.map((s) => (
                <div key={s.id} className="fx-item">
                  <span className="fx-swatch" style={{ background: s.color }} />
                  <span className="fx-expr">{s.name}</span>
                  <button
                    type="button"
                    className="fx-icon-btn"
                    onClick={() =>
                      onChangeScene((prev) => ({
                        ...prev,
                        solids: prev.solids.map((x) => (x.id === s.id ? { ...x, visible: !x.visible } : x)),
                      }))
                    }
                  >
                    {s.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                  <button
                    type="button"
                    className="fx-icon-btn"
                    onClick={() =>
                      onChangeScene((prev) => ({
                        ...prev,
                        solids: prev.solids.filter((x) => x.id !== s.id),
                        points: prev.points.filter((p) => p.solidId !== s.id),
                        edges: prev.edges.filter((e) => e.solidId !== s.id),
                      }))
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Analytic Oxyz Drawer (Planes, Lines, Spheres + Live Intersections) */}
      {oxyzDrawerOpen && (
        <div
          className={`canvas3d-card${pointsDrawerOpen ? ' is-shifted' : ''}`}
          id="canvas3d-oxyz-card"
        >
          <div className="card-header">
            <span className="card-title">Giải tích Oxyz</span>
            <button type="button" className="card-close-btn" onClick={() => setOxyzDrawerOpen(false)}>
              <X size={14} />
            </button>
          </div>
          <div className="oxy-mode-tabs">
            <button
              type="button"
              className={`oxy-tab${oxyzTab === 'plane' ? ' is-active' : ''}`}
              onClick={() => setOxyzTab('plane')}
            >
              Mặt phẳng
            </button>
            <button
              type="button"
              className={`oxy-tab${oxyzTab === 'line' ? ' is-active' : ''}`}
              onClick={() => setOxyzTab('line')}
            >
              Đường thẳng
            </button>
            <button
              type="button"
              className={`oxy-tab${oxyzTab === 'sphere' ? ' is-active' : ''}`}
              onClick={() => setOxyzTab('sphere')}
            >
              Mặt cầu
            </button>
          </div>

          {oxyzTab === 'plane' && (
            <form className="fx-add-row" onSubmit={handleAddPlane}>
              <input
                id="c3d-plane-input"
                className="fx-input"
                value={planeEqInput}
                onChange={(e) => setPlaneEqInput(e.target.value)}
                placeholder="Ax + By + Cz + D = 0"
              />
              <button type="submit" id="c3d-add-plane-btn" className="fx-add-btn" title="Thêm mặt phẳng">
                <Plus size={14} />
              </button>
            </form>
          )}

          {oxyzTab === 'line' && (
            <form className="c3d-stack" onSubmit={handleAddLine}>
              <div className="c3d-form-row">
                <span className="c3d-mini-lbl">M₀</span>
                {lineOrigin.map((v, i) => (
                  <input
                    key={i}
                    className="c3d-in"
                    value={v}
                    onChange={(e) => setLineOrigin((p) => p.map((x, idx) => (idx === i ? e.target.value : x)))}
                  />
                ))}
              </div>
              <div className="c3d-form-row">
                <span className="c3d-mini-lbl">u⃗</span>
                {lineDir.map((v, i) => (
                  <input
                    key={i}
                    className="c3d-in"
                    value={v}
                    onChange={(e) => setLineDir((p) => p.map((x, idx) => (idx === i ? e.target.value : x)))}
                  />
                ))}
                <button type="submit" id="c3d-add-line-btn" className="fx-add-btn" title="Thêm đường thẳng">
                  <Plus size={14} />
                </button>
              </div>
            </form>
          )}

          {oxyzTab === 'sphere' && (
            <form className="c3d-form-row" onSubmit={handleAddSphere}>
              <span className="c3d-mini-lbl">I</span>
              {sphereCenter.map((v, i) => (
                <input
                  key={i}
                  className="c3d-in"
                  value={v}
                  onChange={(e) => setSphereCenter((p) => p.map((x, idx) => (idx === i ? e.target.value : x)))}
                />
              ))}
              <span className="c3d-mini-lbl">R</span>
              <input className="c3d-in" value={sphereRadius} onChange={(e) => setSphereRadius(e.target.value)} />
              <button type="submit" id="c3d-add-sphere-btn" className="fx-add-btn" title="Thêm mặt cầu">
                <Plus size={14} />
              </button>
            </form>
          )}

          {/* Active analytic objects list */}
          <div className="c3d-item-list">
            {scene.planes.map((pl) => (
              <div key={pl.id} className="fx-item">
                <span className="fx-swatch" style={{ background: pl.color }} />
                <span className="fx-expr">
                  {pl.name}: {formatPlaneEq(pl)}
                </span>
                <button
                  type="button"
                  className="fx-icon-btn"
                  onClick={() =>
                    onChangeScene((prev) => ({
                      ...prev,
                      planes: prev.planes.filter((x) => x.id !== pl.id),
                    }))
                  }
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            {scene.lines.map((ln) => (
              <div key={ln.id} className="fx-item">
                <span className="fx-swatch" style={{ background: ln.color }} />
                <span className="fx-expr">
                  {ln.name}: {formatVec3(ln.point)} + t{formatVec3(ln.dir)}
                </span>
                <button
                  type="button"
                  className="fx-icon-btn"
                  onClick={() =>
                    onChangeScene((prev) => ({
                      ...prev,
                      lines: prev.lines.filter((x) => x.id !== ln.id),
                    }))
                  }
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            {scene.spheres.map((sp) => (
              <div key={sp.id} className="fx-item">
                <span className="fx-swatch" style={{ background: sp.color }} />
                <span className="fx-expr">
                  {sp.name}: {formatSphereEq(sp)}
                </span>
                <button
                  type="button"
                  className="fx-icon-btn"
                  onClick={() =>
                    onChangeScene((prev) => ({
                      ...prev,
                      spheres: prev.spheres.filter((x) => x.id !== sp.id),
                    }))
                  }
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>

          {/* Highlighted Intersections Readout */}
          {intersections.length > 0 && (
            <div className="c3d-intersections" id="canvas3d-intersections-list">
              <div className="c3d-inter-title">Giao điểm &amp; Giao tuyến nổi bật</div>
              {intersections.map((it) => (
                <div key={it.id} className="c3d-inter-row">
                  <span className="fx-swatch" style={{ background: it.color }} />
                  <span>{it.detail}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Top-right 3D badge */}
      <div className="canvas-info-badge" aria-live="polite">
        <span>{isNarrow ? '3D Oxyz' : 'Oxyz 3D • Nét đứt khuất'}</span>
      </div>

      {/* Feedback Toast */}
      {toastMsg && (
        <div className="canvas-hint-pill" aria-live="polite">
          {toastMsg}
        </div>
      )}

      {/* StarNote Minimalist Bottom-Center Floating Pill Toolbar */}
      <div className="starnote-toolbar-wrap" ref={toolbarWrapRef}>
        <div className="starnote-toolbar" role="toolbar" aria-label="Thanh công cụ không gian 3D">
          <button
            type="button"
            id="c3d-tool-solids"
            className={`toolbar-btn${activePopover === 'solids' ? ' is-active' : ''}`}
            title="Tạo nhanh khối không gian (Chóp, Lăng trụ, Hình hộp, Cầu, Nón, Trụ)"
            aria-label="Tạo nhanh khối 3D"
            onClick={() => setActivePopover((p) => (p === 'solids' ? 'none' : 'solids'))}
          >
            <Box size={16} />
          </button>

          <button
            type="button"
            id="c3d-tool-points"
            className={`toolbar-btn${pointsDrawerOpen ? ' is-toggled' : ''}`}
            title="Chấm điểm, nối cạnh & quản lý khối"
            aria-label="Điểm và nối cạnh 3D"
            onClick={() => setPointsDrawerOpen((v) => !v)}
          >
            <GitCommitHorizontal size={16} />
          </button>

          <button
            type="button"
            id="c3d-tool-oxyz"
            className={`toolbar-btn${oxyzDrawerOpen ? ' is-toggled' : ''}`}
            title="Giải tích Oxyz (Mặt phẳng, Đường thẳng, Mặt cầu & Giao tuyến)"
            aria-label="Giải tích Oxyz"
            onClick={() => setOxyzDrawerOpen((v) => !v)}
          >
            <Layers size={16} />
          </button>

          <button
            type="button"
            id="c3d-tool-dashed"
            className={`toolbar-btn${opts.showHiddenDashed ? ' is-toggled' : ''}`}
            title="Chế độ nét đứt tự động cho cạnh khuất"
            aria-label="Bật tắt nét đứt tự động cạnh khuất"
            onClick={() => setOpts((o) => ({ ...o, showHiddenDashed: !o.showHiddenDashed }))}
          >
            <Compass size={16} />
          </button>

          <span className="toolbar-sep" aria-hidden="true" />

          <button
            type="button"
            id="c3d-tool-undo"
            className="toolbar-btn"
            disabled={!canUndo}
            title="Hoàn tác"
            onClick={onUndo}
          >
            <Undo2 size={15} />
          </button>

          {!isNarrow && (
            <>
              <button
                type="button"
                id="c3d-tool-redo"
                className="toolbar-btn"
                disabled={!canRedo}
                title="Làm lại"
                onClick={onRedo}
              >
                <Redo2 size={15} />
              </button>
              <button
                type="button"
                id="c3d-tool-reset-cam"
                className="toolbar-btn"
                title="Đưa góc nhìn 3D về mặc định"
                onClick={handleResetCamera}
              >
                <RotateCcw size={15} />
              </button>
            </>
          )}

          <button
            type="button"
            id="c3d-tool-more"
            className={`toolbar-btn${activePopover === 'more' ? ' is-toggled' : ''}`}
            title="Tùy chọn hiển thị 3D"
            aria-label="Tùy chọn 3D"
            onClick={() => setActivePopover((p) => (p === 'more' ? 'none' : 'more'))}
          >
            <MoreHorizontal size={16} />
          </button>
        </div>

        {/* StarNote Quick Solid Creator Popover */}
        {activePopover === 'solids' && (
          <div className="starnote-overflow-menu starnote-geo-grid" id="c3d-solids-popover" role="menu">
            {SOLID_MENU_ITEMS.map((item) => (
              <button
                key={item.kind}
                type="button"
                id={`c3d-add-${item.kind}`}
                className="overflow-item"
                onClick={() => handleAddSolid(item.kind)}
              >
                <Box size={14} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Overflow (...) Display Toggles */}
        {activePopover === 'more' && (
          <div className="starnote-overflow-menu" role="menu">
            {isNarrow && (
              <div className="overflow-quick-row">
                <button type="button" className="toolbar-btn" disabled={!canRedo} title="Làm lại" onClick={onRedo}>
                  <Redo2 size={15} />
                </button>
                <button type="button" className="toolbar-btn" title="Đặt lại góc nhìn" onClick={handleResetCamera}>
                  <RotateCcw size={15} />
                </button>
              </div>
            )}
            <button
              type="button"
              className={`overflow-item${opts.showHiddenDashed ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showHiddenDashed: !o.showHiddenDashed }))}
            >
              <span>{opts.showHiddenDashed ? '✓' : '○'} Nét đứt tự động cạnh khuất</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showVertexLabels ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showVertexLabels: !o.showVertexLabels }))}
            >
              <span>{opts.showVertexLabels ? '✓' : '○'} Nhãn đỉnh (S, A, B, C...)</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showFaces ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showFaces: !o.showFaces }))}
            >
              <span>{opts.showFaces ? '✓' : '○'} Mặt khối bán trong suốt</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showAxes ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showAxes: !o.showAxes }))}
            >
              <span>{opts.showAxes ? '✓' : '○'} Hệ trục Oxyz</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showGridOxy ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showGridOxy: !o.showGridOxy }))}
            >
              <span>{opts.showGridOxy ? '✓' : '○'} Lưới mặt phẳng Oxy</span>
            </button>
            <button
              type="button"
              className={`overflow-item${opts.showIntersections ? ' is-on' : ''}`}
              onClick={() => setOpts((o) => ({ ...o, showIntersections: !o.showIntersections }))}
            >
              <span>{opts.showIntersections ? '✓' : '○'} Nổi bật giao điểm / giao tuyến</span>
            </button>
            <button type="button" className="overflow-item overflow-item--danger" onClick={handleClear3D}>
              <Trash2 size={14} />
              <span>Xóa toàn bộ 3D</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
