import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Clipper, FillRule, Path64, Paths64, Point64 } from 'clipper2-js';
import { getFeatureDef } from '../core/catalog';
import { computeStepTangentRadiusMm, resolveRectHoleBounds } from '../core/drc';
import { expandHardwareHoles } from '../core/hardware';
import type { CornerPos, EdgeSide, PanelFeature, PanelRecipe } from '../core/types';
import { extractPanelHoleCentersLocal } from './measureSnap';

// Clipper2 uses integer coordinates; 1000 = 0.001mm (micrometer) precision.
const CLIPPER_SCALE = 1000;

function toClipperPath(pts: Array<[number, number]>): Path64 {
  const path = new Path64();
  for (const [x, y] of pts) {
    path.push(new Point64(Math.round(x * CLIPPER_SCALE), Math.round(y * CLIPPER_SCALE)));
  }
  return path;
}

function fromClipperPath(path: Path64): THREE.Vector2[] {
  return path.map((pt) => new THREE.Vector2(pt.x / CLIPPER_SCALE, pt.y / CLIPPER_SCALE));
}

function buildCornerArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
  segments = 14,
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= segments; i++) {
    const a = startAngle + ((endAngle - startAngle) * i) / segments;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/**
 * Pipeline 1: Build 2D outer contour + holes using Clipper2 boolean difference.
 * Returns a list of THREE.Shape ready for ExtrudeGeometry.
 */
export interface GrooveRectSpec {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  zMin: number;
  zMax: number;
  kind: 'linear' | 'back_groove';
}

export function resolvePanelGrooveSpec(recipe: PanelRecipe): {
  edge: EdgeSide;
  face: 'front' | 'back';
  offset_from_edge: number;
  groove_width: number;
  groove_depth: number;
} {
  const defaultEdge: EdgeSide =
    recipe.groove_code === '108'
      ? 'bottom'
      : recipe.part_id === '01-L'
        ? 'right'
        : recipe.part_id === '01-R'
          ? 'left'
          : 'top';
  const defaultFace: 'front' | 'back' = recipe.part_id === '02-T' ? 'back' : 'front';
  const s = recipe.groove_spec;
  return {
    edge: s?.edge ?? defaultEdge,
    face: s?.face ?? defaultFace,
    offset_from_edge: s?.offset_from_edge ?? 18,
    groove_width: s?.groove_width ?? 8,
    groove_depth: s?.groove_depth ?? 8,
  };
}

export function extractGrooveRects(recipe: PanelRecipe): GrooveRectSpec[] {
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const T = recipe.dimensions.thickness;
  const grooves: GrooveRectSpec[] = [];

  for (const f of recipe.features) {
    if (f.feature_code !== 'FACE_GROOVE_LINEAR') continue;
    const edge = f.target.edge ?? 'bottom';
    const face = f.target.face ?? 'front';
    const gw = Math.max(3, f.params.groove_width ?? 11);
    const gd = Math.max(1, Math.min(T - 1, f.params.groove_depth ?? 11));
    const off = f.params.offset_from_edge ?? 15;
    const mEnds = Math.max(0, f.params.margin_ends ?? 0);
    const mStart = Math.max(0, f.params.margin_start ?? mEnds);
    const mEnd = Math.max(0, f.params.margin_end ?? mEnds);
    const padStart = mStart === 0 ? 1 : 0;
    const padEnd = mEnd === 0 ? 1 : 0;

    let x0 = 0;
    let x1 = 0;
    let y0 = 0;
    let y1 = 0;
    if (edge === 'bottom') {
      x0 = -W / 2 + mStart - padStart;
      x1 = W / 2 - mEnd + padEnd;
      y0 = -L / 2 + off;
      y1 = y0 + gw;
    } else if (edge === 'top') {
      x0 = -W / 2 + mStart - padStart;
      x1 = W / 2 - mEnd + padEnd;
      y1 = L / 2 - off;
      y0 = y1 - gw;
    } else if (edge === 'left') {
      x0 = -W / 2 + off;
      x1 = x0 + gw;
      y0 = -L / 2 + mStart - padStart;
      y1 = L / 2 - mEnd + padEnd;
    } else {
      x1 = W / 2 - off;
      x0 = x1 - gw;
      y0 = -L / 2 + mStart - padStart;
      y1 = L / 2 - mEnd + padEnd;
    }

    if (x1 > x0 + 0.5 && y1 > y0 + 0.5) {
      grooves.push({
        x0,
        y0,
        x1,
        y1,
        zMin: face === 'front' ? T / 2 - gd : -T / 2,
        zMax: face === 'front' ? T / 2 : -T / 2 + gd,
        kind: 'linear',
      });
    }
  }

  if (recipe.groove_code === '8' || recipe.groove_code === '108') {
    const spec = resolvePanelGrooveSpec(recipe);
    const gd = Math.max(1, Math.min(T - 1, spec.groove_depth));
    const gw = Math.max(3, spec.groove_width);
    const off = Math.max(0, spec.offset_from_edge);
    const zMin = spec.face === 'front' ? T / 2 - gd : -T / 2;
    const zMax = spec.face === 'front' ? T / 2 : -T / 2 + gd;
    if (spec.edge === 'right') {
      grooves.push({ x0: W / 2 - off - gw, y0: -L / 2 - 1, x1: W / 2 - off, y1: L / 2 + 1, zMin, zMax, kind: 'back_groove' });
    } else if (spec.edge === 'left') {
      grooves.push({ x0: -W / 2 + off, y0: -L / 2 - 1, x1: -W / 2 + off + gw, y1: L / 2 + 1, zMin, zMax, kind: 'back_groove' });
    } else if (spec.edge === 'bottom') {
      grooves.push({ x0: -W / 2 - 1, y0: -L / 2 + off, x1: W / 2 + 1, y1: -L / 2 + off + gw, zMin, zMax, kind: 'back_groove' });
    } else {
      grooves.push({ x0: -W / 2 - 1, y0: L / 2 - off - gw, x1: W / 2 + 1, y1: L / 2 - off, zMin, zMax, kind: 'back_groove' });
    }
  }

  return grooves;
}

export function build2DShapes(
  recipe: PanelRecipe,
  edgeInsets: Record<EdgeSide, number> = { top: 0, bottom: 0, left: 0, right: 0 },
  extraGrooves: GrooveRectSpec[] = [],
): THREE.Shape[] {
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;

  const left = -W / 2 + edgeInsets.left;
  const right = W / 2 - edgeInsets.right;
  const bottom = -L / 2 + edgeInsets.bottom;
  const top = L / 2 - edgeInsets.top;

  const outerPts: Array<[number, number]> = [];

  if (recipe.base_shape === 'circle') {
    const rx = (right - left) / 2;
    const ry = (top - bottom) / 2;
    const cx = (left + right) / 2;
    const cy = (bottom + top) / 2;
    const segs = 64;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      outerPts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
  } else if (recipe.base_shape === 'arch') {
    const r = (right - left) / 2;
    const archCenterY = top - r;
    outerPts.push([left, bottom]);
    outerPts.push([right, bottom]);
    if (archCenterY > bottom) {
      outerPts.push([right, archCenterY]);
    }
    outerPts.push(...buildCornerArc((left + right) / 2, archCenterY, r, 0, Math.PI, 32));
    if (archCenterY > bottom) {
      outerPts.push([left, archCenterY]);
    }
  } else {
    const cornerRadii: Record<CornerPos, number> = {
      bottom_left: 0,
      bottom_right: 0,
      top_right: 0,
      top_left: 0,
    };
    for (const f of recipe.features) {
      if (f.feature_code === 'CORNER_RADIUS' && f.target.corner) {
        const maxR = Math.min((right - left) / 2 - 1, (top - bottom) / 2 - 1);
        const r = Math.max(0, Math.min(f.params.radius ?? 50, maxR));
        cornerRadii[f.target.corner] = r;
      }
    }

    if (cornerRadii.bottom_left > 0 && edgeInsets.bottom === 0 && edgeInsets.left === 0) {
      const r = cornerRadii.bottom_left;
      outerPts.push(...buildCornerArc(left + r, bottom + r, r, Math.PI, Math.PI * 1.5));
    } else {
      outerPts.push([left, bottom]);
    }

    if (cornerRadii.bottom_right > 0 && edgeInsets.bottom === 0 && edgeInsets.right === 0) {
      const r = cornerRadii.bottom_right;
      outerPts.push(...buildCornerArc(right - r, bottom + r, r, Math.PI * 1.5, Math.PI * 2));
    } else {
      outerPts.push([right, bottom]);
    }

    if (cornerRadii.top_right > 0 && edgeInsets.top === 0 && edgeInsets.right === 0) {
      const r = cornerRadii.top_right;
      outerPts.push(...buildCornerArc(right - r, top - r, r, 0, Math.PI * 0.5));
    } else {
      outerPts.push([right, top]);
    }

    if (cornerRadii.top_left > 0 && edgeInsets.top === 0 && edgeInsets.left === 0) {
      const r = cornerRadii.top_left;
      outerPts.push(...buildCornerArc(left + r, top - r, r, Math.PI * 0.5, Math.PI));
    } else {
      outerPts.push([left, top]);
    }
  }

  const subject = new Paths64();
  subject.push(toClipperPath(outerPts));

  const holePaths = new Paths64();
  for (const f of recipe.features) {
    if (f.feature_code === 'HOLE_RECT') {
      const bounds = resolveRectHoleBounds(recipe, f);
      const cx = bounds.cx - W / 2;
      const cy = bounds.cy - L / 2;
      const hw = Math.max(5, bounds.w / 2);
      const hh = Math.max(5, bounds.h / 2);
      holePaths.push(
        toClipperPath([
          [cx - hw, cy - hh],
          [cx + hw, cy - hh],
          [cx + hw, cy + hh],
          [cx - hw, cy + hh],
        ]),
      );
    } else if (f.feature_code === 'EDGE_NOTCH_RECT' && f.target.edge) {
      const edge = f.target.edge;
      const off = f.params.offset_start ?? 179;
      const span = Math.max(10, f.params.slot_span ?? 61);
      const d = Math.max(5, f.params.depth ?? 19);
      const pad = 2;
      if (edge === 'right') {
        const y0 = -L / 2 + off;
        const y1 = y0 + span;
        holePaths.push(
          toClipperPath([
            [W / 2 - d, y0],
            [W / 2 + pad, y0],
            [W / 2 + pad, y1],
            [W / 2 - d, y1],
          ]),
        );
      } else if (edge === 'left') {
        const y0 = -L / 2 + off;
        const y1 = y0 + span;
        holePaths.push(
          toClipperPath([
            [-W / 2 - pad, y0],
            [-W / 2 + d, y0],
            [-W / 2 + d, y1],
            [-W / 2 - pad, y1],
          ]),
        );
      } else if (edge === 'bottom') {
        const x0 = -W / 2 + off;
        const x1 = x0 + span;
        holePaths.push(
          toClipperPath([
            [x0, -L / 2 - pad],
            [x1, -L / 2 - pad],
            [x1, -L / 2 + d],
            [x0, -L / 2 + d],
          ]),
        );
      } else {
        const x0 = -W / 2 + off;
        const x1 = x0 + span;
        holePaths.push(
          toClipperPath([
            [x0, L / 2 - d],
            [x1, L / 2 - d],
            [x1, L / 2 + pad],
            [x0, L / 2 + pad],
          ]),
        );
      }
    } else if (f.feature_code === 'EDGE_STEP_TANGENT_R') {
      // Stepped depth transition with exact tangent arc R = (trans² + step²)/(2*step), e.g. P.3 R950.46
      const edge = f.target.edge ?? 'bottom';
      const leftSpan = Math.max(50, f.params.left_span ?? 918);
      const transSpan = Math.max(40, f.params.trans_span ?? 358);
      const stepD = Math.max(5, f.params.step_depth ?? 70);
      const R = computeStepTangentRadiusMm(transSpan, stepD);
      const pad = 4;
      const segs = 32;

      if (edge === 'bottom' || edge === 'top') {
        const xStart = -W / 2 + leftSpan;
        const xTransEnd = Math.min(W / 2 - 20, xStart + transSpan);
        const pts: Array<[number, number]> = [];
        if (edge === 'bottom') {
          // Arc center at (xTransEnd, -L/2 + stepD - R), tangent to horizontal line y = -L/2 + stepD at x = xTransEnd
          const cyArc = -L / 2 + stepD - R;
          const aStart = Math.atan2(-L / 2 - cyArc, xStart - xTransEnd);
          const aEnd = Math.PI / 2;
          pts.push([xStart, -L / 2 - pad]);
          pts.push([W / 2 + pad, -L / 2 - pad]);
          pts.push([W / 2 + pad, -L / 2 + stepD]);
          pts.push([xTransEnd, -L / 2 + stepD]);
          for (let i = 1; i <= segs; i++) {
            const a = aEnd + ((aStart - aEnd) * i) / segs;
            pts.push([xTransEnd + Math.cos(a) * R, cyArc + Math.sin(a) * R]);
          }
        } else {
          const cyArc = L / 2 - stepD + R;
          const aStart = Math.atan2(L / 2 - cyArc, xStart - xTransEnd);
          const aEnd = -Math.PI / 2;
          pts.push([xStart, L / 2 + pad]);
          for (let i = 0; i <= segs; i++) {
            const a = aStart + ((aEnd - aStart) * i) / segs;
            pts.push([xTransEnd + Math.cos(a) * R, cyArc + Math.sin(a) * R]);
          }
          pts.push([W / 2 + pad, L / 2 - stepD]);
          pts.push([W / 2 + pad, L / 2 + pad]);
        }
        holePaths.push(toClipperPath(pts));
      }
    } else if (f.feature_code === 'HOLE_CIRCLE') {
      const cx = (f.params.cx ?? W / 2) - W / 2;
      const cy = (f.params.cy ?? L / 2) - L / 2;
      const r = Math.max(5, (f.params.diameter ?? 120) / 2);
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      holePaths.push(toClipperPath(pts));
    } else if (f.feature_code === 'CORNER_NOTCH_RECT' && f.target.corner) {
      const nw = Math.max(5, f.params.w ?? 100);
      const nh = Math.max(5, f.params.h ?? 100);
      const pad = 2; // extend slightly outside outer boundary for clean boolean subtraction
      if (f.target.corner === 'top_left') {
        holePaths.push(toClipperPath([[left - pad, top - nh], [left + nw, top - nh], [left + nw, top + pad], [left - pad, top + pad]]));
      } else if (f.target.corner === 'top_right') {
        holePaths.push(toClipperPath([[right - nw, top - nh], [right + pad, top - nh], [right + pad, top + pad], [right - nw, top + pad]]));
      } else if (f.target.corner === 'bottom_left') {
        holePaths.push(toClipperPath([[left - pad, bottom - pad], [left + nw, bottom - pad], [left + nw, bottom + nh], [left - pad, bottom + nh]]));
      } else {
        holePaths.push(toClipperPath([[right - nw, bottom - pad], [right + pad, bottom - pad], [right + pad, bottom + nh], [right - nw, bottom + nh]]));
      }
    } else if (f.feature_code === 'CORNER_CHAMFER' && f.target.corner) {
      const cw = Math.max(5, f.params.w ?? 100);
      const ch = Math.max(5, f.params.h ?? 100);
      const pad = 2;
      if (f.target.corner === 'top_left') {
        holePaths.push(toClipperPath([[left - pad, top - ch], [left + cw, top + pad], [left - pad, top + pad]]));
      } else if (f.target.corner === 'top_right') {
        holePaths.push(toClipperPath([[right - cw, top + pad], [right + pad, top - ch], [right + pad, top + pad]]));
      } else if (f.target.corner === 'bottom_left') {
        holePaths.push(toClipperPath([[left - pad, bottom - pad], [left + cw, bottom - pad], [left - pad, bottom + ch]]));
      } else {
        holePaths.push(toClipperPath([[right - cw, bottom - pad], [right + pad, bottom - pad], [right + pad, bottom + ch]]));
      }
    } else if (f.feature_code === 'EDGE_NOTCH_ARC' && f.target.edge) {
      const rx = Math.max(10, (f.params.w ?? 160) / 2);
      const ry = Math.max(5, f.params.depth ?? 50);
      const segs = 28;
      const pts: Array<[number, number]> = [];
      const edge = f.target.edge;
      if (edge === 'top') {
        for (let i = 0; i <= segs; i++) {
          const a = Math.PI + (i / segs) * Math.PI;
          pts.push([Math.cos(a) * rx, top + 1 + Math.sin(a) * ry]);
        }
      } else if (edge === 'bottom') {
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI;
          pts.push([Math.cos(a) * rx, bottom - 1 + Math.sin(a) * ry]);
        }
      } else if (edge === 'left') {
        for (let i = 0; i <= segs; i++) {
          const a = -Math.PI / 2 + (i / segs) * Math.PI;
          pts.push([left - 1 + Math.cos(a) * ry, Math.sin(a) * rx]);
        }
      } else {
        for (let i = 0; i <= segs; i++) {
          const a = Math.PI / 2 + (i / segs) * Math.PI;
          pts.push([right + 1 + Math.cos(a) * ry, Math.sin(a) * rx]);
        }
      }
      holePaths.push(toClipperPath(pts));
    }
  }

  for (const g of extraGrooves) {
    holePaths.push(
      toClipperPath([
        [g.x0, g.y0],
        [g.x1, g.y0],
        [g.x1, g.y1],
        [g.x0, g.y1],
      ]),
    );
  }

  const resultPaths =
    holePaths.length > 0
      ? Clipper.Difference(subject, holePaths, FillRule.NonZero)
      : subject;

  const outers: THREE.Vector2[][] = [];
  const holes: THREE.Path[] = [];

  for (const p of resultPaths) {
    const area = Clipper.area(p);
    const vecs = fromClipperPath(p);
    if (vecs.length < 3) continue;
    if (area >= 0) {
      outers.push(vecs);
    } else {
      const holePath = new THREE.Path();
      holePath.setFromPoints(vecs);
      holes.push(holePath);
    }
  }

  return outers.map((pts, idx) => {
    const shape = new THREE.Shape(pts);
    if (idx === 0 && holes.length > 0) {
      shape.holes.push(...holes);
    }
    return shape;
  });
}

