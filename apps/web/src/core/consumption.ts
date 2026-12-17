import { getFactoryConfig, getMaterialConfig, type FactoryConfig } from './factoryConfig';
import { expandHardwareHoles } from './hardware';
import { getUnitRawPanels, splitWorkOrder } from './orderSplitter';
import {
  computeLaminatedChildSpecs,
  evaluateOversizeCutRule,
  getEdgeBandMaterialCode,
  getFormGrainDimensions,
} from './oversizeRules';
import { calculatePanelPricing } from './pricing';
import { formatFullMaterialCode } from './productionRouter';
import type { EdgeBandCode, EdgeSide, PanelFeature, PanelRecipe, WorkOrder } from './types';

export interface MaterialConsumptionLine {
  materialFullCode: string;
  materialCode: string;
  materialName: string;
  thickness: number;
  isScrapCore: boolean;
  panelCount: number;
  finishedAreaM2: number;
  finishedCai: number;
  cutAreaM2: number;
  cutCai: number;
  sheetSpecText: string;
  estimatedSheets: number;
  estimatedUtilizationPct: number;
  weightKg: number;
  unitPricePerCai: number;
  totalCost: number;
}

export interface EdgeBandingConsumptionLine {
  edgeMaterialCode: string;
  ruleCode: string;
  materialCode: string;
  thicknessMm: number;
  edgeCount: number;
  netLengthM: number;
  wasteLengthM: number;
  totalLengthM: number;
  rollLengthM: number;
  estimatedRolls: number;
  pricePerMeter: number;
  totalCost: number;
}

export interface HardwareConsumptionLine {
  code: string;
  name: string;
  category: string;
  unit: string;
  baseQty: number;
  spareQty: number;
  totalQty: number;
  unitPrice: number;
  totalCost: number;
  remark?: string;
}

export interface OutsourcedConsumptionLine {
  code: string;
  name: string;
  vendor: string;
  qty: number;
  unitPrice: number;
  totalCost: number;
  remark: string;
}

export interface MachiningFeatureConsumptionLine {
  featureCode: string;
  label: string;
  mode: string;
  panelCount: number;
  totalAmount: number;
}

export interface DrillHoleStatLine {
  direction: '立鑽 (正面/背面)' | '側鑽 (四側邊)';
  diameterMm: number;
  holeCount: number;
}

export interface MachiningConsumptionSummary {
  featureLines: MachiningFeatureConsumptionLine[];
  drillHoleStats: DrillHoleStatLine[];
  totalDrillHoles: number;
  totalGrooveMeters: number;
  oversizedPanelsCount: number;
  totalMachiningCost: number;
}

export interface OrderConsumptionReport {
  configVersion: number;
  materialLines: MaterialConsumptionLine[];
  edgeBandingLines: EdgeBandingConsumptionLine[];
  hardwareLines: HardwareConsumptionLine[];
  outsourcedLines: OutsourcedConsumptionLine[];
  machiningSummary: MachiningConsumptionSummary;
  totals: {
    totalFinishedCai: number;
    totalCutCai: number;
    totalSheetsEstimated: number;
    totalWeightKg: number;
    totalEdgeMeters: number;
    totalDrillHoles: number;
    totalMaterialCost: number;
    totalEdgeBandingCost: number;
    totalHardwareCost: number;
    totalOutsourcedCost: number;
    totalMachiningCost: number;
    grandTotalCost: number;
  };
}

function estimateCutFeatureBandingLengthMm(recipe: PanelRecipe, feat: PanelFeature): number {
  const p = feat.params;
  switch (feat.feature_code) {
    case 'CORNER_NOTCH_RECT':
      return (p.w ?? 200) + (p.h ?? 40);
    case 'EDGE_NOTCH_RECT':
      return (p.slot_span ?? 61) + 2 * (p.depth ?? 19);
    case 'EDGE_NOTCH_ARC':
      return Math.PI * ((p.w ?? 160) / 2);
    case 'CORNER_CHAMFER':
      return Math.hypot(p.w ?? 100, p.h ?? 100);
    case 'CORNER_RADIUS':
      return 0.5 * Math.PI * (p.radius ?? 82);
    case 'HOLE_RECT':
      return 2 * ((p.w ?? 160) + (p.h ?? 100));
    case 'HOLE_CIRCLE':
      return Math.PI * (p.diameter ?? 120);
    case 'EDGE_STEP_TANGENT_R':
      return (p.trans_span ?? 358) + (p.step_depth ?? 70);
    default:
      return Math.min(recipe.dimensions.length, recipe.dimensions.width);
  }
}

