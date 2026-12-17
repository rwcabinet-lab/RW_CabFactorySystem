import { MATERIAL_PALETTE } from './catalog';
import { buildCabinetPanels } from './cabinetBuilder';
import { getAccessoryRule } from './factoryConfig';
import { calculateCabinetAccessoriesBom } from './hardware';
import {
  computeLaminatedChildSpecs,
  evaluateOversizeCutRule,
  getFormGrainDimensions,
  isPanelShaped,
  resolveEffectivePanelRemark,
} from './oversizeRules';
import type {
  AccessoryBomLine,
  CutDimensionsSpec,
  EdgeBandCode,
  EdgeSide,
  OrderUnit,
  OutsourcedBomLine,
  PanelRecipe,
  WorkOrder,
} from './types';

export interface EdgeBorderVisual {
  top: EdgeBandCode;
  bottom: EdgeBandCode;
  left: EdgeBandCode;
  right: EdgeBandCode;
}

export interface SplitPanelRow {
  rowKey: string;
  unitId: string;
  unitIndex: string;
  unitTitle: string;
  /** 櫃內項次 (1..N) */
  cabinetItemNo: number;
  /** 分流工單項次（如 04-1, 17-2） */
  sheetItemCode?: string;
  partId: string;
  partName: string;
  isBevelHandle: boolean;
  edgeBorders: EdgeBorderVisual;
  grainMark: string;
  /** 第一欄：順紋方向完成尺寸 (mm) */
  grainLen: number;
  /** 第二欄：逆紋方向完成尺寸 (mm) */
  crossWid: number;
  thickness: number;
  qty: number;
  materialCode: string;
  hingeFlag: '是' | '';
  drillFlag: '是' | '否';
  grooveCode: string;
  patternMatchFlag: '是' | '';
  shapingFlag: '是' | '';
  remark: string;
  drawingRef?: string;
  cutDimensions: CutDimensionsSpec;
  sourceRecipe: PanelRecipe;
}

export interface LaminationSheetEntry {
  sheetItemCode: string;
  parentRow: SplitPanelRow;
  childRow: {
    partName: string;
    grainLen: number;
    crossWid: number;
    cutGrainLen: number;
    cutCrossWid: number;
    thickness: number;
    qty: number;
    materialCode: string;
    remark: string;
  };
  /** 若母件為 25mm 貼合板，自動帶出 1 片 8mm LR000 廢料芯板送貼合電子鋸（30/40mm 由現場餘料填充則為 undefined） */
  scrapCoreRow?: {
    partName: string;
    grainLen: number;
    crossWid: number;
    cutGrainLen: number;
    cutCrossWid: number;
    thickness: number;
    qty: number;
    materialCode: string;
    remark: string;
  };
}

export interface CabinetDetailGroup {
  unit: OrderUnit;
  fullTitle: string;
  sizeSummaryText: string;
  rows: SplitPanelRow[];
}

export interface ShopDrawingEntry {
  drawingRef: string;
  unitIndex: string;
  unitTitle: string;
  recipe: PanelRecipe;
}

export interface SplitWorkOrderResult {
  order: WorkOrder;
  totalUnitsCount: number;
  totalCai: number;
  totalWeightKg: number;
  cabinetGroups: CabinetDetailGroup[];
  engineeringDoorRows: SplitPanelRow[];
  shapedDoorRows: SplitPanelRow[];
  countertopRows: SplitPanelRow[];
  laminationEntries: LaminationSheetEntry[];
  accessoriesRows: AccessoryBomLine[];
  outsourcedRows: OutsourcedBomLine[];
  shopDrawings: ShopDrawingEntry[];
}

function resolveBandCode(code: EdgeBandCode | undefined, num: number): EdgeBandCode {
  if (code) return code;
  if (num >= 2) return 'A';
  if (num > 0) return 'P';
  return 'none';
}

export function getEdgeBorderVisual(recipe: PanelRecipe): EdgeBorderVisual {
  const eb = recipe.edge_banding;
  return {
    top: resolveBandCode(eb.codes?.top, eb.top),
    bottom: resolveBandCode(eb.codes?.bottom, eb.bottom),
    left: resolveBandCode(eb.codes?.left, eb.left),
    right: resolveBandCode(eb.codes?.right, eb.right),
  };
}

/**
 * 取得單一櫃體/容器展開後的原始 PanelRecipe 陣列
 */