/**
 * Pipeline 2: Build 3D edge profile segments for an edge that has 3D milling features.
 */
function buildEdgeStripMeshes(
  recipe: PanelRecipe,
  edge: EdgeSide,
  edgeFeatures: PanelFeature[],
  stripDepth: number,
  material: THREE.Material,
): THREE.Mesh[] {
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const T = recipe.dimensions.thickness;
  const edgeLen = edge === 'top' || edge === 'bottom' ? W : L;

  type Segment =
    | { kind: 'flat'; start: number; end: number }
    | { kind: 'profile'; start: number; end: number; feature: PanelFeature };

  const intervals = edgeFeatures
    .map((f) => {
      const def = getFeatureDef(f.feature_code);
      if (def?.geometry_spec?.mode === 'full_edge') {
        return { start: 0, end: edgeLen, feature: f };
      }
      const s = Math.max(0, Math.min(edgeLen, f.params.offset_start ?? 60));
      const len = Math.max(10, f.params.cut_length ?? 200);
      const e = Math.min(edgeLen, s + len);
      return { start: s, end: e, feature: f };
    })
    .sort((a, b) => a.start - b.start);

  const segments: Segment[] = [];
  let cursor = 0;
  for (const iv of intervals) {
    if (iv.start > cursor + 0.01) {
      segments.push({ kind: 'flat', start: cursor, end: iv.start });
    }
    if (iv.end > iv.start + 0.01) {
      segments.push({ kind: 'profile', start: iv.start, end: iv.end, feature: iv.feature });
    }
    cursor = Math.max(cursor, iv.end);
  }
  if (cursor < edgeLen - 0.01) {
    segments.push({ kind: 'flat', start: cursor, end: edgeLen });
  }

  const meshes: THREE.Mesh[] = [];

  for (const seg of segments) {
    const segLen = seg.end - seg.start;
    if (segLen <= 0.1) continue;

    const secShape = new THREE.Shape();
    if (seg.kind === 'flat') {
      secShape.moveTo(0, -T / 2);
      secShape.lineTo(stripDepth, -T / 2);
      secShape.lineTo(stripDepth, T / 2);
      secShape.lineTo(0, T / 2);
      secShape.closePath();
    } else {
      const def = getFeatureDef(seg.feature.feature_code);
      let pts: number[][];
      if (seg.feature.feature_code === 'EDGE_BEVEL_45') {
        const d = Math.max(2, Math.min(T - 1, seg.feature.params.depth ?? 14));
        pts = [
          [0, T],
          [0, d],
          [d, 0],
          [stripDepth, 0],
          [stripDepth, T],
        ];
      } else if (seg.feature.feature_code === 'EDGE_CHAMFER_FULL') {
        const lip = Math.max(0, Math.min(T - 2, seg.feature.params.lip ?? 2));
        const d = T - lip;
        pts =
          lip > 0.05
            ? [
                [0, T],
                [0, d],
                [d, 0],
                [stripDepth, 0],
                [stripDepth, T],
              ]
            : [
                [0, T],
                [d, 0],
                [stripDepth, 0],
                [stripDepth, T],
              ];
      } else {
        pts = def?.geometry_spec?.profile_points_mm ?? [
          [0, T],
          [0, 0],
          [stripDepth, 0],
          [stripDepth, T],
        ];
      }
      // profile_points_mm convention: [u_inward_from_outer_edge_mm, z_from_back_face_mm]
      // u = 0 is the outer edge; u = stripDepth is the inner junction with the main panel slab (full thickness 0..T).
      // z = 0 is the back face (-T/2, facing the cabinet carcass / 朝桶身); z = T is the front face (+T/2, 門板正面外側).
      const mapped = pts.map(([uInward, zFromBack]) => {
        const u = Math.max(0, Math.min(stripDepth, uInward));
        const v = Math.max(-T / 2, Math.min(T / 2, -T / 2 + zFromBack));
        return [u, v] as [number, number];
      });
      secShape.moveTo(mapped[0][0], mapped[0][1]);
      for (let i = 1; i < mapped.length; i++) {
        secShape.lineTo(mapped[i][0], mapped[i][1]);
      }
      secShape.closePath();
    }

    const geom = new THREE.ExtrudeGeometry(secShape, {
      depth: segLen,
      bevelEnabled: false,
      curveSegments: 1,
    });

    // Map geometry vertices directly from (u: inward 0..stripDepth, v: thickness -T/2..+T/2, w: along edge 0..segLen)
    // to panel local coordinates (X: -W/2..+W/2, Y: -L/2..+L/2, Z: -T/2..+T/2) with right-handed det = +1.
    const posAttr = geom.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const u = posAttr.getX(i);
      const v = posAttr.getY(i);
      const w = posAttr.getZ(i);

      let px = 0;
      let py = 0;
      const pz = v;

      if (edge === 'top') {
        const xEnd = -W / 2 + seg.end;
        px = xEnd - w;
        py = L / 2 - u;
      } else if (edge === 'bottom') {
        const xStart = -W / 2 + seg.start;
        px = xStart + w;
        py = -L / 2 + u;
      } else if (edge === 'left') {
        const yEnd = -L / 2 + seg.end;
        px = -W / 2 + u;
        py = yEnd - w;
      } else {
        // right
        const yStart = -L / 2 + seg.start;
        px = W / 2 - u;
        py = yStart + w;
      }

      posAttr.setXYZ(i, px, py, pz);
    }
    posAttr.needsUpdate = true;
    geom.computeVertexNormals();
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(geom, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    meshes.push(mesh);
  }

  return meshes;
}

