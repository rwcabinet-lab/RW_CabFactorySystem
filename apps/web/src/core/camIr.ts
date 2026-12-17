import { resolveRectHoleBounds } from './drc';
import { getEdgeBandRule } from './factoryConfig';
import { expandHardwareHoles } from './hardware';
import { getEdgeBandMaterialCode } from './oversizeRules';
import type { RoutedPanelInstance } from './productionRouter';
import type { EdgeSide, PanelRecipe } from './types';

export interface CamHoleOp {
  id: number;
  kind: 'drill_vertical' | 'drill_side';
  /** WoodMachine Face: 5=正面(Top/Upper), 6=反面(Bottom), 1=前(Y=0), 2=後(Y=W), 3=右(X=L), 4=左(X=0) */
  face: 1 | 2 | 3 | 4 | 5 | 6;
  x: number;
  y: number;
  z: number;
  diameter: number;
  depth: number;
  /** 是否屬於兩端 ABD 結合排孔（用於過濾輸出 ABDMPR/*.mpr） */
  isAbdEndJoint?: boolean;
}

export interface CamSlotOp {
  id: number;
  kind: 'slot';
  face: 5 | 6;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  depth: number;
  toolName: string;
}

export interface CamMillSegment {
  endX: number;
  endY: number;
  endZ: number;
  /** 0 = 直線段 (W#2201), ±90/±180 = 圓弧角 (W#2104) */
  angleDeg: number;
}

export interface CamMillOp {
  id: number;
  kind: 'mill_contour';
  face: 5 | 6;
  startX: number;
  startY: number;
  startZ: number;
  depth: number;
  toolName: string;
  toolOffset: '左' | '右' | '中';
  segments: CamMillSegment[];
}

export type CamMachiningOp = CamHoleOp | CamSlotOp | CamMillOp;

export interface CamPanelIr {
  id: string;
  barcode: string;
  name: string;
  materialFullCode: string;
  materialDisplayName: string;
  /** 面板長 L（對應 TCN DL、XML Length、MPR _BSY） */
  lengthMm: number;
  /** 面板寬 W（對應 TCN DH、XML Width、MPR _BSX） */
  widthMm: number;
  thicknessMm: number;
  cutLengthMm: number;
  cutWidthMm: number;
  grainFlag: 'L' | 'N';
  edgeMaterials: Record<EdgeSide, string>;
  face5Id: string;
  face6Id: string;
  ops: CamMachiningOp[];
  instance: RoutedPanelInstance;
}

/**
 * 將系統內 PanelRecipe 的局部座標系 (width=X, length=Y)
 * 轉換為 WoodMachine XML / TPA TCN 的加工座標系：
 * - X 軸沿順紋面板長 (`DL` = grainLen: `0..lengthMm`)
 * - Y 軸沿逆紋面板寬 (`DH` = crossWid: `0..widthMm`)
 * - 實機基準點=3 翻面規則（直紋立板/門板）：面 5 (`face === 5`) 由上往下 (`L - localY`)，面 6 (`face === 6`) 翻面後由下往上 (`localY`)
 */
function mapLocalPointToCamXY(
  recipe: PanelRecipe,
  localXFromLeft: number,
  localYFromBottom: number,
  face: 5 | 6 = 5,
): { x: number; y: number } {
  if (recipe.grain === 'horizontal') {
    return {
      x: Math.round(localXFromLeft * 100) / 100,
      y: Math.round(localYFromBottom * 100) / 100,
    };
  }
  const xAlongDl = face === 5 ? recipe.dimensions.length - localYFromBottom : localYFromBottom;
  const yAlongDh =
    recipe.part_id === '01-R'
      ? recipe.dimensions.width - localXFromLeft
      : localXFromLeft;
  return {
    x: Math.round(xAlongDl * 100) / 100,
    y: Math.round(yAlongDh * 100) / 100,
  };
}

