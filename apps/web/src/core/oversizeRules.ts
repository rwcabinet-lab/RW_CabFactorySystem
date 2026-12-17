import { getEdgeBandRule, getFactoryConfig } from './factoryConfig';
import type { CutDimensionsSpec, EdgeBandCode, EdgeSide, PanelRecipe } from './types';

/**
 * 依據廠內「第一欄永遠代表順紋方向尺寸」原則，取得表單顯示用的 (順紋長, 逆紋寬) 成品尺寸。
 */
export function getFormGrainDimensions(recipe: PanelRecipe): {
  grainLen: number;
  crossWid: number;
} {
  if (recipe.grain === 'horizontal') {
    return {
      grainLen: recipe.dimensions.width,
      crossWid: recipe.dimensions.length,
    };
  }
  return {
    grainLen: recipe.dimensions.length,
    crossWid: recipe.dimensions.width,
  };
}

/**
 * 判定板件是否屬於「有造型（造型=是）」（含異形切角/挖孔/導R/洗燈溝/斜把手/圓弧等）
 */
export function isPanelShaped(recipe: PanelRecipe): boolean {
  if (recipe.has_shaping !== undefined) return recipe.has_shaping;
  if (recipe.is_bevel_handle) return true;
  if (recipe.base_shape !== 'rectangle') return true;
  return recipe.features.length > 0;
}

/**
 * 判定板件是否為 J 型把手造型門板（B261117024 實機驗證：長寬開料各 +30mm 並扣 1mm 封邊 = 淨 +29mm）
 */
export function isJHandleDoor(recipe: PanelRecipe): boolean {
  return (
    recipe.part_role === 'door' &&
    (recipe.part_name.includes('門板J') ||
      recipe.features.some((f) => f.feature_code === 'EDGE_J_HANDLE_FULL'))
  );
}

/**
 * 判定板件是否有任何封邊
 */
export function hasAnyEdgeBanding(recipe: PanelRecipe): boolean {
  const eb = recipe.edge_banding;
  const codes = eb.codes;
  if (codes) {
    return (['top', 'bottom', 'left', 'right'] as EdgeSide[]).some(
      (s) => codes[s] && codes[s] !== 'none',
    );
  }
  return eb.top > 0 || eb.bottom > 0 || eb.left > 0 || eb.right > 0;
}

/**
 * 依據《B261117024》實機 CSV/XML 驗證結果與廠內封邊設定：
 * 預設 P23 與 A23 皆在該邊扣 0.5mm（可於封邊參數設定介面調整）
 */
function getEdgeDeductionMm(code: EdgeBandCode | undefined, numericVal: number): number {
  if (code === 'none') return 0;
  if (code === 'A' || code === 'P') {
    return getEdgeBandRule(code)?.deductionMm ?? 0.5;
  }
  if (numericVal >= 2) return getEdgeBandRule('A')?.deductionMm ?? 0.5;
  if (numericVal > 0) return getEdgeBandRule('P')?.deductionMm ?? 0.5;
  return 0;
}

/**
 * 產生對應《B261117024》實機封邊料號（如 RW_P23_ER3730 / RW_A23_ER115 / RW_A29_ER115 / RW_P55_ER3730）
 */
export function getEdgeBandMaterialCode(recipe: PanelRecipe, side: EdgeSide): string {
  const eb = recipe.edge_banding;
  const code = eb.codes?.[side] ?? (eb[side] >= 2 ? 'A' : eb[side] > 0 ? 'P' : 'none');
  if (code === 'none') return '';

  const mat = recipe.material_code;
  const isBevelEdge =
    recipe.is_bevel_handle &&
    recipe.features.some((f) => f.feature_code === 'EDGE_BEVEL_45' && f.target.edge === side);
  if (isBevelEdge) {
    const prefix = getEdgeBandRule('A29')?.materialPrefix ?? 'A29';
    return `RW_${prefix}_${mat}`;
  }

  const isJEdge =
    isJHandleDoor(recipe) &&
    recipe.features.some((f) => f.feature_code === 'EDGE_J_HANDLE_FULL' && f.target.edge === side);
  if (isJEdge) {
    const prefix = getEdgeBandRule('P55')?.materialPrefix ?? 'P55';
    return `RW_${prefix}_${mat}`;
  }

  const thickPrefix =
    getEdgeBandRule(code)?.materialPrefix ?? (code === 'A' ? 'A23' : 'P23');
  return `RW_${thickPrefix}_${mat}`;
}

/**
 * 計算標準封邊扣尺後的理論淨裁切尺寸（尚未套用最小加工加大前）
 */
