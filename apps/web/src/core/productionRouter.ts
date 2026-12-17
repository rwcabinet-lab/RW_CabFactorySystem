import { MATERIAL_PALETTE } from './catalog';
import { getFactoryConfig, getMaterialConfig } from './factoryConfig';
import {
  computeLaminatedChildSpecs,
  evaluateOversizeCutRule,
  getFormGrainDimensions,
  isPanelShaped,
  resolveEffectivePanelRemark,
} from './oversizeRules';
import { getUnitRawPanels, makeBandSpec } from './orderSplitter';
import type {
  CutDimensionsSpec,
  OrderUnit,
  PanelRecipe,
  ProductionLineCode,
  WorkOrder,
} from './types';

export interface RoutedPanelInstance {
  barcode: string;
  numericId: string;
  unit: OrderUnit;
  unitSeqInOrder: number;
  panelNo: string;
  recipe: PanelRecipe;
  productionLine: ProductionLineCode;
  lineDisplayName: string;
  materialFullCode: string;
  materialDisplayName: string;
  grainLen: number;
  crossWid: number;
  thickness: number;
  cutDimensions: CutDimensionsSpec;
  remark: string;
  isLaminationChild?: boolean;
  isScrapCore?: boolean;
}

export interface PickingSummaryLine {
  productionLine: ProductionLineCode;
  materialFullCode: string;
  materialDisplayName: string;
  thickness: number;
  panelCount: number;
  totalAreaM2: number;
  estimatedSheets: number;
  utilizationPct: number;
}

export interface RoutedProductionBatch {
  batchNo: string;
  order: WorkOrder;
  instances: RoutedPanelInstance[];
  byLine: Record<ProductionLineCode, RoutedPanelInstance[]>;
  pickingSummary: PickingSummaryLine[];
  materialSubBatches: Array<{
    subBatchIndex: string;
    materialFullCode: string;
    thickness: number;
    instances: RoutedPanelInstance[];
  }>;
}

export const PRODUCTION_LINE_LABELS: Record<ProductionLineCode, string> = {
  W8_E4Nesting01: 'Nesting生產線',
  'W8_E4電子鋸01': '電子鋸生產線',
  'E3電子鋸02': '門板電子鋸',
  '手工電子鋸02': '手工電子鋸02',
  '貼合電子鋸03': '貼合電子鋸03',
};

export function formatFullMaterialCode(matCode: string, thickness: number): {
  code: string;
  displayName: string;
} {
  if (matCode === 'LR000') {
    return {
      code: 'RW_LR000_8mm_P',
      displayName: 'RW_LR000_8mm_廢料板_板芯',
    };
  }
  const spec = MATERIAL_PALETTE[matCode];
  const label = spec ? spec.name.split(' ')[1] ?? matCode : matCode;
  const code = `RW_${matCode}_${thickness}mm`;
  return {
    code,
    displayName: `${code}_${label}`,
  };
}

/**
 * 依據《B261117024》實單產線路由規則判定板件歸屬機台：
 * 1. 貼合板件（>=25mm 母件及其展開之 8mm 套板 / LR000 芯板）→ 貼合電子鋸03
 * 2. 12mm 格柵條或極窄手工特殊條料 → 手工電子鋸02
 * 3. 8mm 一般背板與薄封板（無立面銑鑽加工）→ E3電子鋸02
 * 4. 含立鑽/銑型/異形輪廓/背槽（groove_code='8'）之 18/19mm 板 → W8_E4Nesting01
 * 5. 其餘純矩形直切（含僅兩端 ABD 結合孔之橫板/抽牆/封板）→ W8_E4電子鋸01
 */
