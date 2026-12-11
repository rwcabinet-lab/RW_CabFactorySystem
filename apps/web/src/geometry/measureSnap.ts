import * as THREE from 'three';
import { expandHardwareHoles } from '../core/hardware';
import type { PanelRecipe } from '../core/types';
import { extractGrooveRects } from './panelGeometry';

export type SnapKind =
  | 'vertex'
  | 'midpoint'
  | 'edge_line'
  | 'face_center'
  | 'hole_center'
  | 'groove'
  | 'surface';

export interface SnappedPoint {
  point: [number, number, number];
  kind: SnapKind;
  label: string;
  partId?: string;
}

export interface AxisDistanceResult {
  dx: number;
  dy: number;
  dz: number;
  signedDx: number;
  signedDy: number;
  signedDz: number;
  distance: number;
}

export const SNAP_KIND_LABELS: Record<SnapKind, string> = {
  vertex: '端點',
  midpoint: '邊中點',
  edge_line: '邊線',
  face_center: '面心',
  hole_center: '孔心',
  groove: '溝槽',
  surface: '板面',
};

/**
 * 萃取板件上所有溝槽（8mm背溝/108抽底槽/線性洗槽）之中心與四邊中點/端點（板件局部座標）
 */
export function extractPanelGrooveSnapPointsLocal(recipe: PanelRecipe): THREE.Vector3[] {
  const T = recipe.dimensions.thickness;
  const grooves = extractGrooveRects(recipe);
  const pts: THREE.Vector3[] = [];
  for (const g of grooves) {
    const cx = (g.x0 + g.x1) / 2;
    const cy = (g.y0 + g.y1) / 2;
    const z = g.zMax >= 0 ? T / 2 : -T / 2;
    pts.push(
      new THREE.Vector3(cx, cy, z),
      new THREE.Vector3(g.x0, cy, z),
      new THREE.Vector3(g.x1, cy, z),
      new THREE.Vector3(cx, g.y0, z),
      new THREE.Vector3(cx, g.y1, z),
      new THREE.Vector3(g.x0, g.y0, z),
      new THREE.Vector3(g.x1, g.y0, z),
      new THREE.Vector3(g.x0, g.y1, z),
      new THREE.Vector3(g.x1, g.y1, z),
    );
  }
  return pts;
}

/**
 * 萃取板件上所有五金鑽孔與板內圓孔之進刀面圓心（板件局部座標）
 */