export function computeNetPreBandingSize(recipe: PanelRecipe): {
  netGrainLen: number;
  netCrossWid: number;
} {
  const eb = recipe.edge_banding;
  const deductTop = getEdgeDeductionMm(eb.codes?.top, eb.top);
  const deductBottom = getEdgeDeductionMm(eb.codes?.bottom, eb.bottom);
  const deductLeft = getEdgeDeductionMm(eb.codes?.left, eb.left);
  const deductRight = getEdgeDeductionMm(eb.codes?.right, eb.right);

  const netLengthY = Math.max(1, recipe.dimensions.length - deductTop - deductBottom);
  const netWidthX = Math.max(1, recipe.dimensions.width - deductLeft - deductRight);

  if (recipe.grain === 'horizontal') {
    return { netGrainLen: netWidthX, netCrossWid: netLengthY };
  }
  return { netGrainLen: netLengthY, netCrossWid: netWidthX };
}

/**
 * 依據《提出加大方案.pptx》第 1 頁與《B261117024》實機規則計算開料裁切尺寸與是否觸發「▆剖再封」：
 * 1. 不分 A、P 邊
 * 2. J 型把手門板 (DR門板J)：長寬開料各 +30mm（扣封邊 1mm 後淨 +29mm）
 * 3. 一般造型 = Y 的時候：短邊加到 150，長邊加到 350
 * 4. 無需造型時：任一邊小於 60，皆加大到 120（再扣封邊，如 45 -> 120 - 1 = 119）
 * 5. 分隔板：高加 70
 * 6. 貼合套板：高寬加 20
 * 7. 斜背：斜背另一向小於 100 需加大到 120
 */
export function evaluateOversizeCutRule(recipe: PanelRecipe): CutDimensionsSpec {
  const { grainLen, crossWid } = getFormGrainDimensions(recipe);
  const { netGrainLen, netCrossWid } = computeNetPreBandingSize(recipe);

  if (recipe.part_role === 'outsourced' || recipe.skip_oversize_mark) {
    return {
      grain_length: netGrainLen,
      cross_width: netCrossWid,
      is_oversized: false,
    };
  }

  const rules = getFactoryConfig().machining.oversizeRules;

  const isLaminatedParent =
    recipe.dimensions.thickness >= 25 || Boolean(recipe.lamination?.is_laminated);
  if (isLaminatedParent) {
    const allowance = recipe.lamination?.cut_allowance ?? rules.laminationCutAllowanceMm;
    return {
      grain_length: grainLen + allowance,
      cross_width: crossWid + allowance,
      is_oversized: false,
      oversize_reason: `貼合母件（由${rules.laminationFaceThicknessMm}mm套板高寬+${allowance}開料壓合後修邊）`,
    };
  }

  const eb = recipe.edge_banding;
  const deductGrain =
    recipe.grain === 'horizontal'
      ? getEdgeDeductionMm(eb.codes?.left, eb.left) + getEdgeDeductionMm(eb.codes?.right, eb.right)
      : getEdgeDeductionMm(eb.codes?.top, eb.top) + getEdgeDeductionMm(eb.codes?.bottom, eb.bottom);
  const deductCross =
    recipe.grain === 'horizontal'
      ? getEdgeDeductionMm(eb.codes?.top, eb.top) + getEdgeDeductionMm(eb.codes?.bottom, eb.bottom)
      : getEdgeDeductionMm(eb.codes?.left, eb.left) + getEdgeDeductionMm(eb.codes?.right, eb.right);

  let targetGrain = netGrainLen;
  let targetCross = netCrossWid;
  const reasons: string[] = [];

  if (isJHandleDoor(recipe)) {
    targetGrain = grainLen + rules.jHandleAddMm - deductGrain;
    targetCross = crossWid + rules.jHandleAddMm - deductCross;
    reasons.push(`J型把手門板開料長寬+${rules.jHandleAddMm}`);
  }

  if (recipe.is_divider) {
    targetGrain = Math.max(targetGrain, grainLen + rules.dividerHeightAddMm);
    reasons.push(`分隔板高+${rules.dividerHeightAddMm}`);
  }

  const hasBevelOrChamfer =
    Boolean(recipe.is_slanted_apron) ||
    recipe.features.some(
      (f) => f.feature_code === 'EDGE_CHAMFER_FULL' || f.feature_code === 'EDGE_BEVEL_45',
    );
  if (hasBevelOrChamfer) {
    if (grainLen < rules.slantedThresholdMm) {
      targetGrain = Math.max(targetGrain, rules.slantedEnlargeToMm - deductGrain);
      reasons.push(`斜背順紋向<${rules.slantedThresholdMm}加大至${rules.slantedEnlargeToMm}`);
    }
    if (crossWid < rules.slantedThresholdMm) {
      targetCross = Math.max(targetCross, rules.slantedEnlargeToMm - deductCross);
      reasons.push(`斜背另一向<${rules.slantedThresholdMm}加大至${rules.slantedEnlargeToMm}`);
    }
  }

  const shaped = isPanelShaped(recipe);
  const needsMachiningOrBanding =
    shaped ||
    hasAnyEdgeBanding(recipe) ||
    Boolean(recipe.has_drilling) ||
    (recipe.hardware_groups?.length ?? 0) > 0 ||
    Boolean(recipe.groove_code);

  if (shaped) {
    const grainIsShort = grainLen <= crossWid;
    const minGrain = grainIsShort ? rules.shapedMinShortMm : rules.shapedMinLongMm;
    const minCross = grainIsShort ? rules.shapedMinLongMm : rules.shapedMinShortMm;
    if (grainLen < minGrain || crossWid < minCross) {
      targetGrain = Math.max(targetGrain, minGrain);
      targetCross = Math.max(targetCross, minCross);
      reasons.push(`造型Y補至${rules.shapedMinLongMm}×${rules.shapedMinShortMm}`);
    }
  } else if (needsMachiningOrBanding) {
    if (grainLen < rules.nonShapedThresholdMm) {
      targetGrain = Math.max(targetGrain, rules.nonShapedEnlargeToMm);
      reasons.push(`無造型順紋邊<${rules.nonShapedThresholdMm}加大至${rules.nonShapedEnlargeToMm}`);
    }
    if (crossWid < rules.nonShapedThresholdMm) {
      targetCross = Math.max(targetCross, rules.nonShapedEnlargeToMm);
      reasons.push(`無造型逆紋邊<${rules.nonShapedThresholdMm}加大至${rules.nonShapedEnlargeToMm}`);
    }
  }

  const isOversized = reasons.length > 0;
  return {
    grain_length: Math.round(targetGrain * 10) / 10,
    cross_width: Math.round(targetCross * 10) / 10,
    is_oversized: isOversized,
    oversize_reason: isOversized ? reasons.join('；') : undefined,
  };
}