export function getUnitRawPanels(unit: OrderUnit): PanelRecipe[] {
  if (unit.directPanels && unit.directPanels.length > 0) {
    return unit.directPanels.map((p) => {
      const ov = unit.panelOverrides?.[p.part_id];
      return ov ? { ...ov, quantity: ov.quantity ?? p.quantity } : p;
    });
  }
  if (unit.kind === 'parametric_cabinet' && unit.cabinetConfig) {
    const ovMap = unit.panelOverrides
      ? new Map<string, PanelRecipe>(Object.entries(unit.panelOverrides))
      : undefined;
    return buildCabinetPanels(unit.cabinetConfig, ovMap).map((n) => n.recipe);
  }
  return [];
}

function needsShopDrawingAuto(recipe: PanelRecipe): boolean {
  if (recipe.drawing_ref) return true;
  if (recipe.base_shape === 'curved_wall' || recipe.base_shape === 'circle' || recipe.base_shape === 'arch') {
    return true;
  }
  // 非單純斜把手的一般異形特徵（L切角、切凹槽、順R變徑、導R、板內方孔/圓孔、全斜角）自動產出平面施工圖
  return recipe.features.some((f) =>
    [
      'CORNER_NOTCH_RECT',
      'EDGE_NOTCH_RECT',
      'EDGE_NOTCH_ARC',
      'EDGE_STEP_TANGENT_R',
      'CORNER_RADIUS',
      'CORNER_CHAMFER',
      'HOLE_RECT',
      'HOLE_CIRCLE',
      'EDGE_CHAMFER_FULL',
    ].includes(f.feature_code),
  );
}

/**
 * 執行整張工作單的拆單彙總、同規格歸併、7 大工單分流、附圖自動編號與材數/重量計算
 */
