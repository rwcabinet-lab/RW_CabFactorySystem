import { getFeatureDef } from './catalog';
import { expandHardwareHoles } from './hardware';
import type { DrcViolation, EdgeSide, PanelFeature, PanelRecipe } from './types';

export function getEdgeLengthMm(recipe: PanelRecipe, edge: EdgeSide): number {
  return edge === 'top' || edge === 'bottom'
    ? recipe.dimensions.width
    : recipe.dimensions.length;
}

/**
 * 計算大小深順 R 變徑邊的相切刀路圓弧半徑 (如 P.3: L=358, ΔD=70 -> R = (358² + 70²)/(2×70) = 950.46mm)
 */
export function computeStepTangentRadiusMm(transSpanMm: number, stepDepthMm: number): number {
  if (stepDepthMm <= 0 || transSpanMm <= 0) return 0;
  const r = (transSpanMm * transSpanMm + stepDepthMm * stepDepthMm) / (2 * stepDepthMm);
  return Math.round(r * 100) / 100;
}

/**
 * 取得板內矩形挖孔的四邊留邊與中心座標（相容舊版 cx/cy 與新版 margin_left/margin_bottom）
 */
export function resolveRectHoleBounds(
  recipe: PanelRecipe,
  feat: PanelFeature,
): {
  w: number;
  h: number;
  marginLeft: number;
  marginBottom: number;
  marginRight: number;
  marginTop: number;
  cx: number;
  cy: number;
} {
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const w = Math.max(10, feat.params.w ?? 160);
  const h = Math.max(10, feat.params.h ?? 100);

  let marginLeft: number;
  let marginBottom: number;
  if (feat.params.margin_left !== undefined || feat.params.margin_bottom !== undefined) {
    marginLeft = feat.params.margin_left ?? Math.round((W - w) / 2);
    marginBottom = feat.params.margin_bottom ?? Math.round((L - h) / 2);
  } else {
    const cx = feat.params.cx ?? W / 2;
    const cy = feat.params.cy ?? L / 2;
    marginLeft = cx - w / 2;
    marginBottom = cy - h / 2;
  }

  const cx = marginLeft + w / 2;
  const cy = marginBottom + h / 2;
  const marginRight = W - (marginLeft + w);
  const marginTop = L - (marginBottom + h);

  return { w, h, marginLeft, marginBottom, marginRight, marginTop, cx, cy };
}

/**
 * Evaluate Design Rule Checks (DRC) for a single PanelRecipe against the catalog
 * AND hardware drilling safety limits.
 */
