import { buildCamPanelIr, type CamPanelIr } from './camIr';
import { getEdgeBandMaterialCode, isJHandleDoor, isPanelShaped } from './oversizeRules';
import { routeWorkOrderToProductionBatch, type RoutedPanelInstance } from './productionRouter';
import type { EdgeSide, PanelRecipe, WorkOrder } from './types';

export type LabelPrintMode = 'single_per_page' | 'roll' | 'roll_70x100';

export type HandleMarkerPrefix = '' | '◣' | 'S' | 'U' | 'J';

export interface LabelEdgeInfo {
  bandText: string;
  isHandleEdge: boolean;
  handlePrefix: HandleMarkerPrefix;
}

export interface LabelDiagramGroove {
  /** 正規化座標 [0..1]，X: 左(背) -> 右(前 •)，Y: 上 -> 下 */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 第6面(反面)之洗溝顯示為斜線填滿，第5面顯示為實線填滿 */
  hatched: boolean;
}

export interface LabelDiagramHole {
  /** 正規化座標 [0..1] */
  nx: number;
  ny: number;
  kind: 'pin' | 'kd_cup' | 'hinge' | 'other';
  /** 第5面圓盤無填色/第6面實線填滿（或依孔位屬性區分） */
  filled: boolean;
  hingeSide?: 'left' | 'right';
}

export interface PanelLabelDiagram {
  grainMark: '川' | '三';
  topDimMm: number;
  rightDimMm: number;
  edges: Record<EdgeSide, LabelEdgeInfo>;
  grooves: LabelDiagramGroove[];
  holes: LabelDiagramHole[];
}

export interface PanelLabelData {
  key: string;
  unitId: string;
  unitIndex: string;
  unitTitle: string;
  partId: string;
  partName: string;
  displayPartName: string;
  /** 1. 工作單號 */
  orderId: string;
  /** 2. 批次號 */
  batchNo: string;
  /** 3. 訂單類型 */
  orderType: string;
  /** 4. 拆單人員代號（取中間字） */
  staffCode: string;
  customerName: string;
  dueDate: string;
  projectName: string;
  cabinetLabel: string;
  materialLabel: string;
  finishSizeText: string;
  cutSizeText: string;
  remark: string;
  /** 5. 8 碼純數字工件條碼（QR Code 真實編碼內容） */
  numericId: string;
  barcode: string;
  /** 底部加工狀態 */
  grooveCode: string;
  shapingFlag: 'Y' | 'N';
  drillCode: '6S' | 'ABD' | 'N';
  hingeFlag: 'Y' | 'N';
  isLaminationChild: boolean;
  isScrapCore: boolean;
  productionLine: string;
  diagram: PanelLabelDiagram;
}

/**
 * 拆單人員代號：取中間字（例如「顏佑丞」→「佑」）
 */
export function extractStaffMiddleChar(staffName: string): string {
  const trimmed = (staffName || '').trim();
  if (!trimmed) return '';
  return trimmed[Math.floor(trimmed.length / 2)] ?? trimmed[0];
}

function resolveHandlePrefixForSide(
  recipe: PanelRecipe,
  side: EdgeSide,
): HandleMarkerPrefix {
  for (const f of recipe.features) {
    if (f.target.edge !== side) continue;
    if (f.feature_code === 'EDGE_BEVEL_45') return '◣';
    if (f.feature_code === 'EDGE_J_HANDLE_FULL') return 'J';
    if (f.feature_code === 'EDGE_U_GROOVE') return 'U';
  }
  if (recipe.is_bevel_handle && side === 'top' && !recipe.features.some((f) => f.feature_code === 'EDGE_BEVEL_45')) {
    return '◣';
  }
  if (isJHandleDoor(recipe) && side === 'top' && !recipe.features.some((f) => f.feature_code === 'EDGE_J_HANDLE_FULL')) {
    return 'J';
  }
  return '';
}

function buildEdgeInfo(recipe: PanelRecipe, recipeSide: EdgeSide): LabelEdgeInfo {
  const raw = getEdgeBandMaterialCode(recipe, recipeSide);
  const cleanCode = raw.replace(/^RW_/, '');
  const prefix = resolveHandlePrefixForSide(recipe, recipeSide);
  const isHandleEdge = prefix !== '';
  const bandText = cleanCode
    ? isHandleEdge
      ? `${prefix}_${cleanCode}`
      : cleanCode
    : '';
  return {
    bandText,
    isHandleEdge,
    handlePrefix: prefix,
  };
}