/**
 * Pipeline 3: Render 3D Hardware Drilling Cylinders (立鑽 & 側鑽)
 * matching 桶身結合方式.pdf & 鉸鍊概述.pdf diagrams.
 */
const SHARED_DRILL_CYLINDER_GEOM = new THREE.CylinderGeometry(1, 1, 1, 6);
const SHARED_DRILL_MAT_SOLID = new THREE.MeshBasicMaterial({
  transparent: true,
  opacity: 0.92,
});
const SHARED_DRILL_MAT_XRAY = new THREE.MeshBasicMaterial({
  transparent: true,
  opacity: 0.88,
});

function buildDrillingHoleMeshes(recipe: PanelRecipe, xrayMode: boolean): THREE.Mesh[] {
  const holes = expandHardwareHoles(recipe);
  if (holes.length === 0) return [];

  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const T = recipe.dimensions.thickness;

  const instanced = new THREE.InstancedMesh(
    SHARED_DRILL_CYLINDER_GEOM,
    xrayMode ? SHARED_DRILL_MAT_XRAY : SHARED_DRILL_MAT_SOLID,
    holes.length,
  );
  instanced.userData.isDrillHoleMesh = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  holes.forEach((h, idx) => {
    const r = Math.max(1, h.diameter / 2);
    const depth = Math.max(2, h.depth);
    const lx = h.x - W / 2;
    const ly = h.y - L / 2;

    dummy.rotation.set(0, 0, 0);
    if (h.surface === 'front') {
      dummy.rotation.set(Math.PI / 2, 0, 0);
      dummy.position.set(lx, ly, T / 2 - depth / 2 + 0.4);
    } else if (h.surface === 'back') {
      dummy.rotation.set(Math.PI / 2, 0, 0);
      dummy.position.set(lx, ly, -T / 2 + depth / 2 - 0.4);
    } else if (h.surface === 'left') {
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.position.set(-W / 2 + depth / 2 - 0.4, ly, h.zOffset);
    } else if (h.surface === 'right') {
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.position.set(W / 2 - depth / 2 + 0.4, ly, h.zOffset);
    } else if (h.surface === 'top') {
      dummy.position.set(lx, L / 2 - depth / 2 + 0.4, h.zOffset);
    } else {
      dummy.position.set(lx, -L / 2 + depth / 2 - 0.4, h.zOffset);
    }

    // Add 0.8mm protrusion at entry face so the hole mouth is always clearly visible even when X-Ray is off
    dummy.scale.set(r, depth + 0.8, r);
    dummy.updateMatrix();
    instanced.setMatrixAt(idx, dummy.matrix);
    instanced.setColorAt(idx, color.set(h.colorHex));
  });

  instanced.instanceMatrix.needsUpdate = true;
  if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;

  return [instanced];
}

