import { EnterCommitInput } from './EnterCommitInput';
import React, { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MATERIAL_PALETTE } from '../core/catalog';
import { getMaterialTextureUrl, subscribeFactoryConfig } from '../core/factoryConfig';

const materialImageTextureCache = new Map<string, THREE.Texture>();

function getOrLoadMaterialTexture(url: string): THREE.Texture {
  let tex = materialImageTextureCache.get(url);
  if (!tex) {
    tex = new THREE.TextureLoader().load(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    // ExtrudeGeometry UV 座標單位為 mm，設定 1/600 讓每張貼圖對應 600mm×600mm 實體比例
    tex.repeat.set(1 / 600, 1 / 600);
    tex.colorSpace = THREE.SRGBColorSpace;
    materialImageTextureCache.set(url, tex);
  }
  return tex;
}
import { expandHardwareHoles } from '../core/hardware';
import type { CabinetPanelNode, CornerPos, EdgeSide, FaceSide, PanelRecipe } from '../core/types';
import {
  computeAxisDistance,
  computeSnapCandidateFromBox,
  extractPanelGrooveSnapPointsLocal,
  extractPanelHoleCentersLocal,
  projectSnapOntoDragAxis,
  type SnapKind,
  type SnappedPoint,
} from '../geometry/measureSnap';
import {
  buildPanelGroup,
  createPanelMaterial,
  disposeObject3D,
} from '../geometry/panelGeometry';

export type ViewMode = 'cabinet' | 'panel';
export type ViewportRenderMode = 'solid' | 'solid_wireframe' | 'xray';

export interface HotspotSelection {
  kind: 'edge' | 'corner' | 'face';
  edge?: EdgeSide;
  corner?: CornerPos;
  face?: FaceSide;
}

export type MachiningHighlightTarget =
  | { kind: 'hardware'; groupId: string; paramKey?: string; holeId?: string }
  | { kind: 'feature'; featureId: string }
  | {
      kind: 'zone';
      zoneId: string;
      zoneIndex: number;
      bayIndex?: number;
      centerX?: number;
      centerZ?: number;
      bottomY: number;
      height: number;
      innerW: number;
      innerD: number;
    }
  | null;

interface Viewport3DProps {
  viewMode: ViewMode;
  panels: CabinetPanelNode[];
  selectedPartId: string;
  selectedUnitId?: string;
  cameraFitKey?: string;
  explodedFactor: number;
  xrayMode: boolean;
  renderMode?: ViewportRenderMode;
  hideDoors?: boolean;
  measureMode?: boolean;
  hotspot: HotspotSelection;
  highlightTarget?: MachiningHighlightTarget;
  onSelectPanel: (partId: string, unitId?: string) => void;
  onFocusPanel: (partId: string, unitId?: string) => void;
  onSelectHotspot: (hotspot: HotspotSelection) => void;
  onResizePanelFromEdge?: (
    partId: string,
    edge: EdgeSide,
    nextSizeMm: number,
    stepDeltaMm: number,
    unitId?: string,
  ) => void;
  onMovePanelDelta?: (
    partId: string,
    unitId: string | undefined,
    deltaWorld: [number, number, number],
  ) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onExitMeasureMode?: () => void;
}

const SNAP_SVG_CURSORS = {
  point: `url("data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect x="9" y="9" width="14" height="14" fill="none" stroke="#22d3ee" stroke-width="2"/><circle cx="16" cy="16" r="3" fill="#22d3ee"/><path d="M16 2v5M16 25v5M2 16h5M25 16h5" stroke="#22d3ee" stroke-width="1.5"/></svg>',
  )}") 16 16, crosshair`,
  line: `url("data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><line x1="5" y1="27" x2="27" y2="5" stroke="#fbbf24" stroke-width="2.5"/><line x1="11" y1="11" x2="21" y2="21" stroke="#fbbf24" stroke-width="2"/><circle cx="16" cy="16" r="2.5" fill="#fef08a"/></svg>',
  )}") 16 16, crosshair`,
  face: `url("data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><polygon points="9,8 26,8 23,24 6,24" fill="rgba(52,211,153,0.22)" stroke="#34d399" stroke-width="2"/><circle cx="16" cy="16" r="2.5" fill="#34d399"/></svg>',
  )}") 16 16, crosshair`,
} as const;

function snapKindToCategory(kind: SnapKind | 'magnetic_face'): 'point' | 'line' | 'face' {
  if (kind === 'edge_line') return 'line';
  if (kind === 'surface' || kind === 'magnetic_face') return 'face';
  return 'point';
}

const OPPOSITE_EDGE: Record<EdgeSide, EdgeSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

interface PanelWorldBounds {
  partId: string;
  leftX: number;
  rightX: number;
  bottomY: number;
  topY: number;
}

interface EdgeDragState {
  edge: EdgeSide;
  partId: string;
  unitId?: string;
  startScreenX: number;
  startScreenY: number;
  startSizeMm: number;
  startWorldPoint: THREE.Vector3;
  startEdgeWorldPoint: THREE.Vector3;
  dragAxisWorld: THREE.Vector3;
  dragPlane: THREE.Plane;
}

type MoveArrowKey = 'front' | 'back' | 'up' | 'down' | 'left' | 'right';

interface FaceMoveSpec {
  dirKey: MoveArrowKey;
  dirLocal: [number, number, number];
  refHalfSpan: number;
  label: string;
}

interface FaceMoveDragState {
  dirKey: MoveArrowKey;
  label: string;
  partId: string;
  unitId?: string;
  startScreenX: number;
  startScreenY: number;
  startWorldPoint: THREE.Vector3;
  startFaceWorldPoint: THREE.Vector3;
  moveAxisWorld: THREE.Vector3;
  dragPlane: THREE.Plane;
  lastAppliedDeltaMm: number;
  baseSessionDeltaMm: number;
}

interface MoveFloatingBoxState {
  partId: string;
  unitId?: string;
  dirKey: MoveArrowKey;
  label: string;
  moveAxisWorld: [number, number, number];
  sessionDeltaMm: number;
  snapLabel: string | null;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  viewMode,
  panels,
  selectedPartId,
  selectedUnitId,
  cameraFitKey,
  explodedFactor,
  xrayMode,
  renderMode,
  hideDoors = false,
  measureMode = false,
  hotspot,
  highlightTarget = null,
  onSelectPanel,
  onFocusPanel,
  onSelectHotspot,
  onResizePanelFromEdge,
  onMovePanelDelta,
  onDragStart,
  onDragEnd,
  onExitMeasureMode,
}) => {
  const [textureMapVersion, setTextureMapVersion] = useState(0);

  useEffect(() => {
    return subscribeFactoryConfig(() => {
      setTextureMapVersion((v) => v + 1);
    });
  }, []);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rootGroupRef = useRef<THREE.Group | null>(null);
  const hotspotGroupRef = useRef<THREE.Group | null>(null);
  const measureGroupRef = useRef<THREE.Group | null>(null);
  const lastViewModeRef = useRef<ViewMode | null>(null);
  const lastCameraFitKeyRef = useRef<string | null>(null);
  const lastFocusPartRef = useRef<string | null>(null);

  const measureModeRef = useRef<boolean>(measureMode);
  measureModeRef.current = measureMode;
  const hoverSnapRef = useRef<SnappedPoint | null>(null);
  const measurePointsRef = useRef<{ p1: SnappedPoint | null; p2: SnappedPoint | null }>({
    p1: null,
    p2: null,
  });
  const measureDownRef = useRef<{ x: number; y: number } | null>(null);

  const [measureP1, setMeasureP1] = useState<SnappedPoint | null>(null);
  const [measureP2, setMeasureP2] = useState<SnappedPoint | null>(null);
  const [hoverSnap, setHoverSnap] = useState<SnappedPoint | null>(null);
  const [snapPointSizePx, setSnapPointSizePx] = useState<number>(10);
  const snapPointSizePxRef = useRef<number>(10);
  snapPointSizePxRef.current = snapPointSizePx;
  const [snapRadiusMm, setSnapRadiusMm] = useState<number>(32);
  const snapRadiusMmRef = useRef<number>(32);
  snapRadiusMmRef.current = snapRadiusMm;
  const [dragSnapEnabled, setDragSnapEnabled] = useState<boolean>(true);
  const dragSnapEnabledRef = useRef<boolean>(true);
  dragSnapEnabledRef.current = dragSnapEnabled;
  const [dragSnapLabel, setDragSnapLabel] = useState<string | null>(null);

  const boundsRef = useRef<PanelWorldBounds | null>(null);
  const activePanelTransformRef = useRef<{
    centerWorld: THREE.Vector3;
    quaternion: THREE.Quaternion;
    width: number;
    length: number;
    thickness: number;
  } | null>(null);

  const dragStateRef = useRef<EdgeDragState | null>(null);
  const faceDragStateRef = useRef<FaceMoveDragState | null>(null);
  const emptyPointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const [isDraggingEdge, setIsDraggingEdge] = useState<EdgeSide | null>(null);
  const [showFloatingBox, setShowFloatingBox] = useState<boolean>(false);
  const showFloatingBoxRef = useRef<boolean>(false);
  const userPinnedBoxPosRef = useRef<{ x: number; y: number } | null>(null);
  const boxDragRef = useRef<{
    startMouseX: number;
    startMouseY: number;
    startBoxX: number;
    startBoxY: number;
  } | null>(null);
  const [inputDraft, setInputDraft] = useState<string>('');
  const [moveFloatingBox, setMoveFloatingBox] = useState<MoveFloatingBoxState | null>(null);
  const moveFloatingBoxRef = useRef<MoveFloatingBoxState | null>(null);
  const [moveInputDraft, setMoveInputDraft] = useState<string>('0');
  const [floatingScreenPos, setFloatingScreenPos] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [cursorSnapBadge, setCursorSnapBadge] = useState<{
    x: number;
    y: number;
    category: 'point' | 'line' | 'face';
    detail: string;
  } | null>(null);

  useEffect(() => {
    showFloatingBoxRef.current = false;
    setShowFloatingBox(false);
    moveFloatingBoxRef.current = null;
    setMoveFloatingBox(null);
  }, [viewMode, selectedPartId, selectedUnitId]);

  const targetNode =
    panels.find(
      (p) =>
        p.recipe.part_id === selectedPartId &&
        (!p.unitId || !selectedUnitId || p.unitId === selectedUnitId),
    ) ?? panels[0];
  const activeEdge: EdgeSide = hotspot.edge ?? 'top';
  const isLengthEdge = activeEdge === 'top' || activeEdge === 'bottom';
  const currentEdgeDimension = targetNode
    ? isLengthEdge
      ? targetNode.recipe.dimensions.length
      : targetNode.recipe.dimensions.width
    : 0;

  const lastAppliedSizeRef = useRef<number>(currentEdgeDimension);

  useEffect(() => {
    setInputDraft(String(Math.round(currentEdgeDimension * 10) / 10));
    if (!dragStateRef.current) {
      lastAppliedSizeRef.current = currentEdgeDimension;
    }
  }, [currentEdgeDimension, activeEdge, selectedPartId, selectedUnitId]);

  const callbacksRef = useRef({
    onSelectPanel,
    onFocusPanel,
    onSelectHotspot,
    onResizePanelFromEdge,
    onMovePanelDelta,
    onDragStart,
    onDragEnd,
    selectedPartId,
    selectedUnitId,
    viewMode,
    currentEdgeDimension,
  });
  callbacksRef.current = {
    onSelectPanel,
    onFocusPanel,
    onSelectHotspot,
    onResizePanelFromEdge,
    onMovePanelDelta,
    onDragStart,
    onDragEnd,
    selectedPartId,
    selectedUnitId,
    viewMode,
    currentEdgeDimension,
  };

  const applyAnchoredResize = (edge: EdgeSide, rawSizeMm: number) => {
    const partId = callbacksRef.current.selectedPartId;
    if (!partId) return;
    const minSize = 40;
    const maxSize = edge === 'top' || edge === 'bottom' ? 2400 : 1500;
    const clamped = Math.max(minSize, Math.min(maxSize, Math.round(rawSizeMm * 10) / 10));
    const stepDeltaMm = Math.round((clamped - lastAppliedSizeRef.current) * 10) / 10;
    if (Math.abs(stepDeltaMm) < 0.01) return;
    lastAppliedSizeRef.current = clamped;
    setInputDraft(String(clamped));

    if (callbacksRef.current.viewMode === 'panel' && boundsRef.current) {
      const b = boundsRef.current;
      if (edge === 'top') {
        b.topY = b.bottomY + clamped;
      } else if (edge === 'bottom') {
        b.bottomY = b.topY - clamped;
      } else if (edge === 'right') {
        b.rightX = b.leftX + clamped;
      } else if (edge === 'left') {
        b.leftX = b.rightX - clamped;
      }
    }

    callbacksRef.current.onResizePanelFromEdge?.(
      partId,
      edge,
      clamped,
      stepDeltaMm,
      callbacksRef.current.selectedUnitId,
    );
  };

  const applyAnchoredResizeRef = useRef(applyAnchoredResize);
  applyAnchoredResizeRef.current = applyAnchoredResize;

  const projectWorldPointToFloatingSpot = (worldPt: THREE.Vector3) => {
    if (userPinnedBoxPosRef.current) {
      setFloatingScreenPos(userPinnedBoxPosRef.current);
      return;
    }
    const container = containerRef.current;
    const camera = cameraRef.current;
    if (!container || !camera) return;
    const proj = worldPt.clone().project(camera);
    const w = container.clientWidth;
    const h = container.clientHeight;
    const sx = Math.round(Math.max(130, Math.min(w - 130, (proj.x * 0.5 + 0.5) * w - 70)));
    const sy = Math.round(Math.max(54, Math.min(h - 54, (-proj.y * 0.5 + 0.5) * h - 56)));
    setFloatingScreenPos({ x: sx, y: sy });
  };

  const openFloatingBoxAtInitialSpot = () => {
    if (moveFloatingBoxRef.current) {
      moveFloatingBoxRef.current = null;
      setMoveFloatingBox(null);
    }
    if (showFloatingBoxRef.current) return;
    showFloatingBoxRef.current = true;
    setShowFloatingBox(true);

    const tf = activePanelTransformRef.current;
    if (!tf) return;

    const halfW = tf.width / 2;
    const halfL = tf.length / 2;
    const localPt = new THREE.Vector3();
    if (activeEdge === 'top') localPt.set(0, halfL + 22, 0);
    else if (activeEdge === 'bottom') localPt.set(0, -halfL - 22, 0);
    else if (activeEdge === 'left') localPt.set(-halfW - 22, 0, 0);
    else localPt.set(halfW + 22, 0, 0);

    const worldPt = localPt.applyQuaternion(tf.quaternion).add(tf.centerWorld);
    projectWorldPointToFloatingSpot(worldPt);
  };
  const openFloatingBoxRef = useRef(openFloatingBoxAtInitialSpot);
  openFloatingBoxRef.current = openFloatingBoxAtInitialSpot;

  const openMoveFloatingBox = (
    nextState: MoveFloatingBoxState,
    anchorWorldPt: THREE.Vector3,
  ) => {
    if (showFloatingBoxRef.current) {
      showFloatingBoxRef.current = false;
      setShowFloatingBox(false);
    }
    const wasOpenForSameAxis =
      moveFloatingBoxRef.current &&
      moveFloatingBoxRef.current.partId === nextState.partId &&
      moveFloatingBoxRef.current.dirKey === nextState.dirKey;
    moveFloatingBoxRef.current = nextState;
    setMoveFloatingBox(nextState);
    setMoveInputDraft(String(nextState.sessionDeltaMm));
    if (!wasOpenForSameAxis) {
      projectWorldPointToFloatingSpot(anchorWorldPt);
    }
  };
  const openMoveFloatingBoxRef = useRef(openMoveFloatingBox);
  openMoveFloatingBoxRef.current = openMoveFloatingBox;

  const applyMoveSessionDelta = (rawTargetMm: number) => {
    const cur = moveFloatingBoxRef.current;
    if (!cur || !Number.isFinite(rawTargetMm)) return;
    const targetMm = Math.round(rawTargetMm * 10) / 10;
    const stepMm = Math.round((targetMm - cur.sessionDeltaMm) * 10) / 10;
    if (Math.abs(stepMm) > 0.001) {
      const [ax, ay, az] = cur.moveAxisWorld;
      callbacksRef.current.onMovePanelDelta?.(cur.partId, cur.unitId, [
        ax * stepMm,
        ay * stepMm,
        az * stepMm,
      ]);
    }
    const updated: MoveFloatingBoxState = { ...cur, sessionDeltaMm: targetMm };
    moveFloatingBoxRef.current = updated;
    setMoveFloatingBox(updated);
    setMoveInputDraft(String(targetMm));
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      10,
      35000,
    );
    camera.position.set(1400, 1200, 1800);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.zoomToCursor = true;
    controls.minDistance = 20;
    controls.target.set(0, 400, 0);
    controlsRef.current = controls;

    const hemi = new THREE.HemisphereLight('#f8fafc', '#334155', 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.25);
    keyLight.position.set(1500, 2600, 1800);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 200;
    keyLight.shadow.camera.far = 7000;
    const d = 1800;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#bae6fd', 0.45);
    fillLight.position.set(-1500, 800, -1200);
    scene.add(fillLight);

    const grid = new THREE.GridHelper(8000, 40, '#475569', '#1e293b');
    scene.add(grid);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);
    rootGroupRef.current = rootGroup;

    const hotspotGroup = new THREE.Group();
    scene.add(hotspotGroup);
    hotspotGroupRef.current = hotspotGroup;

    const measureGroup = new THREE.Group();
    scene.add(measureGroup);
    measureGroupRef.current = measureGroup;

    const snapDotTexture = (() => {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, 64, 64);
        ctx.beginPath();
        ctx.arc(32, 32, 26, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(15,23,42,0.75)';
        ctx.stroke();
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.needsUpdate = true;
      return tex;
    })();

    const createScreenSizedSnapSphere = (
      pt: [number, number, number],
      color: string,
      pixelDiameter: number,
    ) => {
      const geom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...pt)]);
      const mat = new THREE.PointsMaterial({
        color,
        size: pixelDiameter * renderer.getPixelRatio(),
        sizeAttenuation: false,
        map: snapDotTexture,
        alphaTest: 0.1,
        transparent: true,
        depthTest: false,
      });
      mat.userData = { sharedMap: true };
      const points = new THREE.Points(geom, mat);
      points.renderOrder = 999;
      return points;
    };

    const rebuildMeasureVisuals = () => {
      disposeObject3D(measureGroup);
      measureGroup.clear();
      if (!measureModeRef.current) return;

      const addSphere = (pt: [number, number, number], color: string, pixelDiameter: number) => {
        measureGroup.add(createScreenSizedSnapSphere(pt, color, pixelDiameter));
      };

      const addLine = (
        a: [number, number, number],
        b: [number, number, number],
        color: string,
      ) => {
        const geom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(...a),
          new THREE.Vector3(...b),
        ]);
        const mat = new THREE.LineBasicMaterial({ color, depthTest: false });
        const line = new THREE.Line(geom, mat);
        line.renderOrder = 998;
        measureGroup.add(line);
      };

      const { p1, p2 } = measurePointsRef.current;
      const hover = hoverSnapRef.current;

      const basePx = snapPointSizePxRef.current;
      if (hover) {
        addSphere(
          hover.point,
          '#22d3ee',
          hover.kind === 'surface' ? Math.max(4, Math.round(basePx * 0.7)) : basePx,
        );
      }
      if (p1) {
        addSphere(p1.point, '#10b981', basePx);
      }
      const targetB = p2 ?? (p1 && hover ? hover : null);
      if (p2) {
        addSphere(p2.point, '#f59e0b', basePx);
      }

      if (p1 && targetB) {
        const a = p1.point;
        const b = targetB.point;
        // Direct line
        addLine(a, b, '#f8fafc');
        // World XYZ orthogonal projection guides: X (red), Y (green), Z (blue)
        const px: [number, number, number] = [b[0], a[1], a[2]];
        const pxy: [number, number, number] = [b[0], b[1], a[2]];
        if (Math.abs(b[0] - a[0]) > 0.05) addLine(a, px, '#ef4444');
        if (Math.abs(b[1] - a[1]) > 0.05) addLine(px, pxy, '#22c55e');
        if (Math.abs(b[2] - a[2]) > 0.05) addLine(pxy, b, '#3b82f6');
      }
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const planeIntersect = new THREE.Vector3();

    const setPointerFromEvent = (e: MouseEvent | PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
    };

    const getHit = (e: MouseEvent | PointerEvent) => {
      setPointerFromEvent(e);

      if (hotspotGroup.children.length > 0) {
        const hsHits = raycaster.intersectObjects(hotspotGroup.children, true);
        if (hsHits.length > 0) {
          let obj: THREE.Object3D | null = hsHits[0].object;
          while (obj && !obj.userData?.hotspot && !obj.userData?.faceMove) {
            obj = obj.parent;
          }
          const fm = obj?.userData?.faceMove as FaceMoveSpec | undefined;
          if (fm) return { type: 'face_move' as const, spec: fm, point: hsHits[0].point };
          const hs = obj?.userData?.hotspot as HotspotSelection | undefined;
          if (hs) return { type: 'hotspot' as const, hotspot: hs, point: hsHits[0].point };
        }
      }

      const panelHits = raycaster.intersectObjects(rootGroup.children, true);
      if (panelHits.length > 0) {
        let obj: THREE.Object3D | null = panelHits[0].object;
        while (obj && !obj.userData?.partId) {
          obj = obj.parent;
        }
        if (obj?.userData?.partId) {
          return {
            type: 'panel' as const,
            partId: obj.userData.partId as string,
            unitId: obj.userData.unitId as string | undefined,
          };
        }
      }
      return null;
    };

    const getMeasureSnapHit = (
      e: MouseEvent | PointerEvent,
      excludePartId?: string,
      excludeUnitId?: string,
    ): SnappedPoint | null => {
      setPointerFromEvent(e);
      const hits = raycaster.intersectObjects(rootGroup.children, true);
      for (const h of hits) {
        if (
          !(h.object instanceof THREE.Mesh) ||
          (!h.object.userData?.isMainPanelMesh && !h.object.userData?.isDrillHoleMesh)
        ) {
          continue;
        }
        let obj: THREE.Object3D | null = h.object;
        while (obj && !obj.userData?.partId) {
          obj = obj.parent;
        }
        if (!obj?.userData?.partId) continue;
        const hitPartId = obj.userData.partId as string;
        const hitUnitId = obj.userData.unitId as string | undefined;
        if (
          excludePartId &&
          hitPartId === excludePartId &&
          (!excludeUnitId || !hitUnitId || hitUnitId === excludeUnitId)
        ) {
          continue;
        }
        const mainMesh = h.object.userData?.isMainPanelMesh
          ? h.object
          : obj.children.find(
              (c): c is THREE.Mesh =>
                c instanceof THREE.Mesh && Boolean(c.userData?.isMainPanelMesh),
            );
        if (!mainMesh) continue;
        const geom = mainMesh.geometry;
        if (!geom.boundingBox) geom.computeBoundingBox();
        if (!geom.boundingBox) continue;
        mainMesh.updateWorldMatrix(true, false);
        const hitRecipe = obj.userData.recipe as PanelRecipe | undefined;
        const holeCentersLocal =
          (obj.userData.holeCentersLocal as THREE.Vector3[] | undefined) ??
          (hitRecipe ? extractPanelHoleCentersLocal(hitRecipe) : undefined);
        const grooveSnapPointsLocal =
          hitRecipe ? extractPanelGrooveSnapPointsLocal(hitRecipe) : undefined;
        return computeSnapCandidateFromBox(
          geom.boundingBox.min,
          geom.boundingBox.max,
          mainMesh.matrixWorld,
          h.point,
          snapRadiusMmRef.current,
          hitPartId,
          holeCentersLocal,
          grooveSnapPointsLocal,
        );
      }
      return null;
    };

    const drawDragSnapGuide = (snapPt: [number, number, number], alignedEdgePt: THREE.Vector3) => {
      disposeObject3D(measureGroup);
      measureGroup.clear();
      measureGroup.add(createScreenSizedSnapSphere(snapPt, '#22d3ee', snapPointSizePxRef.current));

      const geom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(...snapPt),
        alignedEdgePt,
      ]);
      const line = new THREE.Line(
        geom,
        new THREE.LineBasicMaterial({ color: '#22d3ee', depthTest: false }),
      );
      line.renderOrder = 998;
      measureGroup.add(line);
    };

    const findMagneticAxisSnap = (
      startRefWorld: THREE.Vector3,
      axisWorld: THREE.Vector3,
      rawDeltaMm: number,
      excludePartId: string,
      excludeUnitId: string | undefined,
    ): { deltaMm: number; snapPt: [number, number, number]; label: string } | null => {
      let bestDiff = 10;
      let best: { deltaMm: number; snapPt: [number, number, number]; label: string } | null = null;
      const tmpBox = new THREE.Box3();
      const corners = [new THREE.Vector3(), new THREE.Vector3()];
      for (const child of rootGroup.children) {
        const cPartId = child.userData?.partId as string | undefined;
        const cUnitId = child.userData?.unitId as string | undefined;
        if (!cPartId) continue;
        if (
          cPartId === excludePartId &&
          (!excludeUnitId || !cUnitId || cUnitId === excludeUnitId)
        ) {
          continue;
        }
        const mainMesh = child.children.find(
          (sub): sub is THREE.Mesh =>
            sub instanceof THREE.Mesh && Boolean(sub.userData?.isMainPanelMesh),
        );
        if (!mainMesh) continue;
        tmpBox.setFromObject(mainMesh);
        if (tmpBox.isEmpty()) continue;
        corners[0].copy(tmpBox.min);
        corners[1].copy(tmpBox.max);
        for (const c of corners) {
          const candDelta = c.clone().sub(startRefWorld).dot(axisWorld);
          const diff = Math.abs(candDelta - rawDeltaMm);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = {
              deltaMm: candDelta,
              snapPt: [
                Math.round(c.x * 10) / 10,
                Math.round(c.y * 10) / 10,
                Math.round(c.z * 10) / 10,
              ],
              label: '對齊面',
            };
          }
        }
      }
      return best;
    };

    const applySnapCursorFeedback = (
      e: PointerEvent,
      kind: SnapKind | 'magnetic_face' | null,
      detailLabel: string | null,
      fallbackCursor = '',
    ) => {
      if (!kind || !detailLabel) {
        renderer.domElement.style.cursor = fallbackCursor;
        setCursorSnapBadge(null);
        return;
      }
      const category = snapKindToCategory(kind);
      renderer.domElement.style.cursor = SNAP_SVG_CURSORS[category];
      const rect = renderer.domElement.getBoundingClientRect();
      setCursorSnapBadge({
        x: Math.round(e.clientX - rect.left),
        y: Math.round(e.clientY - rect.top),
        category,
        detail: detailLabel,
      });
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (measureModeRef.current) {
        measureDownRef.current = { x: e.clientX, y: e.clientY };
        return;
      }
      const hit = getHit(e);
      if (hit?.type === 'face_move' && activePanelTransformRef.current) {
        emptyPointerDownRef.current = null;
        const tf = activePanelTransformRef.current;
        const { spec } = hit;
        const moveAxisWorld = new THREE.Vector3(...spec.dirLocal)
          .applyQuaternion(tf.quaternion)
          .normalize();
        const camDir = new THREE.Vector3();
        camera.getWorldDirection(camDir);
        const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, hit.point);
        const startFaceWorldPoint = tf.centerWorld
          .clone()
          .addScaledVector(moveAxisWorld, spec.refHalfSpan);

        const existingBox = moveFloatingBoxRef.current;
        const baseSessionDeltaMm =
          existingBox &&
          existingBox.partId === callbacksRef.current.selectedPartId &&
          existingBox.unitId === callbacksRef.current.selectedUnitId &&
          existingBox.dirKey === spec.dirKey
            ? existingBox.sessionDeltaMm
            : 0;

        faceDragStateRef.current = {
          dirKey: spec.dirKey,
          label: spec.label,
          partId: callbacksRef.current.selectedPartId,
          unitId: callbacksRef.current.selectedUnitId,
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startWorldPoint: hit.point.clone(),
          startFaceWorldPoint,
          moveAxisWorld,
          dragPlane,
          lastAppliedDeltaMm: 0,
          baseSessionDeltaMm,
        };
        controls.enabled = false;
        callbacksRef.current.onDragStart?.();
        renderer.domElement.setPointerCapture(e.pointerId);
        e.stopPropagation();
        return;
      }
      if (hit?.type === 'hotspot') {
        emptyPointerDownRef.current = null;
        callbacksRef.current.onSelectHotspot(hit.hotspot);
        if (hit.hotspot.kind === 'edge' && hit.hotspot.edge && activePanelTransformRef.current) {
          const edge = hit.hotspot.edge;
          const tf = activePanelTransformRef.current;
          const localAxis = new THREE.Vector3(
            edge === 'right' ? 1 : edge === 'left' ? -1 : 0,
            edge === 'top' ? 1 : edge === 'bottom' ? -1 : 0,
            0,
          );
          const dragAxisWorld = localAxis.applyQuaternion(tf.quaternion).normalize();

          // Use camera-facing plane at hit point so dragging works smoothly from any 3D angle
          const camDir = new THREE.Vector3();
          camera.getWorldDirection(camDir);
          const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, hit.point);

          const startSizeMm =
            edge === 'top' || edge === 'bottom' ? tf.length : tf.width;
          lastAppliedSizeRef.current = startSizeMm;
          const startEdgeWorldPoint = tf.centerWorld
            .clone()
            .addScaledVector(dragAxisWorld, startSizeMm / 2);

          dragStateRef.current = {
            edge,
            partId: callbacksRef.current.selectedPartId,
            unitId: callbacksRef.current.selectedUnitId,
            startScreenX: e.clientX,
            startScreenY: e.clientY,
            startSizeMm,
            startWorldPoint: hit.point.clone(),
            startEdgeWorldPoint,
            dragAxisWorld,
            dragPlane,
          };
          setIsDraggingEdge(edge);
          controls.enabled = false;
          callbacksRef.current.onDragStart?.();
          renderer.domElement.setPointerCapture(e.pointerId);
          e.stopPropagation();
        }
      } else if (hit?.type === 'panel') {
        emptyPointerDownRef.current = null;
        callbacksRef.current.onSelectPanel(hit.partId, hit.unitId);
      } else {
        emptyPointerDownRef.current = { x: e.clientX, y: e.clientY };
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (measureModeRef.current) {
        const snap = getMeasureSnapHit(e);
        hoverSnapRef.current = snap;
        setHoverSnap(snap);
        applySnapCursorFeedback(e, snap?.kind ?? null, snap?.label ?? null, 'grab');
        rebuildMeasureVisuals();
        return;
      }
      const fds = faceDragStateRef.current;
      if (fds) {
        if (Math.hypot(e.clientX - fds.startScreenX, e.clientY - fds.startScreenY) < 2) {
          return;
        }
        setPointerFromEvent(e);
        const directSnap = dragSnapEnabledRef.current
          ? getMeasureSnapHit(e, fds.partId, fds.unitId)
          : null;
        let nextDeltaMm: number | null = null;
        let snapLabel: string | null = null;
        let snapKind: SnapKind | 'magnetic_face' | null = null;
        let guidePt: [number, number, number] | null = null;

        if (directSnap) {
          nextDeltaMm = projectSnapOntoDragAxis(
            fds.startFaceWorldPoint,
            fds.moveAxisWorld,
            directSnap.point,
          );
          snapLabel = directSnap.label;
          snapKind = directSnap.kind;
          guidePt = directSnap.point;
        } else if (raycaster.ray.intersectPlane(fds.dragPlane, planeIntersect)) {
          const rawDelta = planeIntersect
            .clone()
            .sub(fds.startWorldPoint)
            .dot(fds.moveAxisWorld);
          const mag = dragSnapEnabledRef.current
            ? findMagneticAxisSnap(
                fds.startFaceWorldPoint,
                fds.moveAxisWorld,
                rawDelta,
                fds.partId,
                fds.unitId,
              )
            : null;
          if (mag) {
            nextDeltaMm = mag.deltaMm;
            snapLabel = mag.label;
            snapKind = 'magnetic_face';
            guidePt = mag.snapPt;
          } else {
            nextDeltaMm = Math.round(rawDelta * 10) / 10;
          }
        }

        applySnapCursorFeedback(e, snapKind, snapLabel, 'move');

        if (nextDeltaMm !== null) {
          if (guidePt) {
            const alignedFacePt = fds.startFaceWorldPoint
              .clone()
              .addScaledVector(fds.moveAxisWorld, nextDeltaMm);
            drawDragSnapGuide(guidePt, alignedFacePt);
          } else {
            disposeObject3D(measureGroup);

          }

          const totalSessionDelta =
            Math.round((fds.baseSessionDeltaMm + nextDeltaMm) * 10) / 10;
          openMoveFloatingBoxRef.current(
            {
              partId: fds.partId,
              unitId: fds.unitId,
              dirKey: fds.dirKey,
              label: fds.label,
              moveAxisWorld: [
                fds.moveAxisWorld.x,
                fds.moveAxisWorld.y,
                fds.moveAxisWorld.z,
              ],
              sessionDeltaMm: totalSessionDelta,
              snapLabel,
            },
            fds.startFaceWorldPoint,
          );
          const stepMm = nextDeltaMm - fds.lastAppliedDeltaMm;
          if (Math.abs(stepMm) > 0.01) {
            fds.lastAppliedDeltaMm = nextDeltaMm;
            const stepVec = fds.moveAxisWorld.clone().multiplyScalar(stepMm);
            callbacksRef.current.onMovePanelDelta?.(fds.partId, fds.unitId, [
              stepVec.x,
              stepVec.y,
              stepVec.z,
            ]);
          }
        }
        e.stopPropagation();
        return;
      }

      const ds = dragStateRef.current;
      if (ds) {
        if (Math.hypot(e.clientX - ds.startScreenX, e.clientY - ds.startScreenY) < 2) {
          return;
        }
        openFloatingBoxRef.current();
        const fallbackResizeCursor =
          ds.edge === 'top' || ds.edge === 'bottom' ? 'ns-resize' : 'ew-resize';
        setPointerFromEvent(e);
        const directSnap = dragSnapEnabledRef.current
          ? getMeasureSnapHit(e, ds.partId, ds.unitId)
          : null;
        if (directSnap) {
          const snappedDelta = projectSnapOntoDragAxis(
            ds.startEdgeWorldPoint,
            ds.dragAxisWorld,
            directSnap.point,
          );
          const alignedPt = ds.startEdgeWorldPoint
            .clone()
            .addScaledVector(ds.dragAxisWorld, snappedDelta);
          drawDragSnapGuide(directSnap.point, alignedPt);
          setDragSnapLabel(directSnap.label);
          applySnapCursorFeedback(e, directSnap.kind, directSnap.label, fallbackResizeCursor);
          applyAnchoredResizeRef.current(ds.edge, ds.startSizeMm + snappedDelta);
        } else if (raycaster.ray.intersectPlane(ds.dragPlane, planeIntersect)) {
          const deltaWorld = planeIntersect.clone().sub(ds.startWorldPoint);
          let deltaMm = deltaWorld.dot(ds.dragAxisWorld);
          const mag = dragSnapEnabledRef.current
            ? findMagneticAxisSnap(
                ds.startEdgeWorldPoint,
                ds.dragAxisWorld,
                deltaMm,
                ds.partId,
                ds.unitId,
              )
            : null;
          if (mag) {
            deltaMm = mag.deltaMm;
            const alignedPt = ds.startEdgeWorldPoint
              .clone()
              .addScaledVector(ds.dragAxisWorld, deltaMm);
            drawDragSnapGuide(mag.snapPt, alignedPt);
            setDragSnapLabel(mag.label);
            applySnapCursorFeedback(e, 'magnetic_face', mag.label, fallbackResizeCursor);
          } else {
            disposeObject3D(measureGroup);

            setDragSnapLabel(null);
            applySnapCursorFeedback(e, null, null, fallbackResizeCursor);
          }
          applyAnchoredResizeRef.current(ds.edge, ds.startSizeMm + deltaMm);
        }
        e.stopPropagation();
        return;
      }

      setCursorSnapBadge(null);

      const hit = getHit(e);
      const hoveredEdge =
        hit?.type === 'hotspot' && hit.hotspot.kind === 'edge' ? hit.hotspot.edge : undefined;
      hotspotGroup.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh &&
          obj.userData.isEdgeBar &&
          obj.material instanceof THREE.MeshBasicMaterial
        ) {
          const edgeName = obj.userData.hotspot?.edge as EdgeSide | undefined;
          const isHovered = Boolean(hoveredEdge && edgeName === hoveredEdge);
          obj.material.opacity = isHovered
            ? 1
            : ((obj.userData.baseOpacity as number | undefined) ?? 0.08);
        }
      });

      if (hit?.type === 'face_move') {
        renderer.domElement.style.cursor = 'move';
      } else if (hit?.type === 'hotspot' && hit.hotspot.kind === 'edge' && hit.hotspot.edge) {
        const edge = hit.hotspot.edge;
        renderer.domElement.style.cursor =
          edge === 'top' || edge === 'bottom' ? 'ns-resize' : 'ew-resize';
      } else {
        renderer.domElement.style.cursor = '';
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (measureModeRef.current && measureDownRef.current) {
        const dist = Math.hypot(
          e.clientX - measureDownRef.current.x,
          e.clientY - measureDownRef.current.y,
        );
        measureDownRef.current = null;
        if (dist < 5) {
          const snap = getMeasureSnapHit(e);
          if (snap) {
            const cur = measurePointsRef.current;
            if (!cur.p1 || cur.p2) {
              measurePointsRef.current = { p1: snap, p2: null };
              setMeasureP1(snap);
              setMeasureP2(null);
            } else {
              measurePointsRef.current = { p1: cur.p1, p2: snap };
              setMeasureP2(snap);
            }
            rebuildMeasureVisuals();
          }
        }
        return;
      }
      if (faceDragStateRef.current) {
        const fds = faceDragStateRef.current;
        const clickDist = Math.hypot(
          e.clientX - fds.startScreenX,
          e.clientY - fds.startScreenY,
        );
        if (clickDist < 2) {
          openMoveFloatingBoxRef.current(
            {
              partId: fds.partId,
              unitId: fds.unitId,
              dirKey: fds.dirKey,
              label: fds.label,
              moveAxisWorld: [
                fds.moveAxisWorld.x,
                fds.moveAxisWorld.y,
                fds.moveAxisWorld.z,
              ],
              sessionDeltaMm: fds.baseSessionDeltaMm,
              snapLabel: null,
            },
            fds.startFaceWorldPoint,
          );
        } else if (moveFloatingBoxRef.current) {
          const cleared: MoveFloatingBoxState = {
            ...moveFloatingBoxRef.current,
            snapLabel: null,
          };
          moveFloatingBoxRef.current = cleared;
          setMoveFloatingBox(cleared);
        }
        faceDragStateRef.current = null;
        callbacksRef.current.onDragEnd?.();
        setCursorSnapBadge(null);
        renderer.domElement.style.cursor = '';
        disposeObject3D(measureGroup);

        controls.enabled = true;
        if (renderer.domElement.hasPointerCapture(e.pointerId)) {
          renderer.domElement.releasePointerCapture(e.pointerId);
        }
        return;
      }
      if (dragStateRef.current) {
        dragStateRef.current = null;
        callbacksRef.current.onDragEnd?.();
        setIsDraggingEdge(null);
        setDragSnapLabel(null);
        setCursorSnapBadge(null);
        renderer.domElement.style.cursor = '';
        disposeObject3D(measureGroup);

        controls.enabled = true;
        if (renderer.domElement.hasPointerCapture(e.pointerId)) {
          renderer.domElement.releasePointerCapture(e.pointerId);
        }
        return;
      }
      if (emptyPointerDownRef.current) {
        const dist = Math.hypot(
          e.clientX - emptyPointerDownRef.current.x,
          e.clientY - emptyPointerDownRef.current.y,
        );
        emptyPointerDownRef.current = null;
        if (dist < 6) {
          showFloatingBoxRef.current = false;
          setShowFloatingBox(false);
          moveFloatingBoxRef.current = null;
          setMoveFloatingBox(null);
        }
      }
    };

    const handleDblClick = (e: MouseEvent) => {
      if (measureModeRef.current) return;
      const hit = getHit(e);
      if (hit?.type === 'panel') {
        callbacksRef.current.onFocusPanel(hit.partId, hit.unitId);
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown, { capture: true });
    renderer.domElement.addEventListener('pointermove', handlePointerMove, { capture: true });
    renderer.domElement.addEventListener('pointerup', handlePointerUp, { capture: true });
    renderer.domElement.addEventListener('dblclick', handleDblClick);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    let rafId = 0;
    const edgeBarWorldPos = new THREE.Vector3();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dist = camera.position.distanceTo(controls.target);
      controls.panSpeed = dist < 300 ? Math.min(4, Math.max(1, 300 / Math.max(40, dist))) : 1;
      controls.update();
      if (hotspotGroup.children.length > 0) {
        const vh = renderer.domElement.clientHeight || 800;
        const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        hotspotGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.userData.isEdgeBar) {
            obj.getWorldPosition(edgeBarWorldPos);
            const d = Math.max(1, camera.position.distanceTo(edgeBarWorldPos));
            const px = (obj.userData.screenPixelThick as number | undefined) ?? 8;
            const pxWorld = (px / vh) * 2 * tanHalfFov * d;
            const axis = obj.userData.edgeAxis as 'x' | 'y';
            const sign = obj.userData.edgeSign as number;
            const halfSpan = obj.userData.edgeHalfSpan as number;
            if (axis === 'y') {
              obj.scale.set(1, pxWorld, pxWorld);
              obj.position.y = sign * (halfSpan + pxWorld * 0.7);
            } else {
              obj.scale.set(pxWorld, 1, pxWorld);
              obj.position.x = sign * (halfSpan + pxWorld * 0.7);
            }
          }
        });
      }
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      renderer.domElement.removeEventListener('pointermove', handlePointerMove, { capture: true });
      renderer.domElement.removeEventListener('pointerup', handlePointerUp, { capture: true });
      renderer.domElement.removeEventListener('dblclick', handleDblClick);
      controls.dispose();
      disposeObject3D(rootGroup);
      disposeObject3D(hotspotGroup);
      disposeObject3D(measureGroup);
      snapDotTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    const rootGroup = rootGroupRef.current;
    const hotspotGroup = hotspotGroupRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!rootGroup || !hotspotGroup || !camera || !controls) return;

    while (rootGroup.children.length > 0) {
      const child = rootGroup.children[0];
      rootGroup.remove(child);
      disposeObject3D(child);
    }
    while (hotspotGroup.children.length > 0) {
      const child = hotspotGroup.children[0];
      hotspotGroup.remove(child);
      disposeObject3D(child);
    }

    const addEdgeHotspotsForPanel = (
      recipe: PanelRecipe,
      centerPos: THREE.Vector3,
      euler: THREE.Euler,
    ) => {
      if (recipe.base_shape !== 'rectangle') return;
      const W = recipe.dimensions.width;
      const L = recipe.dimensions.length;
      const T = recipe.dimensions.thickness;
      // Slim edge bar cross-section: 5mm wide x 6mm deep
      const barThick = 5;
      const lockedEdge: EdgeSide = OPPOSITE_EDGE[activeEdge];

      const localGroup = new THREE.Group();
      localGroup.position.copy(centerPos);
      localGroup.rotation.copy(euler);

      const edgeSpecs: Array<{
        edge: EdgeSide;
        pos: [number, number, number];
        size: [number, number, number];
        axis: 'x' | 'y';
        sign: 1 | -1;
        halfSpan: number;
      }> = [
        {
          edge: 'top',
          pos: [0, L / 2 + barThick / 2 + 2, 0],
          size: [Math.max(20, W - 16), 1, 1],
          axis: 'y',
          sign: 1,
          halfSpan: L / 2,
        },
        {
          edge: 'bottom',
          pos: [0, -L / 2 - barThick / 2 - 2, 0],
          size: [Math.max(20, W - 16), 1, 1],
          axis: 'y',
          sign: -1,
          halfSpan: L / 2,
        },
        {
          edge: 'left',
          pos: [-W / 2 - barThick / 2 - 2, 0, 0],
          size: [1, Math.max(20, L - 16), 1],
          axis: 'x',
          sign: -1,
          halfSpan: W / 2,
        },
        {
          edge: 'right',
          pos: [W / 2 + barThick / 2 + 2, 0, 0],
          size: [1, Math.max(20, L - 16), 1],
          axis: 'x',
          sign: 1,
          halfSpan: W / 2,
        },
      ];

      for (const es of edgeSpecs) {
        const isAct = es.edge === activeEdge;
        const isLocked = (isDraggingEdge !== null || showFloatingBox) && es.edge === lockedEdge;
        const color = isAct ? '#f59e0b' : isLocked ? '#f43f5e' : '#38bdf8';
        const baseOpacity = isLocked ? 0.85 : 0.08;
        const hsMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: baseOpacity,
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(...es.size), hsMat);
        mesh.position.set(...es.pos);
        mesh.userData.hotspot = { kind: 'edge', edge: es.edge } satisfies HotspotSelection;
        mesh.userData.isEdgeBar = true;
        mesh.userData.baseOpacity = baseOpacity;
        mesh.userData.edgeAxis = es.axis;
        mesh.userData.edgeSign = es.sign;
        mesh.userData.edgeHalfSpan = es.halfSpan;
        mesh.userData.screenPixelThick = 8;
        localGroup.add(mesh);
      }

      if (viewMode === 'cabinet') {
        const arrowSpecs: Array<
          FaceMoveSpec & { color: string; quat: THREE.Quaternion; baseDist: number }
        > = [
          {
            dirKey: 'front',
            dirLocal: [0, 0, 1],
            refHalfSpan: T / 2,
            label: '前面',
            color: '#10b981',
            quat: new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              new THREE.Vector3(0, 0, 1),
            ),
            baseDist: T / 2,
          },
          {
            dirKey: 'back',
            dirLocal: [0, 0, -1],
            refHalfSpan: T / 2,
            label: '背面',
            color: '#a855f7',
            quat: new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              new THREE.Vector3(0, 0, -1),
            ),
            baseDist: T / 2,
          },
          {
            dirKey: 'up',
            dirLocal: [0, 1, 0],
            refHalfSpan: L / 2,
            label: '上緣',
            color: '#38bdf8',
            quat: new THREE.Quaternion(),
            baseDist: L / 2 + 10,
          },
          {
            dirKey: 'down',
            dirLocal: [0, -1, 0],
            refHalfSpan: L / 2,
            label: '下緣',
            color: '#38bdf8',
            quat: new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              new THREE.Vector3(0, -1, 0),
            ),
            baseDist: L / 2 + 10,
          },
          {
            dirKey: 'right',
            dirLocal: [1, 0, 0],
            refHalfSpan: W / 2,
            label: '右緣',
            color: '#fb923c',
            quat: new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              new THREE.Vector3(1, 0, 0),
            ),
            baseDist: W / 2 + 10,
          },
          {
            dirKey: 'left',
            dirLocal: [-1, 0, 0],
            refHalfSpan: W / 2,
            label: '左緣',
            color: '#fb923c',
            quat: new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              new THREE.Vector3(-1, 0, 0),
            ),
            baseDist: W / 2 + 10,
          },
        ];

        for (const sp of arrowSpecs) {
          const arrowGrp = new THREE.Group();
          arrowGrp.userData.faceMove = {
            dirKey: sp.dirKey,
            dirLocal: sp.dirLocal,
            refHalfSpan: sp.refHalfSpan,
            label: sp.label,
          } satisfies FaceMoveSpec;

          const dirVec = new THREE.Vector3(...sp.dirLocal);
          const mat = new THREE.MeshBasicMaterial({
            color: sp.color,
            transparent: true,
            opacity: 0.9,
          });
          const shaftLen = sp.dirKey === 'front' || sp.dirKey === 'back' ? 28 : 20;
          const shaft = new THREE.Mesh(
            new THREE.CylinderGeometry(2.8, 2.8, shaftLen, 12),
            mat,
          );
          shaft.quaternion.copy(sp.quat);
          shaft.position.copy(dirVec).multiplyScalar(sp.baseDist + shaftLen / 2);
          arrowGrp.add(shaft);

          const head = new THREE.Mesh(new THREE.ConeGeometry(7.5, 15, 16), mat);
          head.quaternion.copy(sp.quat);
          head.position.copy(dirVec).multiplyScalar(sp.baseDist + shaftLen + 7.5);
          arrowGrp.add(head);

          if (sp.dirKey === 'front' || sp.dirKey === 'back') {
            const baseDisc = new THREE.Mesh(
              new THREE.CylinderGeometry(9, 9, 2, 16),
              new THREE.MeshBasicMaterial({ color: sp.color, transparent: true, opacity: 0.4 }),
            );
            baseDisc.quaternion.copy(sp.quat);
            baseDisc.position.copy(dirVec).multiplyScalar(sp.baseDist + 1);
            arrowGrp.add(baseDisc);
          }

          localGroup.add(arrowGrp);
        }
      }

      if (viewMode === 'panel') {
        const cornerSpecs: Array<{ corner: CornerPos; pos: [number, number, number] }> = [
          { corner: 'top_left', pos: [-W / 2, L / 2, T / 2 + 4] },
          { corner: 'top_right', pos: [W / 2, L / 2, T / 2 + 4] },
          { corner: 'bottom_left', pos: [-W / 2, -L / 2, T / 2 + 4] },
          { corner: 'bottom_right', pos: [W / 2, -L / 2, T / 2 + 4] },
        ];

        for (const cs of cornerSpecs) {
          const active = hotspot.kind === 'corner' && hotspot.corner === cs.corner;
          const hsMat = new THREE.MeshBasicMaterial({
            color: active ? '#f59e0b' : '#a855f7',
            transparent: true,
            opacity: active ? 0.95 : 0.55,
          });
          const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 16), hsMat);
          mesh.position.set(...cs.pos);
          mesh.userData.hotspot = { kind: 'corner', corner: cs.corner } satisfies HotspotSelection;
          localGroup.add(mesh);
        }

        const faceActive = hotspot.kind === 'face';
        const faceMat = new THREE.MeshBasicMaterial({
          color: faceActive ? '#f59e0b' : '#10b981',
          transparent: true,
          opacity: faceActive ? 0.9 : 0.45,
          side: THREE.DoubleSide,
        });
        const faceRing = new THREE.Mesh(new THREE.RingGeometry(14, 22, 32), faceMat);
        faceRing.position.set(0, 0, T / 2 + 2);
        faceRing.userData.hotspot = { kind: 'face', face: 'front' } satisfies HotspotSelection;
        localGroup.add(faceRing);
      }

      if (highlightTarget?.kind === 'hardware') {
        const matchedHoles = expandHardwareHoles(recipe).filter((h) =>
          highlightTarget.holeId
            ? h.id === highlightTarget.holeId
            : h.groupId === highlightTarget.groupId,
        );
        for (const h of matchedHoles) {
          const r = Math.max(2, h.diameter / 2);
          const depth = Math.max(2, h.isThrough ? T : h.depth);
          const lx = h.x - W / 2;
          const ly = h.y - L / 2;

          const hlGrp = new THREE.Group();
          const cyl = new THREE.Mesh(
            new THREE.CylinderGeometry(r + 1.5, r + 1.5, depth + 2, 20),
            new THREE.MeshBasicMaterial({
              color: '#22d3ee',
              transparent: true,
              opacity: 0.72,
              depthTest: false,
            }),
          );
          cyl.renderOrder = 1000;

          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(Math.max(5, r + 4), 1.6, 10, 24),
            new THREE.MeshBasicMaterial({
              color: '#fde047',
              transparent: true,
              opacity: 0.96,
              depthTest: false,
            }),
          );
          ring.renderOrder = 1001;

          if (h.surface === 'front') {
            cyl.rotation.set(Math.PI / 2, 0, 0);
            cyl.position.set(lx, ly, T / 2 - depth / 2);
            ring.position.set(lx, ly, T / 2 + 1.5);
          } else if (h.surface === 'back') {
            cyl.rotation.set(Math.PI / 2, 0, 0);
            cyl.position.set(lx, ly, -T / 2 + depth / 2);
            ring.position.set(lx, ly, -T / 2 - 1.5);
          } else if (h.surface === 'left') {
            cyl.rotation.set(0, 0, Math.PI / 2);
            cyl.position.set(-W / 2 + depth / 2, ly, h.zOffset);
            ring.rotation.set(0, Math.PI / 2, 0);
            ring.position.set(-W / 2 - 1.5, ly, h.zOffset);
          } else if (h.surface === 'right') {
            cyl.rotation.set(0, 0, Math.PI / 2);
            cyl.position.set(W / 2 - depth / 2, ly, h.zOffset);
            ring.rotation.set(0, Math.PI / 2, 0);
            ring.position.set(W / 2 + 1.5, ly, h.zOffset);
          } else if (h.surface === 'top') {
            cyl.position.set(lx, L / 2 - depth / 2, h.zOffset);
            ring.rotation.set(Math.PI / 2, 0, 0);
            ring.position.set(lx, L / 2 + 1.5, h.zOffset);
          } else {
            cyl.position.set(lx, -L / 2 + depth / 2, h.zOffset);
            ring.rotation.set(Math.PI / 2, 0, 0);
            ring.position.set(lx, -L / 2 - 1.5, h.zOffset);
          }

          hlGrp.add(cyl);
          hlGrp.add(ring);
          localGroup.add(hlGrp);
        }

        // Highlight specific dimension segment when a parameter input is focused
        if (highlightTarget.paramKey) {
          const grp = (recipe.hardware_groups ?? []).find((g) => g.id === highlightTarget.groupId);
          if (grp) {
            const pk = highlightTarget.paramKey;
            const p = grp.params;
            const isHoriz = grp.kind.endsWith('_horiz');
            const isLeftOrRight = grp.edge === 'left' || grp.edge === 'right';
            const span = isLeftOrRight ? L : W;
            const frontOff = p.front_offset ?? 37;
            const rearOff = p.rear_offset ?? 37;
            const spacing = p.dowel_spacing ?? 32;
            const backset = p.backset ?? 32;
            const zFace = grp.face === 'back' ? -T / 2 - 2 : T / 2 + 2;
            const zEdge =
              p.z_from_face !== undefined
                ? grp.face === 'back'
                  ? -(T / 2 - p.z_from_face)
                  : T / 2 - p.z_from_face
                : 0;

            const addSegmentGuide = (
              a: [number, number, number],
              b: [number, number, number],
            ) => {
              const va = new THREE.Vector3(...a);
              const vb = new THREE.Vector3(...b);
              const dir = vb.clone().sub(va);
              const len = dir.length();
              if (len < 0.2) return;
              const segMat = new THREE.MeshBasicMaterial({
                color: '#fde047',
                depthTest: false,
              });
              const bar = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, len, 10), segMat);
              bar.quaternion.setFromUnitVectors(
                new THREE.Vector3(0, 1, 0),
                dir.clone().normalize(),
              );
              bar.position.copy(va).add(vb).multiplyScalar(0.5);
              bar.renderOrder = 1002;
              localGroup.add(bar);

              for (const endPt of [va, vb]) {
                const cap = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 12), segMat);
                cap.position.copy(endPt);
                cap.renderOrder = 1003;
                localGroup.add(cap);
              }
            };

            const toSpanPt = (s: number, inset = 0): [number, number, number] => {
              const coord = s - span / 2;
              if (isHoriz) {
                if (grp.edge === 'left') return [-W / 2 + inset, coord, zEdge];
                if (grp.edge === 'right') return [W / 2 - inset, coord, zEdge];
                if (grp.edge === 'bottom') return [coord, -L / 2 + inset, zEdge];
                return [coord, L / 2 - inset, zEdge];
              }
              if (isLeftOrRight) {
                const cx = grp.edge === 'left' ? -W / 2 + (p.col_x ?? 9) : W / 2 - (p.col_x ?? 9);
                return [cx, coord, zFace];
              }
              const ry = (p.row_y ?? L / 2) - L / 2;
              return [coord, ry, zFace];
            };

            if (pk === 'front_offset') {
              addSegmentGuide(toSpanPt(0), toSpanPt(frontOff));
            } else if (pk === 'rear_offset') {
              addSegmentGuide(toSpanPt(span - rearOff), toSpanPt(span));
            } else if (pk === 'dowel_spacing') {
              addSegmentGuide(toSpanPt(frontOff), toSpanPt(frontOff + spacing));
              if (span - frontOff - rearOff >= 180) {
                addSegmentGuide(toSpanPt(span - rearOff - spacing), toSpanPt(span - rearOff));
              }
            } else if (pk === 'backset' && isHoriz) {
              addSegmentGuide(toSpanPt(frontOff, 0), toSpanPt(frontOff, backset));
              addSegmentGuide(toSpanPt(span - rearOff, 0), toSpanPt(span - rearOff, backset));
            } else if (pk === 'row_y' && !isHoriz && !isLeftOrRight) {
              const ry = (p.row_y ?? L / 2) - L / 2;
              addSegmentGuide([0, -L / 2, zFace], [0, ry, zFace]);
            } else if (pk === 'col_x' && !isHoriz && isLeftOrRight) {
              const edgeX = grp.edge === 'left' ? -W / 2 : W / 2;
              const cx = grp.edge === 'left' ? -W / 2 + (p.col_x ?? 9) : W / 2 - (p.col_x ?? 9);
              addSegmentGuide([edgeX, 0, zFace], [cx, 0, zFace]);
            } else if (pk === 'z_from_face' && isHoriz) {
              const faceZ = grp.face === 'back' ? -T / 2 : T / 2;
              const ptEdge = toSpanPt(frontOff);
              addSegmentGuide([ptEdge[0], ptEdge[1], faceZ], ptEdge);
            }
          }
        }
      } else if (highlightTarget?.kind === 'feature') {
        const feat = recipe.features.find((f) => f.id === highlightTarget.featureId);
        if (feat) {
          let bx = 0;
          let by = 0;
          let bz = 0;
          let bw = 40;
          let bl = 40;
          let bt = T + 6;

          if (feat.feature_code === 'EDGE_NOTCH_RECT' && feat.target.edge) {
            const off = feat.params.offset_start ?? 0;
            const span = feat.params.slot_span ?? 61;
            const dep = feat.params.depth ?? 19;
            if (feat.target.edge === 'right' || feat.target.edge === 'left') {
              bx = feat.target.edge === 'right' ? W / 2 - dep / 2 : -W / 2 + dep / 2;
              by = -L / 2 + off + span / 2;
              bw = dep;
              bl = span;
            } else {
              bx = -W / 2 + off + span / 2;
              by = feat.target.edge === 'top' ? L / 2 - dep / 2 : -L / 2 + dep / 2;
              bw = span;
              bl = dep;
            }
          } else if (
            (feat.feature_code === 'CORNER_NOTCH_RECT' ||
              feat.feature_code === 'CORNER_RADIUS' ||
              feat.feature_code === 'CORNER_CHAMFER') &&
            feat.target.corner
          ) {
            const cw = feat.params.w ?? feat.params.radius ?? 80;
            const ch = feat.params.h ?? feat.params.radius ?? 80;
            const isR = feat.target.corner.includes('right');
            const isT = feat.target.corner.includes('top');
            bx = isR ? W / 2 - cw / 2 : -W / 2 + cw / 2;
            by = isT ? L / 2 - ch / 2 : -L / 2 + ch / 2;
            bw = cw;
            bl = ch;
          } else if (feat.feature_code === 'HOLE_RECT') {
            const hw = feat.params.w ?? 100;
            const hh = feat.params.h ?? 100;
            bx = (feat.params.cx ?? W / 2) - W / 2;
            by = (feat.params.cy ?? L / 2) - L / 2;
            bw = hw;
            bl = hh;
          } else if (feat.feature_code === 'HOLE_CIRCLE') {
            const d = feat.params.diameter ?? (feat.params.radius !== undefined ? feat.params.radius * 2 : 120);
            bx = (feat.params.cx ?? W / 2) - W / 2;
            by = (feat.params.cy ?? L / 2) - L / 2;
            bw = d;
            bl = d;
          } else if (feat.feature_code === 'FACE_GROOVE_LINEAR') {
            const edge = feat.target.edge ?? 'bottom';
            const face = feat.target.face ?? 'front';
            const gw = feat.params.groove_width ?? 11;
            const gd = Math.max(1, Math.min(T - 1, feat.params.groove_depth ?? 11));
            const off = feat.params.offset_from_edge ?? 15;
            const mEnds = feat.params.margin_ends ?? 0;
            const mStart = feat.params.margin_start ?? mEnds;
            const mEnd = feat.params.margin_end ?? mEnds;
            bz = face === 'front' ? T / 2 - gd / 2 : -T / 2 + gd / 2;
            bt = gd + 1;
            if (edge === 'bottom' || edge === 'top') {
              bx = (mStart - mEnd) / 2;
              by = edge === 'bottom' ? -L / 2 + off + gw / 2 : L / 2 - off - gw / 2;
              bw = Math.max(20, W - mStart - mEnd);
              bl = gw;
            } else {
              bx = edge === 'left' ? -W / 2 + off + gw / 2 : W / 2 - off - gw / 2;
              by = (mStart - mEnd) / 2;
              bw = gw;
              bl = Math.max(20, L - mStart - mEnd);
            }
          } else if (feat.target.edge) {
            const edge = feat.target.edge;
            const dep = feat.params.depth ?? 18;
            if (edge === 'top' || edge === 'bottom') {
              bx = 0;
              by = edge === 'top' ? L / 2 - dep / 2 : -L / 2 + dep / 2;
              bw = W;
              bl = dep;
            } else {
              bx = edge === 'right' ? W / 2 - dep / 2 : -W / 2 + dep / 2;
              by = 0;
              bw = dep;
              bl = L;
            }
          }

          const boxGeom = new THREE.BoxGeometry(Math.max(8, bw), Math.max(8, bl), bt);
          const fillMesh = new THREE.Mesh(
            boxGeom,
            new THREE.MeshBasicMaterial({
              color: '#f59e0b',
              transparent: true,
              opacity: 0.35,
              depthTest: false,
            }),
          );
          fillMesh.position.set(bx, by, bz);
          fillMesh.renderOrder = 1000;
          localGroup.add(fillMesh);

          const wire = new THREE.LineSegments(
            new THREE.EdgesGeometry(boxGeom),
            new THREE.LineBasicMaterial({
              color: '#fde047',
              depthTest: false,
            }),
          );
          wire.position.set(bx, by, bz);
          wire.renderOrder = 1001;
          localGroup.add(wire);
        }
      }

      hotspotGroup.add(localGroup);
    };

    if (viewMode === 'cabinet') {
      const box = new THREE.Box3();
      const activeUnitBox = new THREE.Box3();
      let hasMultiUnits = false;
      const firstUnitId = panels[0]?.unitId;
      for (const n of panels) {
        if (n.unitId && n.unitId !== firstUnitId) {
          hasMultiUnits = true;
          break;
        }
      }
      let selectedTransform: {
        recipe: PanelRecipe;
        pos: THREE.Vector3;
        euler: THREE.Euler;
      } | null = null;

      for (const node of panels) {
        if (hideDoors && node.recipe.part_role === 'door') {
          continue;
        }
        const effectiveRenderMode: ViewportRenderMode =
          renderMode ?? (xrayMode ? 'xray' : 'solid');
        const isXray = effectiveRenderMode === 'xray';
        const showWireframe =
          effectiveRenderMode === 'solid_wireframe' || effectiveRenderMode === 'xray';
        const isSel =
          node.recipe.part_id === selectedPartId &&
          (!node.unitId || !selectedUnitId || node.unitId === selectedUnitId);
        const isGhost = node.recipe.is_produce === false;
        const fallbackMat = Object.values(MATERIAL_PALETTE)[0] ?? {
          colorHex: '#d7b892',
          grainColorHex: '#b99368',
          hasGrain: true,
        };
        const matSpec =
          MATERIAL_PALETTE[node.recipe.material_code] ?? MATERIAL_PALETTE.ER708 ?? fallbackMat;
        const texUrl = getMaterialTextureUrl(node.recipe.material_code);
        const mat = isGhost
          ? new THREE.MeshStandardMaterial({
              color: isSel ? '#38bdf8' : '#94a3b8',
              transparent: true,
              opacity: isSel ? 0.3 : 0.16,
              depthWrite: false,
              roughness: 0.85,
            })
          : texUrl
            ? new THREE.MeshStandardMaterial({
                map: getOrLoadMaterialTexture(texUrl),
                color: isSel ? '#bae6fd' : '#ffffff',
                roughness: 0.72,
                metalness: 0.04,
                transparent: isXray,
                opacity: isXray ? 0.34 : 1,
                depthWrite: !isXray,
              })
            : createPanelMaterial(
                matSpec.colorHex,
                matSpec.grainColorHex,
                matSpec.hasGrain,
                node.recipe.grain,
                isSel,
                isXray,
              );
        const panelGrp = buildPanelGroup(
          node.recipe,
          mat,
          true,
          isGhost ? false : isXray,
          isGhost ? true : showWireframe,
        );
        panelGrp.userData.partId = node.recipe.part_id;
        panelGrp.userData.unitId = node.unitId;
        panelGrp.userData.recipe = node.recipe;

        const [px, py, pz] = node.positionMm;
        const explodeScale = 1 + explodedFactor * 0.45;
        const worldPos = new THREE.Vector3(
          px * explodeScale,
          py + (py > 400 ? explodedFactor * 120 : 0),
          pz * (1 + explodedFactor * 0.7),
        );
        const worldEuler = new THREE.Euler(...node.rotationRad);
        panelGrp.position.copy(worldPos);
        panelGrp.rotation.copy(worldEuler);
        rootGroup.add(panelGrp);
        box.expandByObject(panelGrp);
        if (selectedUnitId && node.unitId === selectedUnitId) {
          activeUnitBox.expandByObject(panelGrp);
        }

        if (isSel) {
          selectedTransform = { recipe: node.recipe, pos: worldPos, euler: worldEuler };
        }
      }

      if (hasMultiUnits && !activeUnitBox.isEmpty()) {
        const helper = new THREE.Box3Helper(activeUnitBox, new THREE.Color('#38bdf8'));
        rootGroup.add(helper);
      }

      if (highlightTarget?.kind === 'zone' && highlightTarget.height > 0) {
        const unitCx = !activeUnitBox.isEmpty()
          ? (activeUnitBox.min.x + activeUnitBox.max.x) / 2
          : 0;
        const unitCz = !activeUnitBox.isEmpty()
          ? (activeUnitBox.min.z + activeUnitBox.max.z) / 2
          : 0;
        const zGeo = new THREE.BoxGeometry(
          Math.max(40, highlightTarget.innerW),
          Math.max(20, highlightTarget.height),
          Math.max(40, highlightTarget.innerD),
        );
        const zMesh = new THREE.Mesh(
          zGeo,
          new THREE.MeshBasicMaterial({
            color: '#fbbf24',
            transparent: true,
            opacity: 0.16,
            depthTest: false,
          }),
        );
        zMesh.position.set(
          unitCx + (highlightTarget.centerX ?? 0),
          highlightTarget.bottomY + highlightTarget.height / 2,
          unitCz + (highlightTarget.centerZ ?? 0),
        );
        zMesh.renderOrder = 998;
        rootGroup.add(zMesh);

        const zEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(zGeo),
          new THREE.LineBasicMaterial({
            color: '#fbbf24',
            transparent: true,
            opacity: 0.95,
            depthTest: false,
          }),
        );
        zEdges.position.copy(zMesh.position);
        zEdges.renderOrder = 999;
        rootGroup.add(zEdges);
      }

      if (selectedTransform) {
        activePanelTransformRef.current = {
          centerWorld: selectedTransform.pos.clone(),
          quaternion: new THREE.Quaternion().setFromEuler(selectedTransform.euler),
          width: selectedTransform.recipe.dimensions.width,
          length: selectedTransform.recipe.dimensions.length,
          thickness: selectedTransform.recipe.dimensions.thickness,
        };
        addEdgeHotspotsForPanel(
          selectedTransform.recipe,
          selectedTransform.pos,
          selectedTransform.euler,
        );
      } else {
        activePanelTransformRef.current = null;
      }

      const fitKeyChanged = Boolean(cameraFitKey && lastCameraFitKeyRef.current !== cameraFitKey);
      if ((lastViewModeRef.current !== 'cabinet' || fitKeyChanged) && !box.isEmpty()) {
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        const dist = Math.max(1150, size.length() * 1.15);
        controls.maxDistance = Math.max(6000, size.length() * 6);
        controls.target.copy(center);
        camera.position.set(center.x + dist * 0.52, center.y + dist * 0.42, center.z + dist * 0.88);
        controls.update();
      }
      lastViewModeRef.current = 'cabinet';
      lastCameraFitKeyRef.current = cameraFitKey ?? null;
      lastFocusPartRef.current = null;
      boundsRef.current = null;
    } else {
      const node = panels.find((p) => p.recipe.part_id === selectedPartId) ?? panels[0];
      if (!node) return;
      const recipe: PanelRecipe = node.recipe;
      const W = recipe.dimensions.width;
      const L = recipe.dimensions.length;

      if (!boundsRef.current || boundsRef.current.partId !== recipe.part_id) {
        boundsRef.current = {
          partId: recipe.part_id,
          leftX: -W / 2,
          rightX: W / 2,
          bottomY: 60,
          topY: 60 + L,
        };
      } else {
        const b = boundsRef.current;
        const curW = b.rightX - b.leftX;
        const curL = b.topY - b.bottomY;
        if (Math.abs(curL - L) > 0.01) {
          if (activeEdge === 'bottom') b.bottomY = b.topY - L;
          else b.topY = b.bottomY + L;
        }
        if (Math.abs(curW - W) > 0.01) {
          if (activeEdge === 'left') b.leftX = b.rightX - W;
          else b.rightX = b.leftX + W;
        }
      }

      const b = boundsRef.current;
      const centerX = (b.leftX + b.rightX) / 2;
      const centerY = (b.bottomY + b.topY) / 2;

      const effectiveRenderMode: ViewportRenderMode =
        renderMode ?? (xrayMode ? 'xray' : 'solid');
      const isXray = effectiveRenderMode === 'xray';
      const showWireframe =
        effectiveRenderMode === 'solid_wireframe' || effectiveRenderMode === 'xray';
      const fallbackMat = Object.values(MATERIAL_PALETTE)[0] ?? {
        colorHex: '#d7b892',
        grainColorHex: '#b99368',
        hasGrain: true,
      };
      const matSpec =
        MATERIAL_PALETTE[recipe.material_code] ?? MATERIAL_PALETTE.ER708 ?? fallbackMat;
      const texUrl = getMaterialTextureUrl(recipe.material_code);
      const mat = texUrl
        ? new THREE.MeshStandardMaterial({
            map: getOrLoadMaterialTexture(texUrl),
            color: '#ffffff',
            roughness: 0.72,
            metalness: 0.04,
            transparent: isXray,
            opacity: isXray ? 0.34 : 1,
            depthWrite: !isXray,
          })
        : createPanelMaterial(
            matSpec.colorHex,
            matSpec.grainColorHex,
            matSpec.hasGrain,
            recipe.grain,
            false,
            isXray,
          );

      const panelGrp = buildPanelGroup(recipe, mat, true, isXray, showWireframe);
      panelGrp.userData.partId = recipe.part_id;
      panelGrp.userData.recipe = recipe;
      const centerPos = new THREE.Vector3(centerX, centerY, 0);
      const euler = new THREE.Euler(0, 0, 0);
      panelGrp.position.copy(centerPos);
      rootGroup.add(panelGrp);

      activePanelTransformRef.current = {
        centerWorld: centerPos.clone(),
        quaternion: new THREE.Quaternion(),
        width: W,
        length: L,
        thickness: recipe.dimensions.thickness,
      };
      addEdgeHotspotsForPanel(recipe, centerPos, euler);

      if (
        lastViewModeRef.current !== 'panel' ||
        lastFocusPartRef.current !== recipe.part_id
      ) {
        const maxDim = Math.max(W, L, 400);
        const dist = maxDim * 1.9;
        controls.target.set(centerX, centerY, 0);
        camera.position.set(centerX + dist * 0.18, centerY + dist * 0.12, dist);
        controls.update();
      }
      lastViewModeRef.current = 'panel';
      lastFocusPartRef.current = recipe.part_id;
    }
  }, [panels, viewMode, selectedPartId, selectedUnitId, cameraFitKey, explodedFactor, xrayMode, renderMode, hideDoors, hotspot, highlightTarget, activeEdge, isDraggingEdge, showFloatingBox, textureMapVersion]);

  useEffect(() => {
    if (!measureMode) {
      measurePointsRef.current = { p1: null, p2: null };
      hoverSnapRef.current = null;
      setMeasureP1(null);
      setMeasureP2(null);
      setHoverSnap(null);
      setCursorSnapBadge(null);
      if (measureGroupRef.current) {
        disposeObject3D(measureGroupRef.current);
        measureGroupRef.current.clear();
      }
    }
  }, [measureMode]);

  const clearMeasurement = () => {
    measurePointsRef.current = { p1: null, p2: null };
    setMeasureP1(null);
    setMeasureP2(null);
    if (measureGroupRef.current) {
      disposeObject3D(measureGroupRef.current);
      measureGroupRef.current.clear();
    }
  };

  const activeB = measureP2 ?? (measureP1 && hoverSnap ? hoverSnap : null);
  const measureDelta = measureP1 && activeB ? computeAxisDistance(measureP1.point, activeB.point) : null;

  const commitDraftInput = () => {
    const parsed = Number(inputDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    applyAnchoredResize(activeEdge, parsed);
  };

  return (
    <div className="relative w-full h-full select-none">
      <div
        ref={containerRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Minimal Floating Direct Input: Dimension Resize OR Arrow Axis Move (stationary once opened, draggable via handle) */}
      {targetNode && (showFloatingBox || moveFloatingBox) && (
        <div
          style={
            floatingScreenPos
              ? {
                  left: `${floatingScreenPos.x}px`,
                  top: `${floatingScreenPos.y}px`,
                  transform: 'translate(-50%, -50%)',
                }
              : { left: '50%', top: '72px', transform: 'translateX(-50%)' }
          }
          onPointerDown={(e) => e.stopPropagation()}
          className={`absolute z-30 px-2 py-1.5 rounded-lg bg-slate-900/95 backdrop-blur-md border shadow-xl text-xs flex items-center gap-1.5 ${
            moveFloatingBox ? 'border-emerald-500/80' : 'border-amber-500/80'
          }`}
        >
          <div
            title="按住拖曳移動輸入框位置"
            onPointerDown={(e) => {
              e.stopPropagation();
              const container = containerRef.current;
              if (!container) return;
              const curX = floatingScreenPos?.x ?? container.clientWidth / 2;
              const curY = floatingScreenPos?.y ?? 72;
              boxDragRef.current = {
                startMouseX: e.clientX,
                startMouseY: e.clientY,
                startBoxX: curX,
                startBoxY: curY,
              };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const bd = boxDragRef.current;
              const container = containerRef.current;
              if (!bd || !container) return;
              e.stopPropagation();
              const nx = Math.max(
                110,
                Math.min(container.clientWidth - 110, bd.startBoxX + (e.clientX - bd.startMouseX)),
              );
              const ny = Math.max(
                32,
                Math.min(container.clientHeight - 32, bd.startBoxY + (e.clientY - bd.startMouseY)),
              );
              const nextPos = { x: Math.round(nx), y: Math.round(ny) };
              userPinnedBoxPosRef.current = nextPos;
              setFloatingScreenPos(nextPos);
            }}
            onPointerUp={(e) => {
              if (boxDragRef.current) {
                boxDragRef.current = null;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }
            }}
            className={`p-0.5 -ml-0.5 rounded text-slate-400 cursor-move ${
              moveFloatingBox ? 'hover:text-emerald-300' : 'hover:text-amber-300'
            }`}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </div>

          <button
            type="button"
            onClick={() => setDragSnapEnabled((v) => !v)}
            title={dragSnapEnabled ? '關閉拖曳鎖點' : '開啟拖曳鎖點'}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition shrink-0 ${
              dragSnapEnabled
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            鎖點:{dragSnapEnabled ? '開' : '關'}
          </button>

          {moveFloatingBox ? (
            <>
              <span
                className={`font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-800/90 ${
                  moveFloatingBox.dirKey === 'front'
                    ? 'text-emerald-300'
                    : moveFloatingBox.dirKey === 'back'
                      ? 'text-purple-300'
                      : moveFloatingBox.dirKey === 'up' || moveFloatingBox.dirKey === 'down'
                        ? 'text-sky-300'
                        : 'text-orange-300'
                }`}
              >
                {moveFloatingBox.label}移動
              </span>
              <EnterCommitInput
                type="number"
                step={0.5}
                value={moveInputDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setMoveInputDraft(raw);
                  const val = Number(raw);
                  if (raw !== '' && raw !== '-' && Number.isFinite(val)) {
                    applyMoveSessionDelta(val);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const parsed = Number(moveInputDraft);
                    if (Number.isFinite(parsed)) {
                      applyMoveSessionDelta(parsed);
                    }
                  }
                }}
                className="w-20 bg-slate-950 border border-emerald-400/70 focus:border-sky-400 focus:outline-none rounded px-2 py-1 font-mono text-sm text-emerald-200 font-semibold"
              />
              <span className="text-slate-400 font-mono text-[11px]">mm</span>
              {moveFloatingBox.snapLabel && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 font-mono text-[10px]">
                  鎖定:{moveFloatingBox.snapLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => applyMoveSessionDelta(moveFloatingBox.sessionDeltaMm - 10)}
                className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 font-mono text-[10px] text-slate-200"
              >
                -10
              </button>
              <button
                type="button"
                onClick={() => applyMoveSessionDelta(moveFloatingBox.sessionDeltaMm + 10)}
                className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 font-mono text-[10px] text-slate-200"
              >
                +10
              </button>
            </>
          ) : (
            <>
              <EnterCommitInput
                type="number"
                min={40}
                max={isLengthEdge ? 2400 : 1500}
                step={0.5}
                value={inputDraft}
                onChange={(e) => {
                  setInputDraft(e.target.value);
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 40) {
                    applyAnchoredResize(activeEdge, val);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitDraftInput();
                  }
                }}
                className="w-20 bg-slate-950 border border-amber-400/70 focus:border-sky-400 focus:outline-none rounded px-2 py-1 font-mono text-sm text-amber-200 font-semibold"
              />
              <span className="text-slate-400 font-mono text-[11px]">mm</span>
              {dragSnapLabel && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 font-mono text-[10px]">
                  鎖定:{dragSnapLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => applyAnchoredResize(activeEdge, currentEdgeDimension - 10)}
                className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 font-mono text-[10px] text-slate-200"
              >
                -10
              </button>
              <button
                type="button"
                onClick={() => applyAnchoredResize(activeEdge, currentEdgeDimension + 10)}
                className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 font-mono text-[10px] text-slate-200"
              >
                +10
              </button>
            </>
          )}
        </div>
      )}

      {/* Cursor-Following Snap Category Indicator (點 / 線 / 面) */}
      {cursorSnapBadge && (
        <div
          style={{
            left: `${cursorSnapBadge.x + 16}px`,
            top: `${cursorSnapBadge.y + 16}px`,
          }}
          className={`no-print pointer-events-none absolute z-40 px-2 py-0.5 rounded shadow-lg border font-mono text-[11px] font-semibold flex items-center gap-1 ${
            cursorSnapBadge.category === 'point'
              ? 'bg-slate-950/95 border-cyan-400 text-cyan-300'
              : cursorSnapBadge.category === 'line'
                ? 'bg-slate-950/95 border-amber-400 text-amber-300'
                : 'bg-slate-950/95 border-emerald-400 text-emerald-300'
          }`}
        >
          <span>
            {cursorSnapBadge.category === 'point'
              ? '● 點'
              : cursorSnapBadge.category === 'line'
                ? '╱ 線'
                : '▱ 面'}
          </span>
          <span className="text-[10px] opacity-80">({cursorSnapBadge.detail})</span>
        </div>
      )}



      {/* 3D Snap-to-Point XYZ Measurement HUD */}
      {measureMode && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="no-print absolute bottom-4 left-4 z-30 w-96 rounded-lg bg-slate-900/95 backdrop-blur-md border border-cyan-500/60 shadow-2xl p-3 text-xs space-y-2"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
            <span className="font-semibold text-cyan-300 flex items-center gap-1.5 shrink-0">
              鎖點 XYZ 測距模式
            </span>
            <div className="flex items-center flex-wrap justify-end gap-1.5">
              <label className="flex items-center gap-1 text-[10px] text-slate-300 bg-slate-800/80 border border-slate-700 rounded px-1.5 py-0.5" title="鎖點顯示大小 (px)">
                <span>鎖點</span>
                <EnterCommitInput
                  type="number"
                  min={4}
                  max={32}
                  step={1}
                  value={snapPointSizePx}
                  onChange={(e) => {
                    const nextPx = Math.max(4, Math.min(32, Number(e.target.value) || 10));
                    setSnapPointSizePx(nextPx);
                    snapPointSizePxRef.current = nextPx;
                    if (measureGroupRef.current) {
                      const dpr = window.devicePixelRatio || 1;
                      for (const child of measureGroupRef.current.children) {
                        if (child instanceof THREE.Points && child.material instanceof THREE.PointsMaterial) {
                          child.material.size = nextPx * dpr;
                          child.material.needsUpdate = true;
                        }
                      }
                    }
                  }}
                  className="w-10 bg-slate-900 border border-slate-700 rounded px-1 py-0 text-center font-mono text-[10px] text-cyan-200"
                />
                <span>px</span>
              </label>
              <label className="flex items-center gap-1 text-[10px] text-slate-300 bg-slate-800/80 border border-slate-700 rounded px-1.5 py-0.5" title="鎖點吸附距離 (mm)">
                <span>距離</span>
                <EnterCommitInput
                  type="number"
                  min={1}
                  max={200}
                  step={1}
                  value={snapRadiusMm}
                  onChange={(e) => {
                    const nextMm = Math.max(1, Math.min(200, Number(e.target.value) || 32));
                    setSnapRadiusMm(nextMm);
                    snapRadiusMmRef.current = nextMm;
                  }}
                  className="w-11 bg-slate-900 border border-slate-700 rounded px-1 py-0 text-center font-mono text-[10px] text-cyan-200"
                />
                <span>mm</span>
              </label>
              {(measureP1 || measureP2) && (
                <button
                  type="button"
                  onClick={clearMeasurement}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300"
                >
                  清除
                </button>
              )}
              {onExitMeasureMode && (
                <button
                  type="button"
                  onClick={onExitMeasureMode}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300"
                >
                  結束 (Esc)
                </button>
              )}
            </div>
          </div>

          <div className="text-[11px] text-slate-300 flex items-center justify-between">
            <span>
              {!measureP1
                ? '請點擊板件端點／中點／孔心／面心設定起點 P1'
                : !measureP2
                  ? '請點擊終點 P2（可旋轉視角再點）'
                  : '測量完成（再次點擊板件可重測）'}
            </span>
            {hoverSnap && (
              <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-mono text-[10px] shrink-0">
                鎖定:{hoverSnap.label}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-1 font-mono text-[10px] bg-slate-950/80 rounded p-2 border border-slate-800">
            <div className="flex justify-between">
              <span className="text-emerald-400">
                P1 {measureP1 ? `(${measureP1.label})` : ''}
              </span>
              <span className="text-slate-200">
                {measureP1
                  ? `${measureP1.point[0]}, ${measureP1.point[1]}, ${measureP1.point[2]}`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-amber-400">
                P2 {activeB ? `(${activeB.label})` : ''}
              </span>
              <span className="text-slate-200">
                {activeB
                  ? `${activeB.point[0]}, ${activeB.point[1]}, ${activeB.point[2]}`
                  : '—'}
              </span>
            </div>
          </div>

          {measureDelta && (
            <div className="grid grid-cols-4 gap-1.5 pt-1 text-center font-mono">
              <div className="rounded bg-rose-500/15 border border-rose-500/40 px-1.5 py-1">
                <div className="text-[9px] text-rose-300">ΔX (寬向)</div>
                <div className="text-xs font-bold text-rose-200">{measureDelta.dx}</div>
              </div>
              <div className="rounded bg-emerald-500/15 border border-emerald-500/40 px-1.5 py-1">
                <div className="text-[9px] text-emerald-300">ΔY (高向)</div>
                <div className="text-xs font-bold text-emerald-200">{measureDelta.dy}</div>
              </div>
              <div className="rounded bg-blue-500/15 border border-blue-500/40 px-1.5 py-1">
                <div className="text-[9px] text-blue-300">ΔZ (深向)</div>
                <div className="text-xs font-bold text-blue-200">{measureDelta.dz}</div>
              </div>
              <div className="rounded bg-slate-800 border border-slate-600 px-1.5 py-1">
                <div className="text-[9px] text-slate-300">直線距離</div>
                <div className="text-xs font-bold text-white">{measureDelta.distance}</div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