/**
 * 依據第五面投影座標規則將 PanelRecipe 的四邊映射至標籤圖示四邊（top / bottom / left / right），
 * 確保右邊固定為前邊 (•)、左側板/右側板與門板鉸鍊/把手方位完全正確。
 */
function mapRecipeEdgesToLabelDiagram(recipe: PanelRecipe): Record<EdgeSide, LabelEdgeInfo> {
  if (recipe.grain === 'horizontal') {
    return {
      top: buildEdgeInfo(recipe, 'left'),
      bottom: buildEdgeInfo(recipe, 'right'),
      left: buildEdgeInfo(recipe, 'bottom'),
      right: buildEdgeInfo(recipe, 'top'),
    };
  }
  if (recipe.part_id === '01-L') {
    return {
      top: buildEdgeInfo(recipe, 'top'),
      bottom: buildEdgeInfo(recipe, 'bottom'),
      left: buildEdgeInfo(recipe, 'right'),
      right: buildEdgeInfo(recipe, 'left'),
    };
  }
  if (recipe.part_id === '01-R') {
    return {
      top: buildEdgeInfo(recipe, 'top'),
      bottom: buildEdgeInfo(recipe, 'bottom'),
      left: buildEdgeInfo(recipe, 'left'),
      right: buildEdgeInfo(recipe, 'right'),
    };
  }
  if (recipe.part_role === 'door') {
    // 門板第五面為背面（開鉸鍊面），因此左右需鏡像對應
    return {
      top: buildEdgeInfo(recipe, 'top'),
      bottom: buildEdgeInfo(recipe, 'bottom'),
      left: buildEdgeInfo(recipe, 'right'),
      right: buildEdgeInfo(recipe, 'left'),
    };
  }
  return {
    top: buildEdgeInfo(recipe, 'top'),
    bottom: buildEdgeInfo(recipe, 'bottom'),
    left: buildEdgeInfo(recipe, 'left'),
    right: buildEdgeInfo(recipe, 'right'),
  };
}

function hasAnyHandleProcessing(recipe: PanelRecipe): boolean {
  if (recipe.is_bevel_handle || isJHandleDoor(recipe)) return true;
  if (
    recipe.features.some(
      (f) =>
        f.feature_code === 'EDGE_BEVEL_45' ||
        f.feature_code === 'EDGE_J_HANDLE_FULL' ||
        f.feature_code === 'EDGE_U_GROOVE',
    )
  ) {
    return true;
  }
  const remarkText = `${recipe.remarks?.auto_remark ?? ''} ${recipe.remarks?.manual_override_remark ?? ''}`;
  return /把手|斜背|斜型/.test(remarkText);
}

function buildDiagramGeometry(
  inst: RoutedPanelInstance,
  cam: CamPanelIr,
): Pick<PanelLabelDiagram, 'grooves' | 'holes'> {
  const recipe = inst.recipe;
  const L = Math.max(1, cam.lengthMm);
  const W = Math.max(1, cam.widthMm);
  const grooves: LabelDiagramGroove[] = [];
  const holes: LabelDiagramHole[] = [];

  for (const op of cam.ops) {
    if (op.kind === 'slot') {
      const halfW = op.width / 2;
      const nx0 = Math.max(0, Math.min(1, 1 - (Math.max(op.y0, op.y1) + halfW) / W));
      const nx1 = Math.max(0, Math.min(1, 1 - (Math.min(op.y0, op.y1) - halfW) / W));
      const ny0 = Math.max(0, Math.min(1, Math.min(op.x0, op.x1) / L));
      const ny1 = Math.max(0, Math.min(1, Math.max(op.x0, op.x1) / L));
      grooves.push({
        x0: nx0,
        y0: ny0,
        x1: Math.max(nx0 + 0.03, nx1),
        y1: ny1,
        hatched: op.face === 6,
      });
    } else if (op.kind === 'drill_vertical') {
      const nx = Math.max(0.03, Math.min(0.97, 1 - op.y / W));
      const ny = Math.max(0.03, Math.min(0.97, op.x / L));
      const isHinge = op.diameter >= 30;
      const isKdCup = !isHinge && op.diameter >= 12;
      let hingeSide: 'left' | 'right' | undefined;
      if (isHinge) {
        hingeSide = nx >= 0.5 ? 'right' : 'left';
      }
      holes.push({
        nx,
        ny,
        kind: isHinge ? 'hinge' : isKdCup ? 'kd_cup' : 'pin',
        filled: op.face === 6,
        hingeSide,
      });
    }
  }

  // 若門板有 hinge_cup 但 cam.ops 未納入（安全保底）
  if (recipe.part_role === 'door' && !holes.some((h) => h.kind === 'hinge')) {
    const hingeGroup = (recipe.hardware_groups ?? []).find((g) => g.kind === 'hinge_cup');
    if (hingeGroup) {
      const hingeSide: 'left' | 'right' = hingeGroup.edge === 'left' ? 'right' : 'left';
      const nx = hingeSide === 'right' ? 0.92 : 0.08;
      const count = L >= 1500 ? 4 : L >= 900 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const ny = 0.12 + (i * 0.76) / (count - 1);
        holes.push({
          nx,
          ny,
          kind: 'hinge',
          filled: false,
          hingeSide,
        });
      }
    }
  }

  return { grooves, holes };
}