export function splitWorkOrder(order: WorkOrder): SplitWorkOrderResult {
  const cabinetGroups: CabinetDetailGroup[] = [];
  const shopDrawings: ShopDrawingEntry[] = [];
  const usedDrawingRefs = new Set<string>();

  // Pass 1: 先收集已指定明確 drawing_ref（如 '如圖1' ~ '如圖6'）的編號，避免自動編號衝突
  for (const unit of order.units) {
    for (const p of getUnitRawPanels(unit)) {
      if (p.drawing_ref) usedDrawingRefs.add(p.drawing_ref);
    }
    for (const out of unit.outsourcedItems ?? []) {
      if (out.drawingRef) usedDrawingRefs.add(out.drawingRef);
    }
  }

  let nextAutoFigNum = 1;
  const allocNextDrawingRef = (): string => {
    while (usedDrawingRefs.has(`如圖${nextAutoFigNum}`)) {
      nextAutoFigNum += 1;
    }
    const ref = `如圖${nextAutoFigNum}`;
    usedDrawingRefs.add(ref);
    nextAutoFigNum += 1;
    return ref;
  };

  let rawAreaSumMm2 = 0;

  // Pass 2: 逐櫃建立明細並自動歸併同規格板件數量
  for (const unit of order.units) {
    const unitMul = Math.max(1, unit.unitQty || 1);
    const rawPanels = getUnitRawPanels(unit);

    // 過濾掉未投產的幽靈參照件 (is_produce === false) 與外購彎曲壁板
    const activePanels = rawPanels.filter((p) => p.is_produce !== false);
    const inHousePanels = activePanels.filter((p) => p.part_role !== 'outsourced');
    const outsourcedPanels = activePanels.filter((p) => p.part_role === 'outsourced');

    for (const op of outsourcedPanels) {
      const ref = op.drawing_ref ?? (needsShopDrawingAuto(op) ? allocNextDrawingRef() : undefined);
      if (ref && !shopDrawings.some((d) => d.drawingRef === ref)) {
        shopDrawings.push({
          drawingRef: ref,
          unitIndex: unit.unitIndex,
          unitTitle: unit.title,
          recipe: { ...op, drawing_ref: ref },
        });
      }
    }

    const mergedMap = new Map<string, SplitPanelRow>();

    for (const p of inHousePanels) {
      const { grainLen, crossWid } = getFormGrainDimensions(p);
      const borders = getEdgeBorderVisual(p);
      const hasHinge =
        p.has_hinge !== undefined
          ? p.has_hinge
          : (p.hardware_groups ?? []).some((g) => g.kind === 'hinge_cup');
      const hasDrilling =
        p.has_drilling !== undefined
          ? p.has_drilling
          : (p.hardware_groups ?? []).some((g) => g.kind !== 'hinge_cup');
      const shaped = isPanelShaped(p);
      const isBevel =
        p.is_bevel_handle !== undefined
          ? p.is_bevel_handle
          : p.part_role === 'door' &&
            p.features.some((f) => f.feature_code === 'EDGE_BEVEL_45');

      const rawRemarkText =
        p.remarks?.manual_override_remark ?? p.remarks?.auto_remark ?? '';
      const inlineRefMatch = rawRemarkText.match(/如圖\d+/);
      let assignedRef = p.drawing_ref ?? (inlineRefMatch ? inlineRefMatch[0] : undefined);
      if (!assignedRef && needsShopDrawingAuto(p)) {
        assignedRef = allocNextDrawingRef();
      }
      if (assignedRef && !shopDrawings.some((d) => d.drawingRef === assignedRef)) {
        shopDrawings.push({
          drawingRef: assignedRef,
          unitIndex: unit.unitIndex,
          unitTitle: unit.title,
          recipe: { ...p, drawing_ref: assignedRef },
        });
      }

      const cutDimensions = p.cut_dimensions ?? evaluateOversizeCutRule(p);
      const remark = resolveEffectivePanelRemark(p, assignedRef);
      const qty = (p.quantity ?? 1) * unitMul;

      const sig = [
        p.part_name,
        grainLen,
        crossWid,
        p.dimensions.thickness,
        p.material_code,
        borders.top,
        borders.bottom,
        borders.left,
        borders.right,
        isBevel ? 'B1' : 'B0',
        hasHinge ? 'H1' : 'H0',
        hasDrilling ? 'D1' : 'D0',
        p.groove_code ?? '',
        shaped ? 'S1' : 'S0',
        remark,
      ].join('|');

      const existing = mergedMap.get(sig);
      if (existing) {
        existing.qty += qty;
      } else {
        mergedMap.set(sig, {
          rowKey: `${unit.id}-${p.part_id}`,
          unitId: unit.id,
          unitIndex: unit.unitIndex,
          unitTitle: unit.title,
          cabinetItemNo: 0,
          partId: p.part_id,
          partName: p.part_name,
          isBevelHandle: isBevel,
          edgeBorders: borders,
          grainMark: '',
          grainLen,
          crossWid,
          thickness: p.dimensions.thickness,
          qty,
          materialCode: p.material_code,
          hingeFlag: hasHinge ? '是' : '',
          drillFlag: hasDrilling ? '是' : '否',
          grooveCode: p.groove_code ?? '',
          patternMatchFlag: p.pattern_match?.enabled ? '是' : '',
          shapingFlag: shaped ? '是' : '',
          remark,
          drawingRef: assignedRef,
          cutDimensions,
          sourceRecipe: p,
        });
      }

      rawAreaSumMm2 += grainLen * crossWid * qty;
    }

    const rows = Array.from(mergedMap.values()).map((r, idx) => ({
      ...r,
      cabinetItemNo: idx + 1,
    }));

    if (rows.length > 0) {
      cabinetGroups.push({
        unit,
        fullTitle: `${unit.unitIndex}_${unit.title}`,
        sizeSummaryText: `W${unit.widthMm} x D${unit.depthMm} x H${unit.heightMm} = ${unit.unitQty}`,
        rows,
      });
    }
  }

  // 依圖號排序施工圖 (如圖1, 如圖2, ...)
  shopDrawings.sort((a, b) => {
    const na = parseInt(a.drawingRef.replace(/\D+/g, ''), 10) || 999;
    const nb = parseInt(b.drawingRef.replace(/\D+/g, ''), 10) || 999;
    return na - nb;
  });

  // 總台數、總材數 (Σ L*W*Qty / 90000) 與 總重量 (材 × 1.2 KG)
  const totalUnitsCount = order.units.reduce((s, u) => s + Math.max(1, u.unitQty || 1), 0);
  const totalCai = Math.round((rawAreaSumMm2 / 90000) * 100) / 100;
  const totalWeightKg = Math.round(totalCai * 1.2 * 1000) / 1000;

  // Pass 3: 工單分流（工程門板單 / 造型門板單 / 檯面單 / 貼合單）
  const engineeringDoorRows: SplitPanelRow[] = [];
  const shapedDoorRows: SplitPanelRow[] = [];
  const countertopRows: SplitPanelRow[] = [];
  const laminationEntries: LaminationSheetEntry[] = [];

  for (const grp of cabinetGroups) {
    for (const row of grp.rows) {
      const role = row.sourceRecipe.part_role;

      // 1 & 2. 門板分流：無造型 → 《工程門板單》；有造型(含造型把手) → 《造型門板單》
      if (role === 'door' && !row.sourceRecipe.exclude_from_door_sheet) {
        if (row.shapingFlag === '是') {
          shapedDoorRows.push({
            ...row,
            sheetItemCode: `${row.unitIndex}-${shapedDoorRows.length + 1}`,
          });
        } else {
          engineeringDoorRows.push({
            ...row,
            sheetItemCode: `${row.unitIndex}-${engineeringDoorRows.length + 1}`,
          });
        }
      }

      // 3. 檯面單：板料類別為檯面一律進入《檯面單》
      if (role === 'countertop') {
        countertopRows.push({
          ...row,
          sheetItemCode: `${row.unitIndex}-${countertopRows.length + 1}`,
        });
      }

      // 4. 貼合單：板厚 >= 25mm 無論類別一律另外列於《貼合單》，上下各 1 片 8mm 主色子件，25mm 同步帶出 LR000 廢料芯板
      if (row.thickness >= 25 || row.sourceRecipe.lamination?.is_laminated) {
        const childSpec = computeLaminatedChildSpecs(row.sourceRecipe);
        const sheetItemCode = `${row.unitIndex}-${laminationEntries.length + 1}`;
        laminationEntries.push({
          sheetItemCode,
          parentRow: { ...row, sheetItemCode },
          childRow: {
            partName: childSpec.childName,
            grainLen: childSpec.formGrainLen,
            crossWid: childSpec.formCrossWid,
            cutGrainLen: childSpec.cutGrainLen,
            cutCrossWid: childSpec.cutCrossWid,
            thickness: childSpec.thickness,
            qty: row.qty * childSpec.qtyPerParent,
            materialCode: row.materialCode,
            remark: childSpec.remark,
          },
          scrapCoreRow: childSpec.needsScrapCore
            ? {
                partName: childSpec.childName,
                grainLen: childSpec.formGrainLen,
                crossWid: childSpec.formCrossWid,
                cutGrainLen: childSpec.cutGrainLen,
                cutCrossWid: childSpec.cutCrossWid,
                thickness: childSpec.thickness,
                qty: row.qty * childSpec.scrapCoreQtyPerParent,
                materialCode: childSpec.scrapCoreMaterial,
                remark: '套板▆剖再封',
              }
            : undefined,
        });
      }
    }
  }

  // Pass 4: 彙總《零配件》與《外購品》
  const accessoriesRows = order.accessoriesOverride
    ? order.accessoriesOverride
    : aggregateOrderAccessories(order, cabinetGroups);

  const outsourcedRows = aggregateOrderOutsourced(order, shopDrawings);

  return {
    order,
    totalUnitsCount,
    totalCai,
    totalWeightKg,
    cabinetGroups,
    engineeringDoorRows,
    shapedDoorRows,
    countertopRows,
    laminationEntries,
    accessoriesRows,
    outsourcedRows,
    shopDrawings,
  };
}