export function buildCamPanelIr(
  inst: RoutedPanelInstance,
  opIdSeed = { next: 28633700 },
): CamPanelIr {
  const recipe = inst.recipe;
  const lengthMm = inst.grainLen;
  const widthMm = inst.crossWid;
  const thicknessMm = inst.thickness;
  const ops: CamMachiningOp[] = [];
  const nextId = () => {
    const id = opIdSeed.next;
    opIdSeed.next += 1;
    return id;
  };

  // 1. 展開六面鑽結合五金 / 鉸鍊 / 排孔
  const isRightSidePanel = recipe.part_id === '01-R';
  const holes = expandHardwareHoles(recipe);
  for (const h of holes) {
    if (h.surface === 'front' || h.surface === 'back') {
      const face: 5 | 6 = isRightSidePanel
        ? h.surface === 'front'
          ? 6
          : 5
        : h.surface === 'front'
          ? 5
          : 6;
      const { x, y } = mapLocalPointToCamXY(recipe, h.x, h.y, face);
      const isAbd =
        h.roleLabel.includes('KD') ||
        h.roleLabel.includes('木榫') ||
        h.roleLabel.includes('快結') ||
        h.roleLabel.includes('螺絲');
      ops.push({
        id: nextId(),
        kind: 'drill_vertical',
        face,
        x,
        y,
        z: 0,
        diameter: h.diameter === 8 ? 7.8 : h.diameter,
        depth: h.depth,
        isAbdEndJoint: isAbd,
      });
    } else {
      const isHorizontal = recipe.grain === 'horizontal';
      // 直紋板面 5 基準 X=0 在頂端(top)，X=DL 在底端(bottom)
      const mappedFace: 1 | 2 | 3 | 4 =
        h.surface === 'left'
          ? isHorizontal
            ? 4
            : 1
          : h.surface === 'right'
            ? isHorizontal
              ? 3
              : 2
            : h.surface === 'bottom'
              ? isHorizontal
                ? 1
                : 3
              : isHorizontal
                ? 2
                : 4;

      const { x, y } = mapLocalPointToCamXY(recipe, h.x, h.y, isRightSidePanel ? 6 : 5);
      ops.push({
        id: nextId(),
        kind: 'drill_side',
        face: mappedFace,
        x: mappedFace === 3 || mappedFace === 4 ? (mappedFace === 4 ? 0 : lengthMm) : x,
        y: mappedFace === 1 || mappedFace === 2 ? (mappedFace === 1 ? 0 : widthMm) : y,
        z: Math.round((thicknessMm / 2 + h.zOffset) * 100) / 100,
        diameter: h.diameter === 8 ? 7.8 : h.diameter,
        depth: h.depth,
        isAbdEndJoint: true,
      });
    }
  }

  // 2. 8mm 背板溝槽（依據 3D 與 B261126011 實機規則：溝緣距後緣預設 18mm、W10 × D6.1mm → 中心距後緣 23mm）
  if (recipe.groove_code === '8') {
    const gs = recipe.groove_spec;
    const gWidth = gs?.groove_width ?? 10;
    const gDepth = gs?.groove_depth ?? 6.1;
    const edgeOff = gs?.offset_from_edge ?? 18;
    const grooveFace: 5 | 6 = isRightSidePanel
      ? gs?.face === 'back'
        ? 5
        : 6
      : gs?.face === 'back'
        ? 6
        : gs?.face === 'front'
          ? 5
          : recipe.part_name.includes('頂板')
            ? 6
            : 5;
    const yGroove = Math.max(gWidth / 2 + 2, widthMm - (edgeOff + gWidth / 2));
    ops.push({
      id: nextId(),
      kind: 'slot',
      face: grooveFace,
      x0: 0,
      y0: yGroove,
      x1: lengthMm,
      y1: yGroove,
      width: gWidth,
      depth: gDepth,
      toolName: 'yxxd_1',
    });
  }

  // 3. 板面線性洗燈溝（FACE_GROOVE_LINEAR）
  for (const feat of recipe.features) {
    if (feat.feature_code === 'FACE_GROOVE_LINEAR') {
      const gw = feat.params.groove_width ?? 11;
      const gd = feat.params.groove_depth ?? 11;
      const off = feat.params.offset_from_edge ?? 20;
      const mEnds = feat.params.margin_ends ?? 0;
      const yPos = Math.min(widthMm - gw, Math.max(5, off + gw / 2));
      ops.push({
        id: nextId(),
        kind: 'slot',
        face: feat.target.face === 'back' ? 6 : 5,
        x0: mEnds,
        y0: yPos,
        x1: Math.max(mEnds + 20, lengthMm - mEnds),
        y1: yPos,
        width: gw,
        depth: gd,
        toolName: 'yxxd_1',
      });
    }

    // 4. L 型直角切角（CORNER_NOTCH_RECT）→ 轉為連續直線銑型路徑 (W#89 + W#2201)
    if (feat.feature_code === 'CORNER_NOTCH_RECT' && feat.target.corner) {
      const nw = feat.params.w ?? 200;
      const nh = feat.params.h ?? 40;
      const W = recipe.dimensions.width;
      const L = recipe.dimensions.length;
      const isR = feat.target.corner.includes('right');
      const isT = feat.target.corner.includes('top');
      const pStart = mapLocalPointToCamXY(recipe, isR ? W - nw : nw, isT ? L : 0);
      const pCorner = mapLocalPointToCamXY(recipe, isR ? W - nw : nw, isT ? L - nh : nh);
      const pEnd = mapLocalPointToCamXY(recipe, isR ? W : 0, isT ? L - nh : nh);

      ops.push({
        id: nextId(),
        kind: 'mill_contour',
        face: 5,
        startX: pStart.x,
        startY: pStart.y,
        startZ: -thicknessMm,
        depth: thicknessMm + 1,
        toolName: 'Q12',
        toolOffset: '左',
        segments: [
          { endX: pCorner.x, endY: pCorner.y, endZ: -thicknessMm, angleDeg: 0 },
          { endX: pEnd.x, endY: pEnd.y, endZ: -thicknessMm, angleDeg: 0 },
        ],
      });
    }

    // 5. 板內矩形挖孔（HOLE_RECT）
    if (feat.feature_code === 'HOLE_RECT') {
      const b = resolveRectHoleBounds(recipe, feat);
      const p1 = mapLocalPointToCamXY(recipe, b.marginLeft, b.marginBottom);
      const p2 = mapLocalPointToCamXY(recipe, b.marginLeft + b.w, b.marginBottom);
      const p3 = mapLocalPointToCamXY(recipe, b.marginLeft + b.w, b.marginBottom + b.h);
      const p4 = mapLocalPointToCamXY(recipe, b.marginLeft, b.marginBottom + b.h);

      ops.push({
        id: nextId(),
        kind: 'mill_contour',
        face: 5,
        startX: p1.x,
        startY: p1.y,
        startZ: -(thicknessMm + 1),
        depth: thicknessMm + 1,
        toolName: 'Q12',
        toolOffset: '左',
        segments: [
          { endX: p2.x, endY: p2.y, endZ: -(thicknessMm + 1), angleDeg: 0 },
          { endX: p3.x, endY: p3.y, endZ: -(thicknessMm + 1), angleDeg: 0 },
          { endX: p4.x, endY: p4.y, endZ: -(thicknessMm + 1), angleDeg: 0 },
          { endX: p1.x, endY: p1.y, endZ: -(thicknessMm + 1), angleDeg: 0 },
        ],
      });
    }

    // 6. 板內圓形挖孔（HOLE_CIRCLE）— 對齊 B261117024 ID=02257023（若切口封A則半徑 +1mm 預留封邊扣尺）
    if (feat.feature_code === 'HOLE_CIRCLE') {
      const cxLocal = feat.params.cx ?? recipe.dimensions.width / 2;
      const cyLocal = feat.params.cy ?? recipe.dimensions.length / 2;
      const dia = feat.params.diameter ?? 300;
      const bandAllowance =
        feat.cut_banding && feat.cut_banding !== 'none'
          ? getEdgeBandRule(feat.cut_banding)?.thicknessMm ?? (feat.cut_banding === 'A' ? 1 : 0.5)
          : 0;
      const r = dia / 2 + bandAllowance;
      const center = mapLocalPointToCamXY(recipe, cxLocal, cyLocal);
      const zCut = -(thicknessMm + 1);

      ops.push({
        id: nextId(),
        kind: 'mill_contour',
        face: 5,
        startX: center.x,
        startY: center.y,
        startZ: zCut,
        depth: thicknessMm + 1,
        toolName: 'Q12',
        toolOffset: '右',
        segments: [
          { endX: center.x + r, endY: center.y, endZ: zCut, angleDeg: 0 },
          { endX: center.x - r, endY: center.y, endZ: zCut, angleDeg: 180 },
          { endX: center.x + r, endY: center.y, endZ: zCut, angleDeg: 180 },
          { endX: center.x, endY: center.y - r, endZ: zCut, angleDeg: 90 },
        ],
      });
    }
  }

  const hasFace5Primary = ops.some((o) => o.face === 5);
  const hasFace6Primary = ops.some((o) => o.face === 6);
  const hasSideOps = ops.some((o) => o.face <= 4);
  const hasFace5Ops = hasFace5Primary || (!hasFace6Primary && hasSideOps);
  const hasFace6Ops = hasFace6Primary;

  return {
    id: inst.numericId,
    barcode: inst.barcode,
    name: `${recipe.part_name}${recipe.is_bevel_handle ? '◣' : ''}`,
    materialFullCode: inst.materialFullCode,
    materialDisplayName: inst.materialDisplayName,
    lengthMm,
    widthMm,
    thicknessMm,
    cutLengthMm: inst.cutDimensions.grain_length,
    cutWidthMm: inst.cutDimensions.cross_width,
    grainFlag: recipe.grain === 'none' ? 'N' : 'L',
    edgeMaterials: {
      top: getEdgeBandMaterialCode(recipe, 'top'),
      bottom: getEdgeBandMaterialCode(recipe, 'bottom'),
      left: getEdgeBandMaterialCode(recipe, 'left'),
      right: getEdgeBandMaterialCode(recipe, 'right'),
    },
    face5Id: hasFace5Ops ? `${inst.barcode}5` : '',
    face6Id: hasFace6Ops ? `${inst.barcode}6` : '',
    ops,
    instance: inst,
  };
}