function estimateGrooveLengthMm(recipe: PanelRecipe): number {
  let lenMm = 0;
  if (recipe.groove_code) {
    const edge = recipe.groove_spec?.edge ?? 'right';
    lenMm +=
      edge === 'top' || edge === 'bottom' ? recipe.dimensions.width : recipe.dimensions.length;
  }
  for (const feat of recipe.features) {
    if (feat.feature_code === 'FACE_GROOVE_LINEAR') {
      const edge = feat.target.edge ?? 'bottom';
      const span =
        edge === 'top' || edge === 'bottom' ? recipe.dimensions.width : recipe.dimensions.length;
      const mStart = feat.params.margin_start ?? feat.params.margin_ends ?? 0;
      const mEnd = feat.params.margin_end ?? feat.params.margin_ends ?? 0;
      lenMm += Math.max(0, span - mStart - mEnd);
    }
  }
  return lenMm;
}

function resolveAccessoryRuleFromConfig(cfg: FactoryConfig, code: string) {
  const exact = cfg.hardware.accessories.find((a) => a.code === code);
  if (exact) return exact;
  if (code.startsWith('H42RW_81000010_')) {
    return cfg.hardware.accessories.find((a) => a.code === 'H42RW_81000010_DEFAULT');
  }
  if (code.startsWith('H42RW_KDB_')) {
    return cfg.hardware.accessories.find((a) => a.code === 'H42RW_KDB_DEFAULT');
  }
  if (code.startsWith('H42RW_KDA_')) {
    return cfg.hardware.accessories.find((a) => a.code === 'H42RW_KDA_DEFAULT');
  }
  return undefined;
}

function resolveBandRuleFromConfig(cfg: FactoryConfig, edgeMatCode: string, fallbackCode: EdgeBandCode) {
  const byPrefix = cfg.edgeBanding.rules.find((r) => edgeMatCode.includes(`_${r.materialPrefix}_`));
  if (byPrefix) return byPrefix;
  return cfg.edgeBanding.rules.find((r) => r.code === fallbackCode);
}

/**
 * 依據目前工廠參數設定（板色、封邊扣尺/損耗、五金、加工與電子鋸參數），
 * 計算整張工單的精確原物料耗用與加工費用彙總。
 */