/**
 * Remove internal partition triangles that lie entirely on any inset seam plane
 * so the panel is a single continuous one-piece solid (不截斷、無內部接縫面).
 */
function stripInternalSeamTriangles(
  geom: THREE.BufferGeometry,
  W: number,
  L: number,
  edgeInsets: Record<EdgeSide, number>,
): THREE.BufferGeometry {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom;
  const pos = nonIndexed.attributes.position;
  const norm = nonIndexed.attributes.normal;
  const uv = nonIndexed.attributes.uv;

  const keepPositions: number[] = [];
  const keepNormals: number[] = [];
  const keepUvs: number[] = [];
  const eps = 0.05;

  const isOnSeamPlane = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    if (edgeInsets.top > 0) {
      const seamY = L / 2 - edgeInsets.top;
      if (Math.abs(y1 - seamY) < eps && Math.abs(y2 - seamY) < eps && Math.abs(y3 - seamY) < eps) {
        return true;
      }
    }
    if (edgeInsets.bottom > 0) {
      const seamY = -L / 2 + edgeInsets.bottom;
      if (Math.abs(y1 - seamY) < eps && Math.abs(y2 - seamY) < eps && Math.abs(y3 - seamY) < eps) {
        return true;
      }
    }
    if (edgeInsets.left > 0) {
      const seamX = -W / 2 + edgeInsets.left;
      if (Math.abs(x1 - seamX) < eps && Math.abs(x2 - seamX) < eps && Math.abs(x3 - seamX) < eps) {
        return true;
      }
    }
    if (edgeInsets.right > 0) {
      const seamX = W / 2 - edgeInsets.right;
      if (Math.abs(x1 - seamX) < eps && Math.abs(x2 - seamX) < eps && Math.abs(x3 - seamX) < eps) {
        return true;
      }
    }
    return false;
  };

  for (let i = 0; i < pos.count; i += 3) {
    const x1 = pos.getX(i), y1 = pos.getY(i), z1 = pos.getZ(i);
    const x2 = pos.getX(i + 1), y2 = pos.getY(i + 1), z2 = pos.getZ(i + 1);
    const x3 = pos.getX(i + 2), y3 = pos.getY(i + 2), z3 = pos.getZ(i + 2);

    if (isOnSeamPlane(x1, y1, x2, y2, x3, y3)) {
      continue;
    }

    keepPositions.push(x1, y1, z1, x2, y2, z2, x3, y3, z3);
    if (norm) {
      keepNormals.push(
        norm.getX(i), norm.getY(i), norm.getZ(i),
        norm.getX(i + 1), norm.getY(i + 1), norm.getZ(i + 1),
        norm.getX(i + 2), norm.getY(i + 2), norm.getZ(i + 2),
      );
    }
    if (uv) {
      keepUvs.push(
        uv.getX(i), uv.getY(i),
        uv.getX(i + 1), uv.getY(i + 1),
        uv.getX(i + 2), uv.getY(i + 2),
      );
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(keepPositions, 3));
  if (keepNormals.length > 0) {
    out.setAttribute('normal', new THREE.Float32BufferAttribute(keepNormals, 3));
  }
  if (keepUvs.length > 0) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(keepUvs, 2));
  }
  return out;
}