export function classifyProductionLine(
  recipe: PanelRecipe,
  opts?: { isLaminationChild?: boolean },
): ProductionLineCode {
  if (
    opts?.isLaminationChild ||
    recipe.dimensions.thickness >= 25 ||
    recipe.lamination?.is_laminated
  ) {
    return '貼合電子鋸03';
  }
  if (recipe.dimensions.thickness === 12 || recipe.part_name.includes('格柵條')) {
    return '手工電子鋸02';
  }

  const shaped = isPanelShaped(recipe);
  const hasFaceDrills = (recipe.hardware_groups ?? []).some(
    (g) =>
      g.kind === 'hinge_cup' ||
      g.kind === 'shelf_pin_row' ||
      g.kind === 'shelf_pin_zone' ||
      g.kind === 'custom_hole' ||
      g.kind.endsWith('_side'),
  );
  const hasGroove = Boolean(recipe.groove_code);

  if (recipe.dimensions.thickness === 8 && !shaped && !hasFaceDrills && !hasGroove) {
    return 'E3電子鋸02';
  }

  if (shaped || hasFaceDrills || hasGroove) {
    return 'W8_E4Nesting01';
  }

  return 'W8_E4電子鋸01';
}

/**
 * 依據單號決定性計算 4 位訂單條碼前綴（0100..9999），確保不同工單的 8 位板件條碼互不碰撞
 */