function aggregateOrderAccessories(
  order: WorkOrder,
  cabinetGroups: CabinetDetailGroup[],
): AccessoryBomLine[] {
  const accMap = new Map<
    string,
    { code: string; name: string; baseQty: number; hasSpare: boolean; remark?: string }
  >();

  const mergeLine = (
    code: string,
    name: string,
    qtyToAdd: number,
    hasSpare: boolean,
    remark?: string,
  ) => {
    if (qtyToAdd <= 0) return;
    const prev = accMap.get(code);
    if (prev) {
      prev.baseQty += qtyToAdd;
      if (remark && !prev.remark) prev.remark = remark;
    } else {
      accMap.set(code, { code, name, baseQty: qtyToAdd, hasSpare, remark });
    }
  };

  let structuralUnitCount = 0;
  const usedMaterials = new Set<string>();
  const kdByMaterial = new Map<string, number>();

  for (const unit of order.units) {
    const mul = Math.max(1, unit.unitQty || 1);
    if (unit.kind === 'parametric_cabinet') {
      structuralUnitCount += mul;
      if (unit.cabinetConfig) {
        const nodes = buildCabinetPanels(
          unit.cabinetConfig,
          unit.panelOverrides ? new Map(Object.entries(unit.panelOverrides)) : undefined,
        ).filter((n) => n.recipe.is_produce !== false);
        const unitBom = calculateCabinetAccessoriesBom(nodes, unit.cabinetConfig);
        for (const b of unitBom) {
          // 補土筆與 KD 孔蓋留待全單花色合併後統一進位
          if (b.code.startsWith('H42RW_81000010_') || b.code.startsWith('H42RW_KD') && b.code !== 'H42RW_KD001S') {
            continue;
          }
          if (b.code === 'H42RW_order001') continue;
          const isSpareItem = ['H42RW_DJ001S', 'H42RW_FH002S', 'H42RW_KD001S', 'H42RW_SC001W'].includes(
            b.code,
          );
          mergeLine(b.code, b.name, b.baseQty * mul, isSpareItem, b.remark);
        }
      }
    }

    for (const extra of unit.extraAccessories ?? []) {
      const isSpareItem = extra.displayFormula.includes('+');
      mergeLine(extra.code, extra.name, extra.baseQty, isSpareItem, extra.remark);
    }
  }

  // 若為 directPanels 構成的櫃體，依板件名稱與標記推算基礎結合五金與滑軌/梅花釘
  for (const grp of cabinetGroups) {
    const u = grp.unit;
    for (const row of grp.rows) {
      usedMaterials.add(row.materialCode);
      if (u.kind !== 'parametric_cabinet' || (u.directPanels && u.directPanels.length > 0)) {
        if (row.partName.includes('活隔')) {
          mergeLine('H42RW_DJ001S', '隔板粒', row.qty * 4, true);
        }
        if (row.partName.includes('抽牆左')) {
          const slideCm = row.grainLen <= 270 ? 25 : Math.min(50, Math.max(25, Math.floor(row.grainLen / 50) * 5));
          mergeLine(
            `H08RW_H90${slideCm}`,
            slideCm === 25 ? '25CM湖林緩衝三節式滑軌' : `${slideCm}CM川湖三節式緩衝滑軌`,
            row.qty,
            false,
          );
          mergeLine('H42RW_7014016', '平頭螺絲4x16', row.qty * 4, false);
        }
        if (row.hingeFlag === '是') {
          const matches = row.remark.match(/[↓↑]\d+/g);
          const hCnt = matches ? matches.length : 2;
          mergeLine('H02RW_B903608', 'BLUM_6分_有束_內建緩衝鉸鍊', hCnt * row.qty, false);
        }
        if (row.remark.includes('隱藏式層板螺絲')) {
          const m = row.remark.match(/隱藏式層板螺絲(\d+)支/);
          mergeLine('H42RW_702105', '隱藏式層板-螺絲', (m ? Number(m[1]) : 2) * row.qty, false);
        }
        if (
          row.drillFlag === '是' &&
          ['頂板', '底板', '固隔', '橫板', '前橫板'].some((k) => row.partName.includes(k))
        ) {
          const pair = row.crossWid < 180 ? 2 : 4;
          mergeLine('H42RW_KD001S', 'KD', pair * row.qty, true);
          mergeLine('H42RW_SC001W', '木榫', pair * row.qty, true);
          kdByMaterial.set(
            row.materialCode,
            (kdByMaterial.get(row.materialCode) ?? 0) + pair * row.qty,
          );
        }
      }
    }
    if ((u.directPanels && u.directPanels.length > 0) && u.title.includes('吊櫃')) {
      mergeLine('H42RW_2803', '六角螺絲', 2 * u.unitQty, false, '梅花釘');
      mergeLine('H42RW_2808_G', '六角螺絲_灰', 2 * u.unitQty, false, '梅花釘飾蓋');
    }
  }

  // 估算結櫃螺絲（若超過 1 台實體櫃）
  const totalCabinetUnits = cabinetGroups.filter((g) =>
    ['基本櫃', '高櫃', '吊櫃'].some((k) => g.unit.title.includes(k)),
  ).length;
  if (totalCabinetUnits >= 2 && !accMap.has('H42RW_7014332')) {
    mergeLine('H42RW_7014332', '平頭螺絲4.3x32', totalCabinetUnits * 4, false, '結櫃螺絲');
  }

  // 全單花色耗材：補土筆 + KD 孔蓋（>=20 顆自動轉 30片袋裝 KDB）
  for (const mat of usedMaterials) {
    const spec = MATERIAL_PALETTE[mat];
    const suffix = spec?.textureCode ? `${mat}_${spec.textureCode}` : mat;
    const penCode = `H42RW_81000010_${suffix}`;
    if (!accMap.has(penCode)) {
      mergeLine(penCode, `補土筆_${mat}`, 1, false);
    }
    const matKd = kdByMaterial.get(mat) ?? (structuralUnitCount > 0 ? 10 : 0);
    if (matKd >= 20) {
      mergeLine(
        `H42RW_KDB_${suffix}`,
        `KD孔蓋_無背膠_${mat}_(30片包裝)`,
        Math.ceil(matKd / 30),
        false,
      );
    } else if (matKd > 0) {
      mergeLine(
        `H42RW_KDA_${suffix}`,
        `KD孔蓋_無背膠_${mat}`,
        Math.ceil(matKd / 10) * 10,
        false,
      );
    }
  }

  return Array.from(accMap.values()).map((item) => {
    const rule = getAccessoryRule(item.code);
    const rate = rule ? rule.spareRate : item.hasSpare ? 0.1 : 0;
    const spareQty = rate > 0 ? Math.floor(item.baseQty * rate) : 0;
    const totalQty = item.baseQty + spareQty;
    return {
      code: item.code,
      name: item.name,
      baseQty: item.baseQty,
      spareQty,
      totalQty,
      displayFormula: rate > 0 ? `${item.baseQty}+${spareQty}=${totalQty}` : `${totalQty}`,
      remark: item.remark ?? rule?.remark,
    };
  });
}