/**
 * Filter out wireframe segments that lie on the internal coplanar seam lines
 * so X-Ray / wireframe view shows a single unbroken board.
 */
function buildCleanEdgesGeometry(
  geom: THREE.BufferGeometry,
  W: number,
  L: number,
  edgeInsets: Record<EdgeSide, number>,
): THREE.BufferGeometry {
  const rawEdges = new THREE.EdgesGeometry(geom, 25);
  const pos = rawEdges.attributes.position;
  const keep: number[] = [];
  const eps = 0.08;

  for (let i = 0; i < pos.count; i += 2) {
    const x1 = pos.getX(i), y1 = pos.getY(i), z1 = pos.getZ(i);
    const x2 = pos.getX(i + 1), y2 = pos.getY(i + 1), z2 = pos.getZ(i + 1);

    let onSeam = false;
    // Only hide seam lines on the untouched face (+Z) or side walls; keep the actual back-face (-Z) bevel start crease!
    if (z1 > -0.1 && z2 > -0.1) {
      if (edgeInsets.top > 0 && Math.abs(y1 - (L / 2 - edgeInsets.top)) < eps && Math.abs(y2 - (L / 2 - edgeInsets.top)) < eps) {
        onSeam = true;
      }
      if (edgeInsets.bottom > 0 && Math.abs(y1 - (-L / 2 + edgeInsets.bottom)) < eps && Math.abs(y2 - (-L / 2 + edgeInsets.bottom)) < eps) {
        onSeam = true;
      }
      if (edgeInsets.left > 0 && Math.abs(x1 - (-W / 2 + edgeInsets.left)) < eps && Math.abs(x2 - (-W / 2 + edgeInsets.left)) < eps) {
        onSeam = true;
      }
      if (edgeInsets.right > 0 && Math.abs(x1 - (W / 2 - edgeInsets.right)) < eps && Math.abs(x2 - (W / 2 - edgeInsets.right)) < eps) {
        onSeam = true;
      }
    }

    if (!onSeam) {
      keep.push(x1, y1, z1, x2, y2, z2);
    }
  }

  rawEdges.dispose();
  const clean = new THREE.BufferGeometry();
  clean.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  return clean;
}