export function calculateOrderConsumption(
  order: WorkOrder,
  cfg: FactoryConfig = getFactoryConfig(),
): OrderConsumptionReport {
  const split = splitWorkOrder(order);
  const sawParams = cfg.machining.sawOptimization;

  // 1. 原物料耗用（按材質 × 厚度，貼合板展開為 8mm 套板 + 25mm LR000 廢料芯）
  const matMap = new Map<
    string,
    {
      materialFullCode: string;
      materialCode: string;
      materialName: string;
      thickness: number;
      isScrapCore: boolean;
      panelCount: number;
      finishedAreaMm2: number;
      cutAreaMm2: number;
    }
  >();

  const addMaterialDemand = (
    matCode: string,
    thickness: number,
    qty: number,
    finLen: number,
    finWid: number,
    cutLen: number,
    cutWid: number,
    isScrapCore = false,
  ) => {
    const full = formatFullMaterialCode(matCode, thickness);
    const matCfg = cfg.materials.find((m) => m.code === matCode) ?? getMaterialConfig(matCode);
    const key = `${full.code}|${thickness}`;
    const prev = matMap.get(key);
    const finArea = finLen * finWid * qty;
    const cutArea = cutLen * cutWid * qty;
    if (prev) {
      prev.panelCount += qty;
      prev.finishedAreaMm2 += finArea;
      prev.cutAreaMm2 += cutArea;
    } else {
      matMap.set(key, {
        materialFullCode: full.code,
        materialCode: matCode,
        materialName: matCfg?.name ?? full.displayName,
        thickness,
        isScrapCore,
        panelCount: qty,
        finishedAreaMm2: finArea,
        cutAreaMm2: cutArea,
      });
    }
  };

  // 2. 封邊耗用彙總
  const ebMap = new Map<
    string,
    {
      edgeMaterialCode: string;
      ruleCode: string;
      materialCode: string;
      thicknessMm: number;
      edgeCount: number;
      netLengthMm: number;
      wasteLengthMm: number;
      rollLengthM: number;
      pricePerMeter: number;
    }
  >();

  const addEdgeDemand = (
    edgeMatCode: string,
    fallbackCode: EdgeBandCode,
    materialCode: string,
    netLenMm: number,
    wasteMm: number,
    qty: number,
  ) => {
    if (!edgeMatCode || netLenMm <= 0 || qty <= 0) return;
    const rule = resolveBandRuleFromConfig(cfg, edgeMatCode, fallbackCode);
    const prev = ebMap.get(edgeMatCode);
    if (prev) {
      prev.edgeCount += qty;
      prev.netLengthMm += netLenMm * qty;
      prev.wasteLengthMm += wasteMm * qty;
    } else {
      ebMap.set(edgeMatCode, {
        edgeMaterialCode: edgeMatCode,
        ruleCode: rule?.code ?? fallbackCode,
        materialCode,
        thicknessMm: rule?.thicknessMm ?? (fallbackCode === 'A' ? 1 : 0.5),
        edgeCount: qty,
        netLengthMm: netLenMm * qty,
        wasteLengthMm: wasteMm * qty,
        rollLengthM: rule?.rollLengthM ?? 100,
        pricePerMeter: rule?.pricePerMeter ?? 15,
      });
    }
  };

  // 3. 加工費用、鑽孔與洗溝統計
  const featMap = new Map<string, MachiningFeatureConsumptionLine>();
  const drillMap = new Map<string, DrillHoleStatLine>();
  let totalGrooveMm = 0;
  let oversizedPanelsCount = 0;
  let totalMachiningCost = 0;

  for (const unit of order.units) {
    const unitMul = Math.max(1, unit.unitQty || 1);
    const rawPanels = getUnitRawPanels(unit).filter(
      (p) => p.is_produce !== false && p.part_role !== 'outsourced',
    );

    for (const p of rawPanels) {
      const qty = (p.quantity ?? 1) * unitMul;
      const { grainLen, crossWid } = getFormGrainDimensions(p);
      const cutSpec = p.cut_dimensions ?? evaluateOversizeCutRule(p);
      if (cutSpec.is_oversized) {
        oversizedPanelsCount += qty;
      }

      const isLam = p.dimensions.thickness >= 25 || Boolean(p.lamination?.is_laminated);
      if (isLam) {
        const lam = computeLaminatedChildSpecs(p);
        addMaterialDemand(
          p.material_code,
          lam.thickness,
          qty * lam.qtyPerParent,
          lam.formGrainLen,
          lam.formCrossWid,
          lam.cutGrainLen,
          lam.cutCrossWid,
          false,
        );
        if (lam.needsScrapCore) {
          addMaterialDemand(
            lam.scrapCoreMaterial,
            lam.thickness,
            qty * lam.scrapCoreQtyPerParent,
            lam.formGrainLen,
            lam.formCrossWid,
            lam.cutGrainLen,
            lam.cutCrossWid,
            true,
          );
        }
      } else {
        addMaterialDemand(
          p.material_code,
          p.dimensions.thickness,
          qty,
          grainLen,
          crossWid,
          cutSpec.grain_length,
          cutSpec.cross_width,
          false,
        );
      }

      // 封邊需求：四邊外框
      const eb = p.edge_banding;
      const sideSpecs: Array<{ side: EdgeSide; lenMm: number }> = [
        { side: 'top', lenMm: p.dimensions.width },
        { side: 'bottom', lenMm: p.dimensions.width },
        { side: 'left', lenMm: p.dimensions.length },
        { side: 'right', lenMm: p.dimensions.length },
      ];
      for (const s of sideSpecs) {
        const code: EdgeBandCode =
          eb.codes?.[s.side] ?? (eb[s.side] >= 2 ? 'A' : eb[s.side] > 0 ? 'P' : 'none');
        if (code === 'none') continue;
        const edgeMat = getEdgeBandMaterialCode(p, s.side);
        const rule = resolveBandRuleFromConfig(cfg, edgeMat, code);
        const wasteMm = eb.post_milling_banding
          ? cfg.edgeBanding.postMillingWastePerEdgeMm
          : rule?.trimWastePerEdgeMm ?? 40;
        addEdgeDemand(edgeMat, code, p.material_code, s.lenMm, wasteMm, qty);
      }

      // 異形切口封邊
      if (cfg.edgeBanding.includeCutFeatureBanding) {
        for (const feat of p.features) {
          if (!feat.cut_banding || feat.cut_banding === 'none') continue;
          const prefix =
            cfg.edgeBanding.rules.find((r) => r.code === feat.cut_banding)?.materialPrefix ??
            (feat.cut_banding === 'A' ? 'A23' : 'P23');
          const edgeMat = `RW_${prefix}_${p.material_code}`;
          const cutLenMm = estimateCutFeatureBandingLengthMm(p, feat);
          addEdgeDemand(
            edgeMat,
            feat.cut_banding,
            p.material_code,
            cutLenMm,
            cfg.edgeBanding.postMillingWastePerEdgeMm,
            qty,
          );
        }
      }

      // 加工造型計價
      const pricing = calculatePanelPricing(p);
      totalMachiningCost += pricing.totalMachiningPrice * qty;
      for (const item of pricing.items) {
        const k = `${item.label}|${item.mode}`;
        const prev = featMap.get(k);
        if (prev) {
          prev.panelCount += qty;
          prev.totalAmount += item.amount * qty;
        } else {
          featMap.set(k, {
            featureCode: k,
            label: item.label,
            mode: item.mode,
            panelCount: qty,
            totalAmount: item.amount * qty,
          });
        }
      }

      // 六面鑽孔統計
      const holes = expandHardwareHoles(p);
      for (const h of holes) {
        const dir: DrillHoleStatLine['direction'] =
          h.surface === 'front' || h.surface === 'back'
            ? '立鑽 (正面/背面)'
            : '側鑽 (四側邊)';
        const k = `${dir}|${h.diameter}`;
        const prev = drillMap.get(k);
        if (prev) {
          prev.holeCount += qty;
        } else {
          drillMap.set(k, { direction: dir, diameterMm: h.diameter, holeCount: qty });
        }
      }

      // 洗溝長度
      totalGrooveMm += estimateGrooveLengthMm(p) * qty;
    }
  }

  // 彙整原物料列
  const materialLines: MaterialConsumptionLine[] = Array.from(matMap.values()).map((m) => {
    const matCfg = cfg.materials.find((x) => x.code === m.materialCode);
    const sheetL = matCfg?.sheetLengthMm ?? 2800;
    const sheetW = matCfg?.sheetWidthMm ?? 2070;
    const trim = sawParams.defaultTrimMm;
    const usableAreaM2 =
      (Math.max(100, sheetL - trim * 2) * Math.max(100, sheetW - trim * 2)) / 1_000_000;
    const rawSheetAreaM2 = (sheetL * sheetW) / 1_000_000;
    const utilRate = Math.max(0.1, Math.min(0.99, sawParams.estimatedUtilizationRate));
    const cutAreaM2 = m.cutAreaMm2 / 1_000_000;
    const finishedAreaM2 = m.finishedAreaMm2 / 1_000_000;
    const finishedCai = Math.round((m.finishedAreaMm2 / 90000) * 100) / 100;
    const cutCai = Math.round((m.cutAreaMm2 / 90000) * 100) / 100;
    const estimatedSheets = Math.max(1, Math.ceil(cutAreaM2 / (usableAreaM2 * utilRate)));
    const utilPct = Math.min(
      99.9,
      Math.round((cutAreaM2 / (estimatedSheets * rawSheetAreaM2)) * 1000) / 10,
    );
    const unitPricePerCai = m.isScrapCore ? 0 : matCfg?.unitPricePerCai ?? 85;
    const weightPerCaiKg = matCfg?.weightPerCaiKg ?? 1.2;
    const weightKg = Math.round(finishedCai * weightPerCaiKg * 1000) / 1000;
    const totalCost = Math.round(cutCai * unitPricePerCai);

    return {
      materialFullCode: m.materialFullCode,
      materialCode: m.materialCode,
      materialName: m.materialName,
      thickness: m.thickness,
      isScrapCore: m.isScrapCore,
      panelCount: m.panelCount,
      finishedAreaM2: Math.round(finishedAreaM2 * 100) / 100,
      finishedCai,
      cutAreaM2: Math.round(cutAreaM2 * 100) / 100,
      cutCai,
      sheetSpecText: `${sheetL}×${sheetW}`,
      estimatedSheets,
      estimatedUtilizationPct: utilPct,
      weightKg,
      unitPricePerCai,
      totalCost,
    };
  });

  // 彙整封邊列
  const edgeBandingLines: EdgeBandingConsumptionLine[] = Array.from(ebMap.values())
    .map((e) => {
      const netLengthM = Math.round((e.netLengthMm / 1000) * 100) / 100;
      const wasteLengthM = Math.round((e.wasteLengthMm / 1000) * 100) / 100;
      const totalLengthM = Math.round(((e.netLengthMm + e.wasteLengthMm) / 1000) * 100) / 100;
      const estimatedRolls =
        e.rollLengthM > 0 ? Math.round((totalLengthM / e.rollLengthM) * 100) / 100 : 0;
      const totalCost = Math.round(totalLengthM * e.pricePerMeter);
      return {
        edgeMaterialCode: e.edgeMaterialCode,
        ruleCode: e.ruleCode,
        materialCode: e.materialCode,
        thicknessMm: e.thicknessMm,
        edgeCount: e.edgeCount,
        netLengthM,
        wasteLengthM,
        totalLengthM,
        rollLengthM: e.rollLengthM,
        estimatedRolls,
        pricePerMeter: e.pricePerMeter,
        totalCost,
      };
    })
    .sort((a, b) => b.totalLengthM - a.totalLengthM);

  // 彙整五金列
  const hardwareLines: HardwareConsumptionLine[] = split.accessoriesRows.map((acc) => {
    const rule = resolveAccessoryRuleFromConfig(cfg, acc.code);
    const unitPrice = rule?.unitPrice ?? 0;
    const totalCost = Math.round(acc.totalQty * unitPrice);
    return {
      code: acc.code,
      name: acc.name,
      category: rule?.category ?? 'fastener',
      unit: rule?.unit ?? '個',
      baseQty: acc.baseQty,
      spareQty: acc.spareQty,
      totalQty: acc.totalQty,
      unitPrice,
      totalCost,
      remark: acc.remark,
    };
  });

  // 彙整外購品列
  const outsourcedLines: OutsourcedConsumptionLine[] = split.outsourcedRows.map((out) => {
    const preset = cfg.hardware.outsourcedPresets.find((p) => p.code === out.code);
    const unitPrice = preset?.unitPrice ?? 0;
    return {
      code: out.code,
      name: out.name,
      vendor: out.vendor,
      qty: out.qty,
      unitPrice,
      totalCost: Math.round(out.qty * unitPrice),
      remark: out.remark,
    };
  });

  const drillHoleStats = Array.from(drillMap.values()).sort(
    (a, b) => a.direction.localeCompare(b.direction) || b.diameterMm - a.diameterMm,
  );
  const totalDrillHoles = drillHoleStats.reduce((s, d) => s + d.holeCount, 0);

  const totalMaterialCost = materialLines.reduce((s, l) => s + l.totalCost, 0);
  const totalEdgeBandingCost = edgeBandingLines.reduce((s, l) => s + l.totalCost, 0);
  const totalHardwareCost = hardwareLines.reduce((s, l) => s + l.totalCost, 0);
  const totalOutsourcedCost = outsourcedLines.reduce((s, l) => s + l.totalCost, 0);

  return {
    configVersion: cfg.version,
    materialLines,
    edgeBandingLines,
    hardwareLines,
    outsourcedLines,
    machiningSummary: {
      featureLines: Array.from(featMap.values()),
      drillHoleStats,
      totalDrillHoles,
      totalGrooveMeters: Math.round((totalGrooveMm / 1000) * 100) / 100,
      oversizedPanelsCount,
      totalMachiningCost: Math.round(totalMachiningCost),
    },
    totals: {
      totalFinishedCai: split.totalCai,
      totalCutCai: Math.round(materialLines.reduce((s, l) => s + l.cutCai, 0) * 100) / 100,
      totalSheetsEstimated: materialLines.reduce((s, l) => s + l.estimatedSheets, 0),
      totalWeightKg: split.totalWeightKg,
      totalEdgeMeters: Math.round(edgeBandingLines.reduce((s, l) => s + l.totalLengthM, 0) * 100) / 100,
      totalDrillHoles,
      totalMaterialCost,
      totalEdgeBandingCost,
      totalHardwareCost,
      totalOutsourcedCost,
      totalMachiningCost: Math.round(totalMachiningCost),
      grandTotalCost:
        totalMaterialCost +
        totalEdgeBandingCost +
        totalHardwareCost +
        totalOutsourcedCost +
        Math.round(totalMachiningCost),
    },
  };
}