function aggregateOrderOutsourced(
  order: WorkOrder,
  shopDrawings: ShopDrawingEntry[],
): OutsourcedBomLine[] {
  const list: OutsourcedBomLine[] = [];

  for (const unit of order.units) {
    for (const item of unit.outsourcedItems ?? []) {
      if (!list.some((x) => x.code === item.code && x.name === item.name)) {
        list.push(item);
      }
    }
    for (const p of getUnitRawPanels(unit)) {
      if (p.part_role === 'outsourced' && p.curved_wall_spec) {
        const sp = p.curved_wall_spec;
        const drawEntry = shopDrawings.find((d) => d.recipe.part_id === p.part_id);
        const ref = p.drawing_ref ?? drawEntry?.drawingRef;
        const specStr = `圓弧壁板/${p.material_code}${MATERIAL_PALETTE[p.material_code]?.textureCode ?? ''}/R${sp.outer_radius}/W${sp.wing_a}*D${sp.wing_b}*H${p.dimensions.length}${ref ? `/${ref}` : ''}.(單位:片)`;
        if (!list.some((x) => x.code === 'H42RW_order001' && x.name === specStr)) {
          list.push({
            code: 'H42RW_order001',
            name: specStr,
            qty: (p.quantity ?? 1) * Math.max(1, unit.unitQty || 1),
            vendor: '新弘',
            remark: '新弘. 外購訂購品',
            drawingRef: ref,
          });
        }
      }
    }
  }

  return list;
}