/**
 * Build a complete Three.js Group for a single PanelRecipe as ONE unified solid board mesh + drilling cylinders.
 */
export function buildPanelGroup(
  recipe: PanelRecipe,
  material: THREE.Material,
  showDrilling = true,
  xrayMode = false,
  showWireframe = false,
): THREE.Group {
  const group = new THREE.Group();
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const T = recipe.dimensions.thickness;

  // Special rendering for Outsourced L-Curved Wall Panel (如圖5 圓弧壁板 R100/R82)
  if (recipe.base_shape === 'curved_wall') {
    const spec = recipe.curved_wall_spec ?? {
      wing_a: 150,
      wing_b: 306,
      outer_radius: 100,
    };
    const rOut = Math.max(T + 10, spec.outer_radius);
    const rIn = rOut - T;
    const straightA = Math.max(10, spec.wing_a - rOut);
    const straightB = Math.max(10, spec.wing_b - rOut);
    const segs = 24;

    // Build L-arc 2D profile in XZ plane, then extrude along Y (height = L)
    const shapePts: THREE.Vector2[] = [];
    // Outer boundary: from end of wing A -> corner arc -> end of wing B
    shapePts.push(new THREE.Vector2(rOut + straightA, -rOut));
    for (let i = 0; i <= segs; i++) {
      const a = -Math.PI / 2 - (i / segs) * (Math.PI / 2);
      shapePts.push(new THREE.Vector2(rOut + Math.cos(a) * rOut, Math.sin(a) * rOut));
    }
    shapePts.push(new THREE.Vector2(0, straightB));
    // Inner boundary: back from end of wing B -> inner arc R82 -> end of wing A
    shapePts.push(new THREE.Vector2(T, straightB));
    for (let i = segs; i >= 0; i--) {
      const a = -Math.PI / 2 - (i / segs) * (Math.PI / 2);
      shapePts.push(new THREE.Vector2(rOut + Math.cos(a) * rIn, Math.sin(a) * rIn));
    }
    shapePts.push(new THREE.Vector2(rOut + straightA, -rIn));

    const cwShape = new THREE.Shape(shapePts);
    const cwGeom = new THREE.ExtrudeGeometry(cwShape, {
      depth: L,
      bevelEnabled: false,
    });
    cwGeom.rotateX(-Math.PI / 2);
    cwGeom.translate(-spec.wing_a / 2, -L / 2, -spec.wing_b / 4);
    const cwMesh = new THREE.Mesh(cwGeom, material);
    cwMesh.userData.isMainPanelMesh = true;
    cwMesh.castShadow = !xrayMode;
    cwMesh.receiveShadow = !xrayMode;
    group.add(cwMesh);
    return group;
  }

  // Special rendering for Aluminum-Frame Glass Door (鋁框玻璃門)
  if (recipe.door_style === 'alu_glass' && recipe.base_shape === 'rectangle') {
    const frameW = Math.min(24, Math.max(14, Math.min(W, L) * 0.12));
    const outerShape = new THREE.Shape([
      new THREE.Vector2(-W / 2, -L / 2),
      new THREE.Vector2(W / 2, -L / 2),
      new THREE.Vector2(W / 2, L / 2),
      new THREE.Vector2(-W / 2, L / 2),
    ]);
    const innerHole = new THREE.Path([
      new THREE.Vector2(-W / 2 + frameW, -L / 2 + frameW),
      new THREE.Vector2(-W / 2 + frameW, L / 2 - frameW),
      new THREE.Vector2(W / 2 - frameW, L / 2 - frameW),
      new THREE.Vector2(W / 2 - frameW, -L / 2 + frameW),
    ]);
    outerShape.holes.push(innerHole);

    const frameGeom = new THREE.ExtrudeGeometry(outerShape, {
      depth: T,
      bevelEnabled: false,
    });
    frameGeom.translate(0, 0, -T / 2);
    const aluMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#27272a'),
      roughness: 0.32,
      metalness: 0.78,
      transparent: xrayMode,
      opacity: xrayMode ? 0.55 : 1,
    });
    const frameMesh = new THREE.Mesh(frameGeom, aluMat);
    frameMesh.userData.isMainPanelMesh = true;
    frameMesh.castShadow = !xrayMode;
    frameMesh.receiveShadow = !xrayMode;
    group.add(frameMesh);

    const glassW = Math.max(10, W - frameW * 2 + 4);
    const glassL = Math.max(10, L - frameW * 2 + 4);
    const glassGeom = new THREE.BoxGeometry(glassW, glassL, 5);
    const glassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#64748b'),
      roughness: 0.1,
      metalness: 0.15,
      transparent: true,
      opacity: xrayMode ? 0.2 : 0.38,
      depthWrite: false,
    });
    const glassMesh = new THREE.Mesh(glassGeom, glassMat);
    group.add(glassMesh);

    if (showDrilling) {
      const holeMeshes = buildDrillingHoleMeshes(recipe, xrayMode);
      for (const hm of holeMeshes) {
        group.add(hm);
      }
    }
    return group;
  }

  const edgeFeatures: Record<EdgeSide, PanelFeature[]> = {
    top: [],
    bottom: [],
    left: [],
    right: [],
  };
  const edgeInsets: Record<EdgeSide, number> = {
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  };

  if (recipe.base_shape === 'rectangle') {
    for (const f of recipe.features) {
      const def = getFeatureDef(f.feature_code);
      if (
        def?.category === 'edge_profile_3d' &&
        f.feature_code !== 'EDGE_NOTCH_ARC' &&
        f.feature_code !== 'EDGE_NOTCH_RECT' &&
        f.feature_code !== 'EDGE_STEP_TANGENT_R' &&
        f.target.edge
      ) {
        edgeFeatures[f.target.edge].push(f);
        let depth = 14;
        if (f.feature_code === 'EDGE_BEVEL_45') {
          depth = Math.max(2, Math.min(T - 1, f.params.depth ?? 14));
        } else if (f.feature_code === 'EDGE_CHAMFER_FULL') {
          const lip = Math.max(0, Math.min(T - 2, f.params.lip ?? 2));
          depth = T - lip;
        } else {
          const pts = def.geometry_spec?.profile_points_mm ?? [];
          depth = pts.length > 0 ? Math.max(...pts.map((p) => p[0])) : 14;
        }
        edgeInsets[f.target.edge] = Math.max(edgeInsets[f.target.edge], depth);
      }
    }
  }

  const partGeoms: THREE.BufferGeometry[] = [];
  const grooves = extractGrooveRects(recipe);

  // Main body + milled edges merged into ONE single continuous board geometry (無內部隔牆、不截斷)
  // When grooves exist, slice along Z-depth boundaries and subtract active grooves via Clipper2
  const zCoords = new Set<number>([-T / 2, T / 2]);
  for (const g of grooves) {
    const z0 = Math.max(-T / 2, Math.min(T / 2, g.zMin));
    const z1 = Math.max(-T / 2, Math.min(T / 2, g.zMax));
    if (z1 - z0 > 0.1) {
      zCoords.add(z0);
      zCoords.add(z1);
    }
  }
  const zBoundaries = Array.from(zCoords).sort((a, b) => a - b);

  for (let i = 0; i < zBoundaries.length - 1; i++) {
    const za = zBoundaries[i];
    const zb = zBoundaries[i + 1];
    const depth = zb - za;
    if (depth <= 0.05) continue;
    const zMid = (za + zb) / 2;
    const activeGrooves = grooves.filter((g) => g.zMin <= zMid && g.zMax >= zMid);
    const shapes = build2DShapes(recipe, edgeInsets, activeGrooves);
    if (shapes.length > 0) {
      const slabGeom = new THREE.ExtrudeGeometry(shapes, {
        depth,
        bevelEnabled: false,
        curveSegments: 24,
      });
      slabGeom.translate(0, 0, za);
      partGeoms.push(stripInternalSeamTriangles(slabGeom, W, L, edgeInsets));
      slabGeom.dispose();
    }
  }

  for (const edge of ['top', 'bottom', 'left', 'right'] as EdgeSide[]) {
    if (edgeFeatures[edge].length > 0 && edgeInsets[edge] > 0) {
      const stripMeshes = buildEdgeStripMeshes(
        recipe,
        edge,
        edgeFeatures[edge],
        edgeInsets[edge],
        material,
      );
      for (const m of stripMeshes) {
        partGeoms.push(stripInternalSeamTriangles(m.geometry, W, L, edgeInsets));
        m.geometry.dispose();
      }
    }
  }

  if (partGeoms.length > 0) {
    const unifiedGeom =
      partGeoms.length === 1 ? partGeoms[0] : mergeGeometries(partGeoms, false);
    if (partGeoms.length > 1) {
      for (const g of partGeoms) g.dispose();
    }

    const unifiedMesh = new THREE.Mesh(unifiedGeom, material);
    unifiedMesh.userData.isMainPanelMesh = true;
    unifiedMesh.castShadow = !xrayMode;
    unifiedMesh.receiveShadow = !xrayMode;
    group.add(unifiedMesh);

    if (xrayMode || showWireframe) {
      const cleanEdges = buildCleanEdgesGeometry(unifiedGeom, W, L, edgeInsets);
      const lineMat = new THREE.LineBasicMaterial({
        color: xrayMode ? '#94a3b8' : '#334155',
        transparent: true,
        opacity: xrayMode ? 0.45 : 0.72,
      });
      group.add(new THREE.LineSegments(cleanEdges, lineMat));
    }
  }

  // X-Ray mode groove indicator strips (solid mode already shows real carved 3D groove recess)
  if (xrayMode) {
    for (const g of grooves) {
      const cx = (g.x0 + g.x1) / 2;
      const cy = (g.y0 + g.y1) / 2;
      const cz = (g.zMin + g.zMax) / 2;
      const grooveGeom = new THREE.BoxGeometry(
        Math.max(1, g.x1 - g.x0),
        Math.max(1, g.y1 - g.y0),
        Math.max(1, g.zMax - g.zMin),
      );
      const grooveMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(g.kind === 'linear' ? '#f59e0b' : '#0f766e'),
        roughness: 0.45,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const grooveMesh = new THREE.Mesh(grooveGeom, grooveMat);
      grooveMesh.position.set(cx, cy, cz);
      group.add(grooveMesh);
    }
  }

  // Pipeline 3: 3D Hardware Drilling Cylinders
  if (showDrilling) {
    const holeMeshes = buildDrillingHoleMeshes(recipe, xrayMode);
    for (const hm of holeMeshes) {
      group.add(hm);
    }
  }

  group.userData.holeCentersLocal = extractPanelHoleCentersLocal(recipe);

  return group;
}