/**
 * 計算《貼合單》8mm 套板子件與《LR000》廢料芯板規格：
 * - 依討論確認「視厚度而定」：25mm 貼合需同步帶出 1 片 8mm LR000 廢料板芯送貼合電子鋸；
 *   30mm/40mm 則由貼合站師傅以現場不同餘料填充，不另出 LR000 單。
 */
export function computeLaminatedChildSpecs(parent: PanelRecipe): {
  childName: string;
  formGrainLen: number;
  formCrossWid: number;
  cutGrainLen: number;
  cutCrossWid: number;
  thickness: number;
  qtyPerParent: number;
  remark: string;
  needsScrapCore: boolean;
  scrapCoreMaterial: string;
  scrapCoreQtyPerParent: number;
} {
  const rules = getFactoryConfig().machining.oversizeRules;
  const { grainLen, crossWid } = getFormGrainDimensions(parent);
  const deduction = parent.lamination?.face_deduction ?? rules.laminationFaceDeductionMm;
  const allowance = parent.lamination?.cut_allowance ?? rules.laminationCutAllowanceMm;

  let childName = 'N封板';
  if (parent.part_role === 'countertop' || parent.part_name.includes('檯面')) {
    childName = 'N檯面';
  } else if (parent.part_name.includes('頂板') || parent.part_name.includes('上板')) {
    childName = 'N上板';
  } else if (parent.part_name.includes('底板') || parent.part_name.includes('下板')) {
    childName = 'N底板';
  } else if (parent.part_name.includes('側板') || parent.part_name.includes('立柱')) {
    childName = 'N側板';
  }

  const needsScrapCore = parent.dimensions.thickness === 25;

  return {
    childName,
    formGrainLen: Math.max(1, grainLen - deduction),
    formCrossWid: Math.max(1, crossWid - deduction),
    cutGrainLen: grainLen + allowance,
    cutCrossWid: crossWid + allowance,
    thickness: parent.lamination?.face_thickness ?? rules.laminationFaceThicknessMm,
    qtyPerParent: 2,
    remark: '套板',
    needsScrapCore,
    scrapCoreMaterial: 'LR000',
    scrapCoreQtyPerParent: needsScrapCore ? 1 : 0,
  };
}

/**
 * 組合板件最終顯示於表單上的備註（保留人工覆寫，並依加大規則自動確保包含「▆剖再封」與「如圖X」）
 */
export function resolveEffectivePanelRemark(
  recipe: PanelRecipe,
  assignedDrawingRef?: string,
): string {
  const base =
    recipe.remarks?.manual_override_remark !== undefined &&
    recipe.remarks.manual_override_remark.trim() !== ''
      ? recipe.remarks.manual_override_remark.trim()
      : (recipe.remarks?.auto_remark ?? '').trim();

  const cutSpec = recipe.cut_dimensions ?? evaluateOversizeCutRule(recipe);
  const parts: string[] = [];
  if (base) parts.push(base);

  const drawRef = assignedDrawingRef ?? recipe.drawing_ref;
  if (drawRef && !base.includes(drawRef)) {
    parts.push(drawRef);
  }

  if (cutSpec.is_oversized && !base.includes('剖再封')) {
    parts.push('▆剖再封');
  }

  return parts.join('/');
}
