import { afterEach, describe, expect, it } from 'vitest';
import { MATERIAL_PALETTE } from './catalog';
import { calculateOrderConsumption } from './consumption';
import { createDefaultFactoryConfig, getFactoryConfig, setFactoryConfig } from './factoryConfig';
import { createGoldenQingjinglinOrder } from './goldenOrderSeed';
import { computeNetPreBandingSize, evaluateOversizeCutRule } from './oversizeRules';
import { createBlankWorkOrder } from './projectStorage';
import { makeBandSpec } from './orderSplitter';
import type { PanelRecipe } from './types';

describe('FactoryConfig & Order Consumption Engine', () => {
  afterEach(() => {
    setFactoryConfig(createDefaultFactoryConfig());
  });

  it('computes complete material, edge banding, hardware, and machining consumption on Golden Order', () => {
    const order = createGoldenQingjinglinOrder();
    const report = calculateOrderConsumption(order);

    expect(report.materialLines.length).toBeGreaterThanOrEqual(2);
    // 25mm/30mm/40mm laminated panels must expand into 8mm material demand
    expect(report.materialLines.some((m) => m.thickness === 8)).toBe(true);
    expect(report.totals.totalFinishedCai).toBe(492.64);
    expect(report.totals.totalCutCai).toBeGreaterThan(492.64);
    expect(report.totals.totalSheetsEstimated).toBeGreaterThan(0);

    expect(report.edgeBandingLines.length).toBeGreaterThan(0);
    expect(report.totals.totalEdgeMeters).toBeGreaterThan(0);
    expect(report.totals.totalEdgeBandingCost).toBeGreaterThan(0);

    expect(report.hardwareLines.length).toBeGreaterThan(0);
    expect(report.totals.totalHardwareCost).toBeGreaterThan(0);

    expect(report.machiningSummary.totalGrooveMeters).toBeGreaterThan(0);
    expect(report.totals.totalMachiningCost).toBeGreaterThan(0);

    // Parametric cabinet has full expanded hardware_groups -> drill hole stats > 0
    const parametricReport = calculateOrderConsumption(createBlankWorkOrder());
    expect(parametricReport.machiningSummary.totalDrillHoles).toBeGreaterThan(0);
    expect(parametricReport.machiningSummary.drillHoleStats.length).toBeGreaterThan(0);
    expect(report.totals.grandTotalCost).toBe(
      report.totals.totalMaterialCost +
        report.totals.totalEdgeBandingCost +
        report.totals.totalHardwareCost +
        report.totals.totalOutsourcedCost +
        report.totals.totalMachiningCost,
    );
  });

  it('dynamically reflects edge banding deduction, waste, material price/sheet size, hardware spare rate, and machining price updates', () => {
    const cfg = structuredClone(getFactoryConfig());

    // 1. Add new material ER999 with custom 4x8 (2440x1220) sheet and $150/cai
    cfg.materials.push({
      code: 'ER999',
      name: 'ER999 測試花色',
      textureCode: 'ST9',
      defaultThicknessMm: 18,
      supportedThicknesses: [18],
      sheetLengthMm: 2440,
      sheetWidthMm: 1220,
      unitPricePerCai: 150,
      weightPerCaiKg: 1.2,
      colorHex: '#cccccc',
      grainColorHex: '#999999',
      hasGrain: false,
      active: true,
    });

    // 2. Update A edge banding: deduction 1.0mm per side, waste 100mm per side, $50/m
    cfg.edgeBanding.rules = cfg.edgeBanding.rules.map((r) =>
      r.code === 'A'
        ? { ...r, deductionMm: 1.0, trimWastePerEdgeMm: 100, pricePerMeter: 50 }
        : r,
    );

    // 3. Update KD spare rate to 20%
    cfg.hardware.accessories = cfg.hardware.accessories.map((a) =>
      a.code === 'H42RW_KD001S' ? { ...a, spareRate: 0.2, unitPrice: 25 } : a,
    );

    // 4. Update EDGE_BEVEL_45 unit_price from 90 to 200 and nonShapedEnlargeToMm from 120 to 150
    cfg.machining.features = cfg.machining.features.map((f) =>
      f.feature_code === 'EDGE_BEVEL_45' && f.pricing.mode === 'per_cai'
        ? { ...f, pricing: { ...f.pricing, unit_price: 200 } }
        : f,
    );
    cfg.machining.oversizeRules.nonShapedEnlargeToMm = 150;

    setFactoryConfig(cfg);

    // Verify catalog synced
    expect(MATERIAL_PALETTE.ER999).toBeDefined();
    expect(MATERIAL_PALETTE.ER999.name).toBe('ER999 測試花色');

    // Verify edge deduction changed (1000 x 500 with 4A -> 998 x 498)
    const testPanel: PanelRecipe = {
      part_id: 'T-1',
      part_name: '門板',
      part_role: 'door',
      is_bevel_handle: true,
      material_code: 'ER999',
      base_shape: 'rectangle',
      dimensions: { length: 1000, width: 500, thickness: 18 },
      grain: 'vertical',
      edge_banding: makeBandSpec('A', 'A', 'A', 'A'),
      features: [
        { id: 'f1', feature_code: 'EDGE_BEVEL_45', target: { edge: 'top' }, params: { depth: 14 } },
      ],
    };
    const net = computeNetPreBandingSize(testPanel);
    expect(net.netGrainLen).toBe(998);
    expect(net.netCrossWid).toBe(498);

    // Verify oversize parameter changed
    const narrowPanel: PanelRecipe = {
      ...testPanel,
      part_id: 'T-2',
      part_role: 'filler',
      dimensions: { length: 40, width: 300, thickness: 18 },
      edge_banding: makeBandSpec('P', 'P', 'none', 'none'),
      features: [],
    };
    expect(evaluateOversizeCutRule(narrowPanel).grain_length).toBe(150);

    // Verify consumption report uses new sheet size, edge waste/price, and machining price
    const order = createBlankWorkOrder({ withStarterCabinet: false });
    order.units.push({
      id: 'u-test',
      unitIndex: '01',
      title: '測試櫃',
      kind: 'loose_panels',
      widthMm: 500,
      depthMm: 500,
      heightMm: 1000,
      unitQty: 1,
      directPanels: [testPanel],
    });

    const report = calculateOrderConsumption(order);
    expect(report.materialLines[0].sheetSpecText).toBe('2440×1220');
    expect(report.materialLines[0].unitPricePerCai).toBe(150);

    // 4 edges: top (500mm) is bevel -> A29 (50mm waste), bottom (500mm) + left (1000mm) + right (1000mm) -> A (2.5m net + 0.3m waste = 2.8m)
    const aLine = report.edgeBandingLines.find((e) => e.ruleCode === 'A')!;
    expect(aLine.netLengthM).toBe(2.5);
    expect(aLine.wasteLengthM).toBe(0.3);
    expect(aLine.totalLengthM).toBe(2.8);
    expect(aLine.totalCost).toBe(Math.round(2.8 * 50));

    const a29Line = report.edgeBandingLines.find((e) => e.ruleCode === 'A29')!;
    expect(a29Line.netLengthM).toBe(0.5);
    expect(a29Line.wasteLengthM).toBe(0.05);

    // Machining: 1000x500 = 5.56 cai -> ceil = 6 cai * $200 = $1200
    expect(report.totals.totalMachiningCost).toBe(1200);
  });
});