/**
 * Create a clean PBR-like wood/laminate MeshStandardMaterial with subtle procedural grain and X-Ray transparency support.
 */
export function createPanelMaterial(
  colorHex: string,
  grainColorHex: string,
  hasGrain: boolean,
  grainDir: 'vertical' | 'horizontal' | 'none',
  isSelected = false,
  xrayMode = false,
): THREE.MeshStandardMaterial {
  if (!hasGrain || grainDir === 'none' || xrayMode) {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      roughness: 0.55,
      metalness: 0.04,
      transparent: xrayMode,
      opacity: xrayMode ? 0.34 : 1,
      depthWrite: !xrayMode,
      emissive: isSelected ? new THREE.Color('#1d4ed8') : new THREE.Color('#000000'),
      emissiveIntensity: isSelected ? 0.16 : 0,
    });
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = colorHex;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = grainColorHex;
    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 42; i++) {
      ctx.lineWidth = 1 + (i % 3);
      ctx.beginPath();
      const pos = (i * 256) / 42;
      if (grainDir === 'vertical') {
        ctx.moveTo(pos, 0);
        ctx.bezierCurveTo(pos + 3, 85, pos - 3, 170, pos, 256);
      } else {
        ctx.moveTo(0, pos);
        ctx.bezierCurveTo(85, pos + 3, 170, pos - 3, 256, pos);
      }
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.62,
    metalness: 0.02,
    emissive: isSelected ? new THREE.Color('#1d4ed8') : new THREE.Color('#000000'),
    emissiveIntensity: isSelected ? 0.14 : 0,
  });
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m && typeof m.dispose === 'function') {
          if ('map' in m && m.map && !m.userData?.sharedMap) {
            (m.map as THREE.Texture).dispose();
          }
          m.dispose();
        }
      }
    }
  });
}