/**
 * 匯出包含「完成尺寸」與「加大後開料裁切尺寸（含8mm貼合套板+20mm）」之 UTF-8 BOM CSV，可直接由 Excel 開啟
 */
export function exportOrderCutListCsv(result: SplitWorkOrderResult): string {
  const headers = [
    '工作單號',
    '櫃號',
    '櫃體名稱',
    '項次',
    '類別',
    '板料名稱',
    '材質花色',
    '順紋完成長(mm)',
    '逆紋完成寬(mm)',
    '成品厚(mm)',
    '數量',
    '順紋開料長(mm)',
    '逆紋開料寬(mm)',
    '開料厚(mm)',
    '觸發加大(剖再封)',
    '加大原因',
    '上封邊',
    '下封邊',
    '左封邊',
    '右封邊',
    '鉸鍊',
    '鑽孔',
    '洗溝',
    '對花',
    '造型',
    '備註',
  ];

  const escapeCsv = (val: string | number | undefined): string => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines: string[] = [headers.join(',')];
  const orderId = result.order.header.orderId;

  for (const grp of result.cabinetGroups) {
    for (const r of grp.rows) {
      const isLam = r.thickness >= 25 || Boolean(r.sourceRecipe.lamination?.is_laminated);
      lines.push(
        [
          orderId,
          r.unitIndex,
          r.unitTitle,
          r.cabinetItemNo,
          isLam ? '貼合母件' : '一般板件',
          `${r.partName}${r.isBevelHandle ? '◣' : ''}`,
          r.materialCode,
          r.grainLen,
          r.crossWid,
          r.thickness,
          r.qty,
          isLam ? '-' : r.cutDimensions.grain_length,
          isLam ? '-' : r.cutDimensions.cross_width,
          isLam ? '-' : r.thickness,
          r.cutDimensions.is_oversized ? 'Y' : 'N',
          r.cutDimensions.oversize_reason ?? '',
          r.edgeBorders.top,
          r.edgeBorders.bottom,
          r.edgeBorders.left,
          r.edgeBorders.right,
          r.hingeFlag,
          r.drillFlag,
          r.grooveCode,
          r.patternMatchFlag,
          r.shapingFlag,
          r.remark,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }
  }

  // 附加貼合單展開之 8mm 套板實際開料列（高寬+20mm）
  for (const lam of result.laminationEntries) {
    const p = lam.parentRow;
    const c = lam.childRow;
    lines.push(
      [
        orderId,
        p.unitIndex,
        p.unitTitle,
        lam.sheetItemCode,
        '貼合8mm子件(套板)',
        c.partName,
        c.materialCode,
        c.grainLen,
        c.crossWid,
        c.thickness,
        c.qty,
        c.cutGrainLen,
        c.cutCrossWid,
        c.thickness,
        'Y',
        '貼合套板高寬+20',
        'none',
        'none',
        'none',
        'none',
        '',
        '否',
        '',
        p.patternMatchFlag,
        '',
        c.remark,
      ]
        .map(escapeCsv)
        .join(','),
    );
    if (lam.scrapCoreRow) {
      const sc = lam.scrapCoreRow;
      lines.push(
        [
          orderId,
          p.unitIndex,
          p.unitTitle,
          lam.sheetItemCode,
          '貼合8mm廢料芯(LR000)',
          sc.partName,
          sc.materialCode,
          sc.grainLen,
          sc.crossWid,
          sc.thickness,
          sc.qty,
          sc.cutGrainLen,
          sc.cutCrossWid,
          sc.thickness,
          'Y',
          '25mm貼合芯板+20',
          'none',
          'none',
          'none',
          'none',
          '',
          '否',
          '',
          '',
          '',
          sc.remark,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportWorkOrderJson(order: WorkOrder): string {
  return JSON.stringify(order, null, 2);
}

export function makeBandSpec(
  top: EdgeBandCode,
  bottom: EdgeBandCode,
  left: EdgeBandCode,
  right: EdgeBandCode,
  postMilling = false,
): PanelRecipe['edge_banding'] {
  const toNum = (c: EdgeBandCode) => (c === 'A' ? 2 : c === 'P' ? 1 : 0);
  return {
    top: toNum(top),
    bottom: toNum(bottom),
    left: toNum(left),
    right: toNum(right),
    codes: { top, bottom, left, right },
    post_milling_banding: postMilling,
  };
}

export function setBandOnSide(
  eb: PanelRecipe['edge_banding'],
  side: EdgeSide,
  code: EdgeBandCode,
): PanelRecipe['edge_banding'] {
  const cur = {
    top: eb.codes?.top ?? (eb.top >= 2 ? 'A' : eb.top > 0 ? 'P' : 'none'),
    bottom: eb.codes?.bottom ?? (eb.bottom >= 2 ? 'A' : eb.bottom > 0 ? 'P' : 'none'),
    left: eb.codes?.left ?? (eb.left >= 2 ? 'A' : eb.left > 0 ? 'P' : 'none'),
    right: eb.codes?.right ?? (eb.right >= 2 ? 'A' : eb.right > 0 ? 'P' : 'none'),
  };
  cur[side] = code;
  return makeBandSpec(cur.top, cur.bottom, cur.left, cur.right, eb.post_milling_banding);
}