export function extractPanelHoleCentersLocal(recipe: PanelRecipe): THREE.Vector3[] {
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const T = recipe.dimensions.thickness;
  const centers: THREE.Vector3[] = [];

  for (const h of expandHardwareHoles(recipe)) {
    const lx = h.x - W / 2;
    const ly = h.y - L / 2;
    if (h.surface === 'front') {
      centers.push(new THREE.Vector3(lx, ly, T / 2));
    } else if (h.surface === 'back') {
      centers.push(new THREE.Vector3(lx, ly, -T / 2));
    } else if (h.surface === 'left') {
      centers.push(new THREE.Vector3(-W / 2, ly, h.zOffset));
    } else if (h.surface === 'right') {
      centers.push(new THREE.Vector3(W / 2, ly, h.zOffset));
    } else if (h.surface === 'top') {
      centers.push(new THREE.Vector3(lx, L / 2, h.zOffset));
    } else {
      centers.push(new THREE.Vector3(lx, -L / 2, h.zOffset));
    }
  }

  for (const f of recipe.features) {
    if (f.feature_code === 'HOLE_CIRCLE') {
      const lx = (f.params.cx ?? W / 2) - W / 2;
      const ly = (f.params.cy ?? L / 2) - L / 2;
      centers.push(new THREE.Vector3(lx, ly, T / 2));
      centers.push(new THREE.Vector3(lx, ly, -T / 2));
    }
  }

  return centers;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * 依據面板局部包圍盒與世界變換矩陣，鎖點至最近的端點 (8頂點)、邊中點 (12中點) 或面心 (6面心)
 */
export function computeSnapCandidateFromBox(
  minLocal: THREE.Vector3,
  maxLocal: THREE.Vector3,
  matrixWorld: THREE.Matrix4,
  hitWorld: THREE.Vector3,
  snapRadiusMm = 32,
  partId?: string,
  holeCentersLocal?: THREE.Vector3[],
  grooveSnapPointsLocal?: THREE.Vector3[],
): SnappedPoint {
  const xs = [minLocal.x, maxLocal.x];
  const ys = [minLocal.y, maxLocal.y];
  const zs = [minLocal.z, maxLocal.z];
  const midX = (minLocal.x + maxLocal.x) / 2;
  const midY = (minLocal.y + maxLocal.y) / 2;
  const midZ = (minLocal.z + maxLocal.z) / 2;

  const candidates: Array<{ vec: THREE.Vector3; kind: SnapKind; priority: number }> = [];

  // 8 vertices
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        candidates.push({
          vec: new THREE.Vector3(x, y, z).applyMatrix4(matrixWorld),
          kind: 'vertex',
          priority: 0,
        });
      }
    }
  }

  // 12 edge midpoints
  for (const y of ys) {
    for (const z of zs) {
      candidates.push({
        vec: new THREE.Vector3(midX, y, z).applyMatrix4(matrixWorld),
        kind: 'midpoint',
        priority: 1,
      });
    }
  }
  for (const x of xs) {
    for (const z of zs) {
      candidates.push({
        vec: new THREE.Vector3(x, midY, z).applyMatrix4(matrixWorld),
        kind: 'midpoint',
        priority: 1,
      });
    }
  }
  for (const x of xs) {
    for (const y of ys) {
      candidates.push({
        vec: new THREE.Vector3(x, y, midZ).applyMatrix4(matrixWorld),
        kind: 'midpoint',
        priority: 1,
      });
    }
  }

  // 6 face centers
  for (const x of xs) {
    candidates.push({
      vec: new THREE.Vector3(x, midY, midZ).applyMatrix4(matrixWorld),
      kind: 'face_center',
      priority: 2,
    });
  }
  for (const y of ys) {
    candidates.push({
      vec: new THREE.Vector3(midX, y, midZ).applyMatrix4(matrixWorld),
      kind: 'face_center',
      priority: 2,
    });
  }
  for (const z of zs) {
    candidates.push({
      vec: new THREE.Vector3(midX, midY, z).applyMatrix4(matrixWorld),
      kind: 'face_center',
      priority: 2,
    });
  }

  // Hole centers (drill holes + inner circular cutouts)
  if (holeCentersLocal && holeCentersLocal.length > 0) {
    for (const hc of holeCentersLocal) {
      candidates.push({
        vec: hc.clone().applyMatrix4(matrixWorld),
        kind: 'hole_center',
        priority: -0.5,
      });
    }
  }

  // Groove snap points (center, edge midpoints, corners)
  if (grooveSnapPointsLocal && grooveSnapPointsLocal.length > 0) {
    for (const gp of grooveSnapPointsLocal) {
      candidates.push({
        vec: gp.clone().applyMatrix4(matrixWorld),
        kind: 'groove',
        priority: -0.2,
      });
    }
  }

  let best: { vec: THREE.Vector3; kind: SnapKind; score: number } | null = null;
  for (const c of candidates) {
    const d = c.vec.distanceTo(hitWorld);
    if (d <= snapRadiusMm) {
      // Slight tie-breaker favoring vertex > midpoint > face_center
      const score = d + c.priority * 0.5;
      if (!best || score < best.score) {
        best = { vec: c.vec, kind: c.kind, score };
      }
    }
  }

  // If no vertex/midpoint/face_center matched, check closest point on the 12 bounding-box edge lines
  if (!best) {
    const edgePairs: Array<[THREE.Vector3, THREE.Vector3]> = [
      [new THREE.Vector3(minLocal.x, minLocal.y, minLocal.z), new THREE.Vector3(maxLocal.x, minLocal.y, minLocal.z)],
      [new THREE.Vector3(minLocal.x, maxLocal.y, minLocal.z), new THREE.Vector3(maxLocal.x, maxLocal.y, minLocal.z)],
      [new THREE.Vector3(minLocal.x, minLocal.y, maxLocal.z), new THREE.Vector3(maxLocal.x, minLocal.y, maxLocal.z)],
      [new THREE.Vector3(minLocal.x, maxLocal.y, maxLocal.z), new THREE.Vector3(maxLocal.x, maxLocal.y, maxLocal.z)],
      [new THREE.Vector3(minLocal.x, minLocal.y, minLocal.z), new THREE.Vector3(minLocal.x, maxLocal.y, minLocal.z)],
      [new THREE.Vector3(maxLocal.x, minLocal.y, minLocal.z), new THREE.Vector3(maxLocal.x, maxLocal.y, minLocal.z)],
      [new THREE.Vector3(minLocal.x, minLocal.y, maxLocal.z), new THREE.Vector3(minLocal.x, maxLocal.y, maxLocal.z)],
      [new THREE.Vector3(maxLocal.x, minLocal.y, maxLocal.z), new THREE.Vector3(maxLocal.x, maxLocal.y, maxLocal.z)],
      [new THREE.Vector3(minLocal.x, minLocal.y, minLocal.z), new THREE.Vector3(minLocal.x, minLocal.y, maxLocal.z)],
      [new THREE.Vector3(maxLocal.x, minLocal.y, minLocal.z), new THREE.Vector3(maxLocal.x, minLocal.y, maxLocal.z)],
      [new THREE.Vector3(minLocal.x, maxLocal.y, minLocal.z), new THREE.Vector3(minLocal.x, maxLocal.y, maxLocal.z)],
      [new THREE.Vector3(maxLocal.x, maxLocal.y, minLocal.z), new THREE.Vector3(maxLocal.x, maxLocal.y, maxLocal.z)],
    ];
    const line = new THREE.Line3();
    const closest = new THREE.Vector3();
    for (const [la, lb] of edgePairs) {
      line.set(la.applyMatrix4(matrixWorld), lb.applyMatrix4(matrixWorld));
      line.closestPointToPoint(hitWorld, true, closest);
      const d = closest.distanceTo(hitWorld);
      if (d <= snapRadiusMm * 0.75 && (!best || d < best.score)) {
        best = { vec: closest.clone(), kind: 'edge_line', score: d };
      }
    }
  }

  const chosen = best ? best.vec : hitWorld;
  const kind: SnapKind = best ? best.kind : 'surface';

  return {
    point: [round1(chosen.x), round1(chosen.y), round1(chosen.z)],
    kind,
    label: SNAP_KIND_LABELS[kind],
    partId,
  };
}

/**
 * 將鎖定目標點投影到目前拖曳邊的外推向量軸上，回傳該邊應調整的尺寸變化量 (mm)
 */
export function projectSnapOntoDragAxis(
  startEdgeWorld: THREE.Vector3,
  dragAxisWorld: THREE.Vector3,
  snapWorld: [number, number, number],
): number {
  const delta = new THREE.Vector3(
    snapWorld[0] - startEdgeWorld.x,
    snapWorld[1] - startEdgeWorld.y,
    snapWorld[2] - startEdgeWorld.z,
  );
  return round1(delta.dot(dragAxisWorld));
}

/**
 * 計算兩點於世界座標系之 X / Y / Z 軸向距離與總直線距離 (mm)
 */
export function computeAxisDistance(
  a: [number, number, number],
  b: [number, number, number],
): AxisDistanceResult {
  const signedDx = round1(b[0] - a[0]);
  const signedDy = round1(b[1] - a[1]);
  const signedDz = round1(b[2] - a[2]);
  const dx = Math.abs(signedDx);
  const dy = Math.abs(signedDy);
  const dz = Math.abs(signedDz);
  const distance = round1(Math.hypot(dx, dy, dz));
  return { dx, dy, dz, signedDx, signedDy, signedDz, distance };
}