export function computeOrderBarcodePrefix(orderId: string): number {
  let h = 2166136261;
  for (let i = 0; i < orderId.length; i++) {
    h ^= orderId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 100 + ((h >>> 0) % 9900);
}

/**
 * 自動產生標籤批次號（格式：B + YYMMDD + 3位訂單識別碼，例如 B251015013）
 */
export function generateLabelBatchNo(order: WorkOrder): string {
  const digits = order.header.orderId.replace(/\D/g, '');
  let yymmdd = '';
  if (digits.length >= 8 && (digits.startsWith('20') || digits.startsWith('19'))) {
    yymmdd = digits.slice(2, 8);
  } else {
    const dueDigits = (order.header.dueDate || '').replace(/\D/g, '');
    if (dueDigits.length >= 8) {
      yymmdd = dueDigits.slice(2, 8);
    } else {
      const now = new Date();
      yymmdd =
        String(now.getFullYear()).slice(2, 4) +
        String(now.getMonth() + 1).padStart(2, '0') +
        String(now.getDate()).padStart(2, '0');
    }
  }
  const suffix = digits.length >= 3
    ? digits.slice(-3)
    : String(computeOrderBarcodePrefix(order.header.orderId) % 1000).padStart(3, '0');
  return `B${yymmdd}${suffix}`;
}

/**
 * 將 WorkOrder 展開為生產批次（含條碼配發、25mm/≥30mm 貼合展開、5 大產線路由與《領料單 標準》統計）
 */
export function routeWorkOrderToProductionBatch(
  order: WorkOrder,
  opts?: { batchNo?: string; startBarcodeSeq?: number },
): RoutedProductionBatch {
  const batchNo = opts?.batchNo ?? generateLabelBatchNo(order);
  let seqNum =
    opts?.startBarcodeSeq ?? computeOrderBarcodePrefix(order.header.orderId) * 10000 + 1;

  const allocBarcode = () => {
    const numStr = String(seqNum).padStart(8, '0');
    seqNum += 1;
    return { numericId: numStr, barcode: `N${numStr}` };
  };

  const instances: RoutedPanelInstance[] = [];
  const byLine: Record<ProductionLineCode, RoutedPanelInstance[]> = {
    W8_E4Nesting01: [],
    'W8_E4電子鋸01': [],
    'E3電子鋸02': [],
    '手工電子鋸02': [],
    '貼合電子鋸03': [],
  };

  let totalPanelNo = 0;

  for (const unit of order.units) {
    const rawPanels = getUnitRawPanels(unit).filter(
      (p) => p.is_produce !== false && p.part_role !== 'outsourced',
    );
    const unitMul = Math.max(1, unit.unitQty || 1);

    for (const p of rawPanels) {
      const qty = (p.quantity ?? 1) * unitMul;
      const { grainLen, crossWid } = getFormGrainDimensions(p);
      const cutDimensions = p.cut_dimensions ?? evaluateOversizeCutRule(p);
      const remark = resolveEffectivePanelRemark(p);
      const isLam = p.dimensions.thickness >= 25 || Boolean(p.lamination?.is_laminated);

      for (let q = 0; q < qty; q++) {
        totalPanelNo += 1;
        const { numericId, barcode } = allocBarcode();
        const line = classifyProductionLine(p);
        const matInfo = formatFullMaterialCode(p.material_code, p.dimensions.thickness);

        const inst: RoutedPanelInstance = {
          barcode,
          numericId,
          unit,
          unitSeqInOrder: totalPanelNo,
          panelNo: `${totalPanelNo}`,
          recipe: p,
          productionLine: line,
          lineDisplayName: PRODUCTION_LINE_LABELS[line],
          materialFullCode: matInfo.code,
          materialDisplayName: matInfo.displayName,
          grainLen,
          crossWid,
          thickness: p.dimensions.thickness,
          cutDimensions,
          remark,
        };
        instances.push(inst);
        byLine[line].push(inst);

        // 貼合厚板 (>= 25mm) 展開 2 片 8mm 主色面版；25mm 額外展開 1 片 8mm LR000 廢料芯板
        if (isLam) {
          const lamSpec = computeLaminatedChildSpecs(p);
          const skinMat = formatFullMaterialCode(p.material_code, lamSpec.thickness);
          for (let s = 0; s < lamSpec.qtyPerParent; s++) {
            const skinBc = allocBarcode();
            const skinRecipe: PanelRecipe = {
              part_id: `${p.part_id}-N${s + 1}`,
              part_name: lamSpec.childName,
              part_role: 'filler',
              material_code: p.material_code,
              base_shape: 'rectangle',
              dimensions:
                p.grain === 'horizontal'
                  ? { length: lamSpec.formCrossWid, width: lamSpec.formGrainLen, thickness: lamSpec.thickness }
                  : { length: lamSpec.formGrainLen, width: lamSpec.formCrossWid, thickness: lamSpec.thickness },
              grain: p.grain,
              edge_banding: makeBandSpec('none', 'none', 'none', 'none'),
              features: [],
              remarks: { auto_remark: '套板' },
            };
            const skinInst: RoutedPanelInstance = {
              barcode: skinBc.barcode,
              numericId: skinBc.numericId,
              unit,
              unitSeqInOrder: totalPanelNo,
              panelNo: `${totalPanelNo}-N${s + 1}`,
              recipe: skinRecipe,
              productionLine: '貼合電子鋸03',
              lineDisplayName: PRODUCTION_LINE_LABELS['貼合電子鋸03'],
              materialFullCode: skinMat.code,
              materialDisplayName: skinMat.displayName,
              grainLen: lamSpec.formGrainLen,
              crossWid: lamSpec.formCrossWid,
              thickness: lamSpec.thickness,
              cutDimensions: {
                grain_length: lamSpec.cutGrainLen,
                cross_width: lamSpec.cutCrossWid,
                is_oversized: true,
                oversize_reason: '貼合套板高寬+20',
              },
              remark: '套板',
              isLaminationChild: true,
            };
            instances.push(skinInst);
            byLine['貼合電子鋸03'].push(skinInst);
          }

          if (lamSpec.needsScrapCore) {
            const coreBc = allocBarcode();
            const coreMat = formatFullMaterialCode('LR000', lamSpec.thickness);
            const coreRecipe: PanelRecipe = {
              part_id: `${p.part_id}-CORE`,
              part_name: lamSpec.childName,
              part_role: 'filler',
              material_code: 'LR000',
              base_shape: 'rectangle',
              dimensions:
                p.grain === 'horizontal'
                  ? { length: lamSpec.formCrossWid, width: lamSpec.formGrainLen, thickness: lamSpec.thickness }
                  : { length: lamSpec.formGrainLen, width: lamSpec.formCrossWid, thickness: lamSpec.thickness },
              grain: 'none',
              edge_banding: makeBandSpec('none', 'none', 'none', 'none'),
              features: [],
              remarks: { auto_remark: '套板▆剖再封' },
            };
            const coreInst: RoutedPanelInstance = {
              barcode: coreBc.barcode,
              numericId: coreBc.numericId,
              unit,
              unitSeqInOrder: totalPanelNo,
              panelNo: `${totalPanelNo}-CORE`,
              recipe: coreRecipe,
              productionLine: '貼合電子鋸03',
              lineDisplayName: PRODUCTION_LINE_LABELS['貼合電子鋸03'],
              materialFullCode: coreMat.code,
              materialDisplayName: coreMat.displayName,
              grainLen: lamSpec.formGrainLen,
              crossWid: lamSpec.formCrossWid,
              thickness: lamSpec.thickness,
              cutDimensions: {
                grain_length: lamSpec.cutGrainLen,
                cross_width: lamSpec.cutCrossWid,
                is_oversized: true,
                oversize_reason: '25mm貼合LR000廢料芯高寬+20',
              },
              remark: '套板▆剖再封',
              isLaminationChild: true,
              isScrapCore: true,
            };
            instances.push(coreInst);
            byLine['貼合電子鋸03'].push(coreInst);
          }
        }
      }
    }
  }

  // 統計《領料單 標準》彙總（按產線 × 材質 × 厚度）
  const sawParams = getFactoryConfig().machining.sawOptimization;
  const pickMap = new Map<
    string,
    {
      productionLine: ProductionLineCode;
      materialFullCode: string;
      materialCode: string;
      materialDisplayName: string;
      thickness: number;
      panelCount: number;
      totalAreaM2: number;
    }
  >();

  for (const inst of instances) {
    const key = `${inst.productionLine}|${inst.materialFullCode}`;
    const areaM2 = (inst.cutDimensions.grain_length * inst.cutDimensions.cross_width) / 1_000_000;
    const prev = pickMap.get(key);
    if (prev) {
      prev.panelCount += 1;
      prev.totalAreaM2 += areaM2;
    } else {
      pickMap.set(key, {
        productionLine: inst.productionLine,
        materialFullCode: inst.materialFullCode,
        materialCode: inst.recipe.material_code,
        materialDisplayName: inst.materialDisplayName,
        thickness: inst.thickness,
        panelCount: 1,
        totalAreaM2: areaM2,
      });
    }
  }

  const pickingSummary: PickingSummaryLine[] = Array.from(pickMap.values()).map((p) => {
    const matCfg = getMaterialConfig(p.materialCode);
    const sheetL = matCfg?.sheetLengthMm ?? 2800;
    const sheetW = matCfg?.sheetWidthMm ?? 2070;
    const trim = sawParams.defaultTrimMm;
    const usableAreaM2 = (Math.max(100, sheetL - trim * 2) * Math.max(100, sheetW - trim * 2)) / 1_000_000;
    const rawSheetAreaM2 = (sheetL * sheetW) / 1_000_000;
    const utilRate = Math.max(0.1, Math.min(0.99, sawParams.estimatedUtilizationRate));
    const effectiveAreaPerSheet = usableAreaM2 * utilRate;
    const estimatedSheets = Math.max(1, Math.ceil(p.totalAreaM2 / effectiveAreaPerSheet));
    const util = Math.min(
      99.9,
      Math.round((p.totalAreaM2 / (estimatedSheets * rawSheetAreaM2)) * 1000) / 10,
    );
    return {
      productionLine: p.productionLine,
      materialFullCode: p.materialFullCode,
      materialDisplayName: p.materialDisplayName,
      thickness: p.thickness,
      panelCount: p.panelCount,
      totalAreaM2: Math.round(p.totalAreaM2 * 100) / 100,
      estimatedSheets,
      utilizationPct: util,
    };
  });

  // 依材質×厚度切分子批（對應 CSV/002~011.csv 與 XML/002~011-filter.xml）
  const subMap = new Map<string, RoutedPanelInstance[]>();
  for (const inst of instances) {
    const k = `${inst.materialFullCode}`;
    const arr = subMap.get(k) ?? [];
    arr.push(inst);
    subMap.set(k, arr);
  }
  const materialSubBatches = Array.from(subMap.entries()).map(([matFull, list], idx) => ({
    subBatchIndex: String(idx + 2).padStart(3, '0'),
    materialFullCode: matFull,
    thickness: list[0].thickness,
    instances: list,
  }));

  return {
    batchNo,
    order,
    instances,
    byLine,
    pickingSummary,
    materialSubBatches,
  };
}