export function validatePanelDrc(recipe: PanelRecipe): DrcViolation[] {
  const violations: DrcViolation[] = [];
  const { length, width, thickness } = recipe.dimensions;

  if (length <= 0 || width <= 0 || thickness <= 0) {
    violations.push({
      featureCode: 'PANEL_DIMENSIONS',
      severity: 'error',
      message: '板件長、寬、厚必須大於 0mm',
    });
    return violations;
  }

  if (recipe.base_shape === 'curved_wall') {
    const spec = recipe.curved_wall_spec;
    if (spec && spec.outer_radius <= thickness) {
      violations.push({
        featureCode: 'CURVED_WALL',
        severity: 'error',
        message: `圓弧壁板外弧 R (${spec.outer_radius}mm) 必須大於板厚 (${thickness}mm)`,
      });
    }
    return violations;
  }

  if (recipe.base_shape === 'circle') {
    const circleDef = getFeatureDef('BASE_CIRCLE');
    const diameter = Math.max(length, width);
    if (circleDef && !circleDef.supported_thickness.includes(thickness)) {
      violations.push({
        featureCode: 'BASE_CIRCLE',
        severity: 'error',
        message: `全圓形板僅支援 ${circleDef.supported_thickness.join(' / ')}mm 板材（目前 ${thickness}mm）`,
      });
    }
    if (diameter < 150 || diameter > 1200) {
      violations.push({
        featureCode: 'BASE_CIRCLE',
        severity: 'error',
        message: `圓板直徑需介於 150mm ~ 1200mm（目前 ${diameter}mm）`,
      });
    }
    if (Math.abs(length - width) > 0.01) {
      violations.push({
        featureCode: 'BASE_CIRCLE',
        severity: 'warning',
        message: '全圓形板建議長寬設定為相同直徑',
      });
    }
  }

  const edgeFeaturesBySide = new Map<
    EdgeSide,
    Array<{ id: string; start: number; end: number; code: string }>
  >();

  for (const feat of recipe.features) {
    const def = getFeatureDef(feat.feature_code);
    if (!def) {
      violations.push({
        featureId: feat.id,
        featureCode: feat.feature_code,
        severity: 'error',
        message: `未知加工代碼：${feat.feature_code}`,
      });
      continue;
    }

    if (!def.supported_thickness.includes(thickness)) {
      violations.push({
        featureId: feat.id,
        featureCode: feat.feature_code,
        severity: 'error',
        message: `${def.name} 僅支援 ${def.supported_thickness.join('/')}mm 板材（目前板厚 ${thickness}mm）`,
      });
    }

    if (
      feat.feature_code === 'EDGE_BEVEL_45' ||
      feat.feature_code === 'EDGE_CHAMFER_FULL' ||
      feat.feature_code === 'EDGE_CURVE_HANDLE' ||
      feat.feature_code === 'EDGE_U_GROOVE' ||
      feat.feature_code === 'EDGE_J_HANDLE_FULL'
    ) {
      const edge = feat.target.edge;
      if (feat.feature_code === 'EDGE_BEVEL_45') {
        const depth = feat.params.depth ?? 14;
        if (depth < 5 || depth > thickness - 2) {
          violations.push({
            featureId: feat.id,
            featureCode: feat.feature_code,
            severity: 'error',
            field: 'depth',
            message: `45°斜把手銑削深度需介於 5mm ~ ${thickness - 2}mm（目前 ${depth}mm，留邊 ${thickness - depth}mm）`,
          });
        }
      }
      if (feat.feature_code === 'EDGE_CHAMFER_FULL') {
        const lip = feat.params.lip ?? 2;
        if (lip < 0 || lip > thickness - 4) {
          violations.push({
            featureId: feat.id,
            featureCode: feat.feature_code,
            severity: 'error',
            field: 'lip',
            message: `全斜角留邊厚度需介於 0mm ~ ${thickness - 4}mm`,
          });
        }
      }
      if (!edge) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          message: `請指定要套用 ${def.name} 的板邊`,
        });
      } else {
        const edgeLen = getEdgeLengthMm(recipe, edge);
        const list = edgeFeaturesBySide.get(edge) ?? [];
        list.push({ id: feat.id, start: 0, end: edgeLen, code: feat.feature_code });
        edgeFeaturesBySide.set(edge, list);
      }
    }

    if (feat.feature_code === 'EDGE_J_HANDLE_PARTIAL') {
      const edge = feat.target.edge;
      const offsetStart = feat.params.offset_start ?? 60;
      const cutLength = feat.params.cut_length ?? 200;

      if (offsetStart <= 50) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'offset_start',
          message: `保留段 A 必須大於 50mm（目前 ${offsetStart}mm）`,
        });
      }
      if (cutLength < 150 || cutLength > 300) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'cut_length',
          message: `局部加工長度需介於 150mm ~ 300mm（目前 ${cutLength}mm）`,
        });
      }
      if (edge) {
        const edgeLen = getEdgeLengthMm(recipe, edge);
        const remainEnd = edgeLen - (offsetStart + cutLength);
        if (remainEnd <= 50) {
          violations.push({
            featureId: feat.id,
            featureCode: feat.feature_code,
            severity: 'error',
            field: 'cut_length',
            message: `尾端保留段 B 必須大於 50mm（目前剩餘 ${remainEnd.toFixed(0)}mm，邊長 ${edgeLen}mm）`,
          });
        }
        const list = edgeFeaturesBySide.get(edge) ?? [];
        list.push({
          id: feat.id,
          start: offsetStart,
          end: offsetStart + cutLength,
          code: feat.feature_code,
        });
        edgeFeaturesBySide.set(edge, list);
      }
    }

    if (feat.feature_code === 'EDGE_NOTCH_RECT') {
      const edge = feat.target.edge ?? 'right';
      const edgeLen = getEdgeLengthMm(recipe, edge);
      const perpLen = edge === 'top' || edge === 'bottom' ? length : width;
      const offsetStart = feat.params.offset_start ?? 179;
      const slotSpan = feat.params.slot_span ?? 61;
      const depth = feat.params.depth ?? 19;

      if (offsetStart < 0 || offsetStart + slotSpan > edgeLen) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'offset_start',
          message: `凹槽範圍 (${offsetStart}~${offsetStart + slotSpan}mm) 超出板邊總長 ${edgeLen}mm`,
        });
      }
      if (depth < 5 || depth > Math.min(300, perpLen - 40)) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'depth',
          message: `凹槽深度 (${depth}mm) 需介於 5mm ~ ${Math.min(300, perpLen - 40)}mm`,
        });
      }
      const list = edgeFeaturesBySide.get(edge) ?? [];
      list.push({
        id: feat.id,
        start: offsetStart,
        end: offsetStart + slotSpan,
        code: feat.feature_code,
      });
      edgeFeaturesBySide.set(edge, list);
    }

    if (feat.feature_code === 'EDGE_STEP_TANGENT_R') {
      const edge = feat.target.edge ?? 'bottom';
      const edgeLen = getEdgeLengthMm(recipe, edge);
      const perpLen = edge === 'top' || edge === 'bottom' ? length : width;
      const leftSpan = feat.params.left_span ?? 300;
      const transSpan = feat.params.trans_span ?? 200;
      const stepDepth = feat.params.step_depth ?? 60;

      if (leftSpan + transSpan > edgeLen - 50) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'left_span',
          message: `深段長 (${leftSpan}) + 順R過渡長 (${transSpan}) 超出板長，淺段須至少保留 50mm`,
        });
      }
      if (stepDepth < 10 || stepDepth > perpLen - 100) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'step_depth',
          message: `退縮深度差 ΔD (${stepDepth}mm) 超出板寬安全範圍`,
        });
      }
    }

    if (feat.feature_code === 'EDGE_NOTCH_ARC') {
      const w = feat.params.w ?? 160;
      const depth = feat.params.depth ?? 50;
      const edge = feat.target.edge ?? 'top';
      const edgeLen = getEdgeLengthMm(recipe, edge);
      if (w < 40 || w > 300 || w > edgeLen - 40) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'w',
          message: `弧形缺口寬度需介於 40~300mm 且兩端留邊至少 20mm`,
        });
      }
      if (depth < 15 || depth > 150) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'depth',
          message: `弧深需介於 15mm ~ 150mm（目前 ${depth}mm）`,
        });
      }
    }

    if (feat.feature_code === 'CORNER_NOTCH_RECT' || feat.feature_code === 'CORNER_CHAMFER') {
      const w = feat.params.w ?? 100;
      const h = feat.params.h ?? 100;
      const limit = feat.feature_code === 'CORNER_NOTCH_RECT' ? 400 : 300;
      if (w < 15 || w > limit || h < 15 || h > limit) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'w',
          message: `${def.name} 加工尺寸需介於 15mm ~ ${limit}mm`,
        });
      }
      if (w >= width - 40 || h >= length - 40) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          message: `${def.name} 尺寸過大，超出板件安全留邊`,
        });
      }
    }

    if (feat.feature_code === 'CORNER_RADIUS') {
      const radius = feat.params.radius ?? 82;
      if (radius < 20 || radius > 300) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'radius',
          message: `圓角半徑 R 需介於 20mm ~ 300mm（目前 ${radius}mm）`,
        });
      }
      if (radius > Math.min(length, width) - 20) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'radius',
          message: `圓角半徑過大（R=${radius}mm 超過板件邊長）`,
        });
      }
    }

    if (feat.feature_code === 'HOLE_RECT') {
      const bounds = resolveRectHoleBounds(recipe, feat);
      const minMargin = 30;
      if (bounds.w < 20 || bounds.h < 20) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'w',
          message: '矩形挖孔寬與高需至少 20mm',
        });
      }
      if (
        bounds.marginLeft < minMargin ||
        bounds.marginRight < minMargin ||
        bounds.marginBottom < minMargin ||
        bounds.marginTop < minMargin
      ) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'margin_left',
          message: `板內方孔四邊留邊須至少 ${minMargin}mm（目前左:${bounds.marginLeft.toFixed(0)} 右:${bounds.marginRight.toFixed(0)} 底:${bounds.marginBottom.toFixed(0)} 頂:${bounds.marginTop.toFixed(0)}mm）`,
        });
      }
    }

    if (feat.feature_code === 'HOLE_CIRCLE') {
      const cx = feat.params.cx ?? width / 2;
      const cy = feat.params.cy ?? length / 2;
      const dia = feat.params.diameter ?? 120;
      const r = dia / 2;
      const minMargin = 30;
      if (dia < 20 || dia > 400) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'diameter',
          message: `板內圓孔直徑需介於 20mm ~ 400mm（目前 ${dia}mm）`,
        });
      }
      if (
        cx - r < minMargin ||
        cx + r > width - minMargin ||
        cy - r < minMargin ||
        cy + r > length - minMargin
      ) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'cx',
          message: `板內圓孔須距離板邊至少 ${minMargin}mm`,
        });
      }
    }

    if (feat.feature_code === 'FACE_GROOVE_LINEAR') {
      const gw = feat.params.groove_width ?? 11;
      const gd = feat.params.groove_depth ?? 11;
      const off = feat.params.offset_from_edge ?? 15;
      if (gd > thickness - 4) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'groove_depth',
          message: `洗溝深度 D (${gd}mm) 超過板厚安全上限 ${thickness - 4}mm，將削穿板材！`,
        });
      }
      if (off < 5 || gw < 3) {
        violations.push({
          featureId: feat.id,
          featureCode: feat.feature_code,
          severity: 'error',
          field: 'offset_from_edge',
          message: '洗溝離邊距離需 ≥ 5mm 且溝寬 ≥ 3mm',
        });
      }
    }
  }

  for (const [edge, intervals] of edgeFeaturesBySide.entries()) {
    if (intervals.length <= 1) continue;
    const sorted = [...intervals].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].start < sorted[i - 1].end) {
        violations.push({
          featureId: sorted[i].id,
          featureCode: sorted[i].code,
          severity: 'error',
          message: `${edge} 邊上的多個加工段 (${sorted[i - 1].start}~${sorted[i - 1].end} 與 ${sorted[i].start}~${sorted[i].end}) 重疊！`,
        });
      }
    }
  }

  // Hardware & Drilling DRC Rules
  for (const g of recipe.hardware_groups ?? []) {
    if (g.kind === 'hinge_cup') {
      const edgeMargin = g.params.edge_margin ?? 4.5;
      const cupDepth = g.params.cup_depth ?? 12.5;
      if (edgeMargin < 3 || edgeMargin > 7) {
        violations.push({
          featureId: g.id,
          featureCode: 'HINGE_CUP',
          severity: 'error',
          message: `${g.label}：A 邊距 (${edgeMargin}mm) 超出安全範圍 3~7mm（標準 4.5~5mm）`,
        });
      }
      if (thickness <= 12 && cupDepth > 10) {
        violations.push({
          featureId: g.id,
          featureCode: 'HINGE_CUP',
          severity: 'error',
          message: `${g.label}：薄門 (${thickness}mm) 鉸杯深度需挖 10mm 以內（目前 ${cupDepth}mm）`,
        });
      }
    }
  }

  const expandedHoles = expandHardwareHoles(recipe);
  const faceHoles: typeof expandedHoles = [];

  for (const hole of expandedHoles) {
    const r = hole.diameter / 2;

    if (hole.surface === 'front' || hole.surface === 'back') {
      faceHoles.push(hole);
      if (!hole.isThrough && hole.depth > thickness - 2) {
        violations.push({
          featureId: hole.groupId,
          featureCode: hole.roleLabel,
          severity: 'error',
          message: `${hole.groupLabel}（${hole.roleLabel}）：立鑽深度 ${hole.depth}mm 超過板厚安全上限 ${thickness - 2}mm（板厚 ${thickness}mm），將鑽穿板面！`,
        });
      }
      if (
        hole.x - r < 2 ||
        hole.x + r > width - 2 ||
        hole.y - r < 2 ||
        hole.y + r > length - 2
      ) {
        violations.push({
          featureId: hole.groupId,
          featureCode: hole.roleLabel,
          severity: 'error',
          message: `${hole.groupLabel}（${hole.roleLabel}）：孔位 (${hole.x.toFixed(1)}, ${hole.y.toFixed(1)}) 超出板材邊界或距邊小於 2mm`,
        });
      }
    } else {
      if (hole.diameter > thickness - 4) {
        violations.push({
          featureId: hole.groupId,
          featureCode: hole.roleLabel,
          severity: 'error',
          message: `${hole.groupLabel}（${hole.roleLabel}）：側鑽孔徑 Ø${hole.diameter}mm 對 ${thickness}mm 板厚過大，有爆板風險！`,
        });
      }
    }
  }

  for (let i = 0; i < faceHoles.length; i++) {
    for (let j = i + 1; j < faceHoles.length; j++) {
      const a = faceHoles[i];
      const b = faceHoles[j];
      if (a.surface !== b.surface) continue;
      if (a.groupId === b.groupId) continue;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const minCenterDist = (a.diameter + b.diameter) / 2 + 1.5;
      if (dist < minCenterDist) {
        violations.push({
          featureId: b.groupId,
          featureCode: b.roleLabel,
          severity: 'error',
          message: `孔位碰撞：${a.roleLabel} 與 ${b.roleLabel} 中心距僅 ${dist.toFixed(1)}mm（最小需 ${minCenterDist.toFixed(1)}mm）`,
        });
      }
    }
  }

  return violations;
}