/**
 * 將工單內所有實體板件（含 qty 展開、貼合 8mm 子板與 LR000 廢料芯板）轉換為 70×100mm 標籤資料列
 */
export function buildOrderLabels(order: WorkOrder): PanelLabelData[] {
  const batch = routeWorkOrderToProductionBatch(order);
  const h = order.header;
  const staffCode = extractStaffMiddleChar(h.splitterStaff);
  const opIdSeed = { next: 28633700 };

  return batch.instances.map((inst, idx) => {
    const recipe = inst.recipe;
    const cam = buildCamPanelIr(inst, opIdSeed);

    const drillOps = cam.ops.filter(
      (o) => o.kind === 'drill_vertical' || o.kind === 'drill_side',
    );
    const hasDrills = drillOps.length > 0;
    const isNameAbdEligible =
      recipe.part_name.includes('抽') || recipe.part_name.includes('橫');
    const allAbd =
      hasDrills && drillOps.every((o) => 'isAbdEndJoint' in o && Boolean(o.isAbdEndJoint));
    const drillCode: '6S' | 'ABD' | 'N' = !hasDrills
      ? 'N'
      : isNameAbdEligible && allAbd
        ? 'ABD'
        : '6S';

    const hasHinge = (recipe.hardware_groups ?? []).some((g) => g.kind === 'hinge_cup');
    const hasShaping =
      isPanelShaped(recipe) || Boolean(recipe.has_shaping) || hasAnyHandleProcessing(recipe);

    const displayPartName =
      recipe.is_bevel_handle && !recipe.part_name.includes('◣')
        ? `${recipe.part_name}◣`
        : recipe.part_name;

    const { grooves, holes } = buildDiagramGeometry(inst, cam);

    return {
      key: `${inst.unit.id}-${inst.panelNo}-${inst.numericId}-${idx}`,
      unitId: inst.unit.id,
      unitIndex: inst.unit.unitIndex,
      unitTitle: inst.unit.title,
      partId: recipe.part_id,
      partName: recipe.part_name,
      displayPartName,
      orderId: h.orderId,
      batchNo: batch.batchNo,
      orderType: h.orderType || '訂單',
      staffCode,
      customerName: h.customerName,
      dueDate: h.dueDate,
      projectName: h.projectName,
      cabinetLabel: `${inst.unit.unitIndex}${inst.unit.title}`,
      materialLabel: `${recipe.material_code}_${inst.thickness}mm`,
      finishSizeText: `${inst.grainLen}*${inst.crossWid}*${inst.thickness}`,
      cutSizeText: `${inst.cutDimensions.grain_length}*${inst.cutDimensions.cross_width}`,
      remark: inst.remark,
      numericId: inst.numericId,
      barcode: inst.barcode,
      grooveCode: recipe.groove_code ?? '',
      shapingFlag: hasShaping ? 'Y' : 'N',
      drillCode,
      hingeFlag: hasHinge ? 'Y' : 'N',
      isLaminationChild: Boolean(inst.isLaminationChild),
      isScrapCore: Boolean(inst.isScrapCore),
      productionLine: inst.productionLine,
      diagram: {
        grainMark: recipe.grain === 'horizontal' ? '三' : '川',
        topDimMm: inst.crossWid,
        rightDimMm: inst.grainLen,
        edges: mapRecipeEdgesToLabelDiagram(recipe),
        grooves,
        holes,
      },
    };
  });
}
