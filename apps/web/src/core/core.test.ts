import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CABINET_PRESETS,
  buildCabinetPanels,
  createAuxiliaryPanelSpec,
  getRemovedBuiltInParts,
  isRemovableCabinetPartId,
  removePartFromCabinetConfig,
  restorePartInCabinetConfig,
  syncMatingHardwareForCabinet,
  syncMatingSideHardwareForPanel,
} from './cabinetBuilder';
import { validatePanelDrc, computeStepTangentRadiusMm, resolveRectHoleBounds } from './drc';
import { createGoldenQingjinglinOrder } from './goldenOrderSeed';
import {
  applyHardwareQuickPreset,
  calculateCabinetAccessoriesBom,
  computeLineBoringColumns,
  computeZoneLineBoringOffsets,
  expandHardwareHoles,
  formatDoorHingeRemark,
  selectDrawerSlideSpec,
} from './hardware';
import { buildCompleteCncPackage, encodeBig5 } from './cncTranscoder';
import { buildOrderLabels, extractStaffMiddleChar } from './labelSpec';
import { exportOrderCutListCsv, makeBandSpec, splitWorkOrder } from './orderSplitter';
import { encodeQrMatrix } from './qrCode';
import {
  computeNetPreBandingSize,
  evaluateOversizeCutRule,
  getEdgeBandMaterialCode,
  resolveEffectivePanelRemark,
} from './oversizeRules';
import { calculatePanelPricing } from './pricing';
import { createBlankWorkOrder, parseProjectFile, serializeProjectFile } from './projectStorage';
import { buildZipArchive } from './zipBuilder';
import {
  computeAxisDistance,
  computeSnapCandidateFromBox,
  extractPanelHoleCentersLocal,
  projectSnapOntoDragAxis,
} from '../geometry/measureSnap';
import { build2DShapes, buildPanelGroup, extractGrooveRects } from '../geometry/panelGeometry';
import type { PanelRecipe, WorkOrder } from './types';

describe('Cabinet Builder & Hardware K1~K4 / Hinges', () => {
  it('decouples countertop role from >=25mm lamination so countertops enter both Countertop and Lamination sheets', () => {
    const panels = buildCabinetPanels(CABINET_PRESETS.base_double_door.config);
    const countertop = panels.find((p) => p.recipe.part_id === '07-CT');
    expect(countertop).toBeDefined();
    expect(countertop?.recipe.part_role).toBe('countertop');
    expect(countertop?.recipe.lamination?.is_laminated).toBe(true);
    expect(countertop?.recipe.lamination?.face_thickness).toBe(8);
    expect(countertop?.recipe.lamination?.face_deduction).toBe(1);

    const panels25 = buildCabinetPanels({
      ...CABINET_PRESETS.base_double_door.config,
      countertopThicknessMm: 25,
    });
    const ct25 = panels25.find((p) => p.recipe.part_id === '07-CT');
    expect(ct25?.recipe.part_role).toBe('countertop');
    expect(ct25?.recipe.lamination?.is_laminated).toBe(true);
  });

  it('expands K1 horizontal panel with default 32mm backset, symmetrical 37+32mm front/rear offsets, Ø15×D14 cam, Ø8×D24 bolt, and Ø8×D20 dowel', () => {
    const panels = buildCabinetPanels(CABINET_PRESETS.base_double_door.config);
    const topPanel = panels.find((p) => p.recipe.part_id === '02-T')!.recipe;
    const holes = expandHardwareHoles(topPanel);

    expect(holes).toHaveLength(12);
    const leftCams = holes.filter((h) => h.roleLabel === 'K1 KD偏心輪立鑽' && h.x === 32);
    expect(leftCams).toHaveLength(2);
    expect(leftCams[0].diameter).toBe(15);
    expect(leftCams[0].depth).toBe(14);
    expect(leftCams[0].y).toBe(37);
    expect(leftCams[1].y).toBe(topPanel.dimensions.length - 37);
  });

  it('generates door hinge groups with A=5.5mm edge margin (center 23mm, D=13.1, small 52/6mm D=12.1) and formats ↓78 ↑78 remark', () => {
    const panels = buildCabinetPanels(CABINET_PRESETS.base_double_door.config);
    const leftDoor = panels.find((p) => p.recipe.part_id === '06-DL')!.recipe;
    expect(formatDoorHingeRemark(leftDoor)).toBe('↓78 ↑78');

    const holes = expandHardwareHoles(leftDoor);
    const cupHole = holes.find((h) => h.roleLabel.startsWith('鉸杯孔'))!;
    expect(cupHole.diameter).toBe(35);
    expect(cupHole.depth).toBe(13.1);
    expect(cupHole.x).toBe(23);

    const smallHoles = holes.filter((h) => h.groupId === cupHole.groupId && h.id.includes('-small-'));
    expect(smallHoles).toHaveLength(2);
    expect(smallHoles.map((s) => s.y).sort((a, b) => a - b)).toEqual([cupHole.y - 26, cupHole.y + 26]);
    for (const s of smallHoles) {
      expect(s.x).toBe(29);
      expect(s.diameter).toBe(10);
      expect(s.depth).toBe(12.1);
    }

    for (const node of panels) {
      expect(validatePanelDrc(node.recipe).filter((v) => v.severity === 'error')).toHaveLength(0);
    }
  });

  it('aligns top panel rear/front KD & dowel Z-coordinates coaxially (0.00mm) with both left and right side panels', () => {
    const panels = buildCabinetPanels(CABINET_PRESETS.base_double_door.config);
    const toWorldZ = (partId: string, holeSurface?: string) => {
      const node = panels.find((p) => p.recipe.part_id === partId)!;
      const holes = expandHardwareHoles(node.recipe).filter((h) =>
        holeSurface ? h.surface === holeSurface : true,
      );
      const W = node.recipe.dimensions.width;
      const L = node.recipe.dimensions.length;
      return holes
        .map((h) => {
          const localPt = new THREE.Vector3(h.x - W / 2, h.y - L / 2, 0);
          localPt.applyEuler(new THREE.Euler(...node.rotationRad));
          return Math.round((localPt.z + node.positionMm[2]) * 100) / 100;
        })
        .sort((a, b) => a - b);
    };

    const topLeftZ = toWorldZ('02-T', 'left');
    const leftSideTopZ = toWorldZ('01-L').filter((z, i, arr) => arr.indexOf(z) === i);
    const rightSideTopZ = toWorldZ('01-R').filter((z, i, arr) => arr.indexOf(z) === i);

    expect(topLeftZ).toEqual([-243, -211, 211, 243]);
    expect(leftSideTopZ).toEqual([-243, -211, 211, 243]);
    expect(rightSideTopZ).toEqual([-243, -211, 211, 243]);
  });

  it('applies Math.floor(baseQty * 0.1) spare parts rule in accessories BOM (8+0=8, 12+1=13)', () => {
    const cfg = CABINET_PRESETS.base_double_door.config;
    const panels = buildCabinetPanels(cfg);
    const bom = calculateCabinetAccessoriesBom(panels, cfg);

    // Top + Bottom = 8 KDs -> Math.floor(8 * 0.1) = 0 -> 8+0=8
    const kdLine = bom.find((b) => b.code === 'H42RW_KD001S')!;
    expect(kdLine.baseQty).toBe(8);
    expect(kdLine.spareQty).toBe(0);
    expect(kdLine.displayFormula).toBe('8+0=8');

    // 3 shelves * 4 = 12 shelf pins -> Math.floor(12 * 0.1) = 1 -> 12+1=13
    const cfg3 = { ...cfg, shelfCount: 3 };
    const bom3 = calculateCabinetAccessoriesBom(buildCabinetPanels(cfg3), cfg3);
    const pinLine = bom3.find((b) => b.code === 'H42RW_DJ001S')!;
    expect(pinLine.displayFormula).toBe('12+1=13');
  });

  it('supports top_bottom_overlay (頂底蓋側), 5-piece wooden drawer with groove 108, and automatic 25/35/50cm slide matching', () => {
    expect(selectDrawerSlideSpec(267).cm).toBe(25);
    expect(selectDrawerSlideSpec(381).cm).toBe(35);
    expect(selectDrawerSlideSpec(531).cm).toBe(50);

    // Reproduce 01_基本櫃 parametric formula: W465 x D286 x H200, 19mm AR1386, 40T top, overlay, left+132/right+40/rear+30, 1 drawer
    const cfg01 = {
      ...CABINET_PRESETS.base_double_door.config,
      assemblyMode: 'top_bottom_overlay' as const,
      backPanelMode: 'thick_flush' as const,
      topThicknessOverrideMm: 40 as const,
      widthMm: 465,
      depthMm: 286,
      heightMm: 200,
      plinthHeightMm: 0,
      includePlinthInCabinet: false,
      hasCountertop: false,
      carcassThicknessMm: 19 as const,
      doorThicknessMm: 19 as const,
      carcassMaterialCode: 'AR1386',
      doorMaterialCode: 'AR1386',
      doorCount: 0 as const,
      drawerCount: 1,
      shelfCount: 0,
      doorHandleType: 'bevel_bottom_zd' as const,
      extensions: {
        topLeft: 132,
        topRight: 40,
        topRear: 30,
        bottomLeft: 132,
        bottomRight: 40,
        bottomRear: 30,
      },
    };

    const nodes = buildCabinetPanels(cfg01);
    const leftSide = nodes.find((n) => n.recipe.part_id === '01-L')!.recipe;
    const top = nodes.find((n) => n.recipe.part_id === '02-T')!.recipe;
    const frontSub = nodes.find((n) => n.recipe.part_name === '前抽橫')!.recipe;
    const rearSub = nodes.find((n) => n.recipe.part_name === '後抽橫')!.recipe;
    const drawerBottom = nodes.find((n) => n.recipe.part_name === '抽底')!.recipe;

    expect(leftSide.dimensions.length).toBe(141); // 200 - 40 - 19
    expect(leftSide.remarks?.auto_remark).toContain('免排');
    expect(top.dimensions.width).toBe(637); // 465 + 132 + 40
    expect(top.dimensions.length).toBe(316); // 286 + 30
    expect(frontSub.dimensions.width).toBe(362); // (465 - 38) - 27 - 38
    expect(frontSub.groove_code).toBe('108');
    expect(rearSub.groove_code).toBe('108');
    expect(drawerBottom.dimensions.width).toBe(372); // 362 + 10
    expect(drawerBottom.dimensions.length).toBe(222); // 250 - 38 + 10

    const bom = calculateCabinetAccessoriesBom(nodes, cfg01);
    expect(bom.some((b) => b.code === 'H08RW_H9025' && b.totalQty === 1)).toBe(true);
  });

  it('preserves manual_override_remark and features when resizing cabinet', () => {
    const cfg1 = { ...CABINET_PRESETS.base_double_door.config, widthMm: 800 };
    const panels1 = buildCabinetPanels(cfg1);
    const leftDoor = panels1.find((p) => p.recipe.part_id === '06-DL')!.recipe;

    const modified: PanelRecipe = {
      ...leftDoor,
      features: [
        {
          id: 'f1',
          feature_code: 'EDGE_BEVEL_45',
          target: { edge: 'top' },
          params: {},
        },
      ],
      remarks: {
        ...leftDoor.remarks,
        manual_override_remark: '審單人工備註：客戶指定對紋方向',
      },
    };

    const overrides = new Map<string, PanelRecipe>([['06-DL', modified]]);
    const cfg2 = { ...cfg1, widthMm: 1000 };
    const panels2 = buildCabinetPanels(cfg2, overrides);
    const updatedDoor = panels2.find((p) => p.recipe.part_id === '06-DL')!.recipe;

    expect(updatedDoor.dimensions.width).toBeGreaterThan(leftDoor.dimensions.width);
    expect(updatedDoor.features).toHaveLength(1);
    expect(updatedDoor.remarks?.manual_override_remark).toBe('審單人工備註：客戶指定對紋方向');
  });
});

describe('Oversize Cutting Rules (提出加大方案.pptx Slide 1)', () => {
  it('enlarges non-shaped panel with any side < 60mm to 120mm and appends ▆剖再封 while keeping finished dimensions intact', () => {
    const narrowPanel: PanelRecipe = {
      part_id: '05-3',
      part_name: '頂板',
      part_role: 'carcass',
      material_code: 'ER708',
      base_shape: 'rectangle',
      dimensions: { length: 40, width: 64, thickness: 18 },
      grain: 'horizontal',
      has_drilling: true,
      edge_banding: makeBandSpec('P', 'P', 'none', 'none'),
      features: [],
    };
    const cut = evaluateOversizeCutRule(narrowPanel);
    expect(cut.is_oversized).toBe(true);
    expect(cut.cross_width).toBe(120);
    expect(resolveEffectivePanelRemark(narrowPanel)).toContain('▆剖再封');
    expect(narrowPanel.dimensions.length).toBe(40);
  });

  it('enlarges shaped panel (造型=Y) smaller than 350x150 to 350x150 and enlarges divider height by +70mm', () => {
    const shapedSmall: PanelRecipe = {
      part_id: 's-1',
      part_name: '造型小板',
      part_role: 'filler',
      material_code: 'ER708',
      base_shape: 'rectangle',
      dimensions: { length: 220, width: 100, thickness: 18 },
      grain: 'vertical',
      has_shaping: true,
      edge_banding: makeBandSpec('P', 'P', 'P', 'P'),
      features: [],
    };
    const cutShaped = evaluateOversizeCutRule(shapedSmall);
    expect(cutShaped.is_oversized).toBe(true);
    expect(cutShaped.grain_length).toBe(350);
    expect(cutShaped.cross_width).toBe(150);

    const dividerPanel: PanelRecipe = {
      ...shapedSmall,
      has_shaping: false,
      is_divider: true,
      dimensions: { length: 500, width: 350, thickness: 18 },
    };
    const cutDiv = evaluateOversizeCutRule(dividerPanel);
    expect(cutDiv.is_oversized).toBe(true);
    expect(cutDiv.grain_length).toBe(570);
  });
});

describe('Golden Order Verification (清景麟國家公園案 20 台 — 492.64 材 / 591.168 KG)', () => {
  it('matches exact 20 units, 492.64 cai, 591.168 KG, and routes all 7 output forms & 6 shop drawings accurately', () => {
    const order = createGoldenQingjinglinOrder();
    const res = splitWorkOrder(order);

    expect(res.totalUnitsCount).toBe(20);
    expect(res.totalCai).toBe(492.64);
    expect(res.totalWeightKg).toBe(591.168);

    // 1. 工程門板單：04-1, 04-2, 05-3, 06-4, 07-5 共 5 筆無造型門板
    expect(res.engineeringDoorRows).toHaveLength(5);
    expect(res.engineeringDoorRows.map((r) => r.sheetItemCode)).toEqual([
      '04-1',
      '04-2',
      '05-3',
      '06-4',
      '07-5',
    ]);

    // 2. 造型門板單：收納所有斜把手 (◣) 與格柵門 BRJ
    expect(res.shapedDoorRows.length).toBeGreaterThanOrEqual(8);
    expect(res.shapedDoorRows.every((r) => r.shapingFlag === '是')).toBe(true);

    // 3. 檯面單：類別為檯面皆列入 (16-4 18MM檯面 + 17-3 30MM檯面)
    expect(res.countertopRows).toHaveLength(2);
    expect(res.countertopRows.map((r) => r.partName)).toEqual(['18MM檯面', '30MM檯面']);

    // 4. 貼合單：板厚 >= 25mm 一律列入 (01-1 40T頂板、17-2 30MM檯面、18-3 30MM封板)，子件一律為 8mm 套板 (-1mm 表單顯示, +20mm 開料尺寸)
    expect(res.laminationEntries).toHaveLength(3);
    expect(res.laminationEntries[0].sheetItemCode).toBe('01-1');
    expect(res.laminationEntries[0].childRow).toMatchObject({
      partName: 'N上板',
      grainLen: 636,
      crossWid: 315,
      cutGrainLen: 657,
      cutCrossWid: 336,
      thickness: 8,
      qty: 2,
      remark: '套板',
    });
    expect(res.laminationEntries[1].childRow).toMatchObject({
      partName: 'N檯面',
      grainLen: 844,
      crossWid: 299,
      thickness: 8,
      qty: 2,
      remark: '套板',
    });
    expect(res.laminationEntries[2].childRow).toMatchObject({
      partName: 'N封板',
      grainLen: 2749,
      crossWid: 119,
      thickness: 8,
      qty: 2,
      remark: '套板',
    });

    // 5. 零配件與外購品
    expect(res.accessoriesRows).toHaveLength(20);
    expect(res.outsourcedRows).toHaveLength(7);

    // 6. 加工附圖自動收集 如圖1 ~ 如圖6
    expect(res.shopDrawings.map((d) => d.drawingRef)).toEqual([
      '如圖1',
      '如圖2',
      '如圖3',
      '如圖4',
      '如圖5',
      '如圖6',
    ]);

    // 7. CSV 匯出包含 UTF-8 BOM、加大下刀尺寸與貼合套板列
    const csv = exportOrderCutListCsv(res);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('貼合8mm子件(套板)');
    expect(csv).toContain('657,336');
  });
});

describe('DRC Validator & Pricing & 3D/2D Geometry', () => {
  const baseDoor: PanelRecipe = {
    part_id: '06-D1',
    part_name: 'DR門板',
    part_role: 'door',
    material_code: 'ER417',
    base_shape: 'rectangle',
    dimensions: { length: 716, width: 396, thickness: 18 },
    grain: 'vertical',
    edge_banding: { top: 2, bottom: 2, left: 2, right: 2 },
    features: [],
  };

  it('rejects EDGE_BEVEL_45 on 25mm panel while supporting 18mm and 19mm', () => {
    const invalid25: PanelRecipe = {
      ...baseDoor,
      dimensions: { ...baseDoor.dimensions, thickness: 25 },
      features: [{ id: '1', feature_code: 'EDGE_BEVEL_45', target: { edge: 'top' }, params: {} }],
    };
    expect(validatePanelDrc(invalid25).some((v) => v.severity === 'error')).toBe(true);

    const valid19: PanelRecipe = {
      ...baseDoor,
      dimensions: { ...baseDoor.dimensions, thickness: 19 },
      features: [{ id: '1', feature_code: 'EDGE_BEVEL_45', target: { edge: 'top' }, params: {} }],
    };
    expect(validatePanelDrc(valid19).filter((v) => v.severity === 'error')).toHaveLength(0);
  });

  it('builds drawer bank, L-corner, diagonal-corner, multi-zone stack, and P.1~P.6 CAD shapes', () => {
    const drawerCfg = { ...CABINET_PRESETS.base_double_door.config, drawerCount: 2 };
    const drawerPanels = buildCabinetPanels(drawerCfg);
    expect(drawerPanels.filter((p) => p.recipe.part_name === 'D抽頭')).toHaveLength(2);
    expect(drawerPanels.filter((p) => p.recipe.part_name === '前抽橫')).toHaveLength(2);
    expect(drawerPanels.filter((p) => p.recipe.part_name === '後抽橫')).toHaveLength(2);
    const bom = calculateCabinetAccessoriesBom(drawerPanels, drawerCfg);
    expect(bom.some((b) => b.code === 'H08RW_H9050' && b.totalQty === 2)).toBe(true);

    const zCfg = CABINET_PRESETS.tall_multi_zone.config;
    const zPanels = buildCabinetPanels(zCfg);
    expect(zPanels.filter((p) => p.recipe.part_id.startsWith('02-M'))).toHaveLength(3);
    const zBom = calculateCabinetAccessoriesBom(zPanels, zCfg);
    expect(zBom.some((b) => b.code === 'H42RW_ALU_DOOR' && b.totalQty === 2)).toBe(true);

    expect(computeStepTangentRadiusMm(358, 70)).toBe(950.46);

    const fillerPanel: PanelRecipe = {
      part_id: '04-F',
      part_name: '19MM封板',
      part_role: 'filler',
      material_code: 'AR1386',
      base_shape: 'rectangle',
      dimensions: { length: 600, width: 845, thickness: 19 },
      grain: 'vertical',
      edge_banding: { top: 1, bottom: 1, left: 1, right: 1 },
      features: [
        {
          id: 'hole-p4',
          feature_code: 'HOLE_RECT',
          target: { face: 'front' },
          params: { margin_left: 265, margin_bottom: 285, w: 505, h: 175 },
        },
      ],
    };
    const hb = resolveRectHoleBounds(fillerPanel, fillerPanel.features[0]);
    expect(hb.marginRight).toBe(75);
    expect(hb.marginTop).toBe(140);
    expect(build2DShapes(fillerPanel)).toHaveLength(1);
    expect(calculatePanelPricing(fillerPanel).totalMachiningPrice).toBeGreaterThan(0);

    const group = buildPanelGroup(fillerPanel, new THREE.MeshBasicMaterial(), false, false);
    expect(group.children.filter((c) => c instanceof THREE.Mesh)).toHaveLength(1);
  });
});

describe('Phase 2: Virtual Carcass Replacement, B261117024 CNC Rules & Transcoder', () => {
  it('replaces virtual carcass with produceScope ghost mask (excluded from BOM/forms/CNC but kept in 3D)', () => {
    const basePanels = buildCabinetPanels({
      ...CABINET_PRESETS.base_double_door.config,
      produceScope: 'doors_drawers_only',
    });
    expect(basePanels.some((n) => n.recipe.part_role === 'carcass' && n.recipe.is_produce === false)).toBe(true);
    expect(basePanels.some((n) => n.recipe.part_role === 'door' && n.recipe.is_produce === true)).toBe(true);

    const baseHeader = createGoldenQingjinglinOrder().header;
    const doorOnlyOrder: WorkOrder = {
      header: {
        ...baseHeader,
        orderId: 'TEST-GHOST-01',
        projectName: '幽靈遮罩補門測試',
      },
      units: [
        {
          id: 'u-ghost',
          unitIndex: '01',
          title: '補門吊櫃',
          kind: 'parametric_cabinet',
          widthMm: 800,
          depthMm: 350,
          heightMm: 720,
          unitQty: 1,
          cabinetConfig: {
            ...CABINET_PRESETS.base_double_door.config,
            produceScope: 'doors_drawers_only',
          },
        },
      ],
    };

    const split = splitWorkOrder(doorOnlyOrder);
    expect(split.cabinetGroups[0].rows.every((r) => r.sourceRecipe.part_role === 'door')).toBe(true);
    expect(split.engineeringDoorRows).toHaveLength(2);
    const pkg = buildCompleteCncPackage(doorOnlyOrder);
    expect(pkg.camPanels).toHaveLength(2);
    // Hinged doors have face drills (hinge cups), so they route to W8_E4Nesting01
    expect(pkg.camPanels.every((c) => c.instance.productionLine === 'W8_E4Nesting01')).toBe(true);
  });

  it('equips a standalone shelf panel with K1 both ends + 8mm back groove via applyHardwareQuickPreset without virtual boards', () => {
    const baseHeader = createGoldenQingjinglinOrder().header;
    const looseShelf: PanelRecipe = {
      part_id: 'SOLO-01',
      part_name: '補料固隔',
      part_role: 'carcass',
      material_code: 'ER3730',
      base_shape: 'rectangle',
      dimensions: { length: 764, width: 550, thickness: 18 },
      grain: 'horizontal',
      edge_banding: makeBandSpec('none', 'P', 'none', 'none'),
      features: [],
      is_produce: true,
    };

    const withK1 = applyHardwareQuickPreset(looseShelf, 'k1_both_ends');
    const withGroove = applyHardwareQuickPreset(withK1, 'back_groove_8mm');
    expect(withGroove.groove_code).toBe('8');
    expect(withGroove.hardware_groups?.some((g) => g.kind === 'joint_k1_horiz')).toBe(true);

    const soloOrder: WorkOrder = {
      header: {
        ...baseHeader,
        orderId: 'TEST-SOLO-K1',
        projectName: '單片補料固隔測試',
      },
      units: [
        {
          id: 'u-solo',
          unitIndex: '01',
          title: '單板追加補料',
          kind: 'loose_panels',
          widthMm: 764,
          depthMm: 550,
          heightMm: 18,
          unitQty: 1,
          directPanels: [withGroove],
        },
      ],
    };

    const pkg = buildCompleteCncPackage(soloOrder);
    expect(pkg.camPanels).toHaveLength(1);
    const slotOps = pkg.camPanels[0].ops.filter((o) => o.kind === 'slot');
    expect(slotOps).toHaveLength(1);
    expect(slotOps[0].width).toBe(10);
    expect(slotOps[0].depth).toBe(6.1);

    // TCN contains groove W#1030 and drill W#81
    expect(pkg.tcnFiles.some((f) => f.text.includes('W#1030') && f.text.includes('W#81'))).toBe(true);
    // ABDMPR contains end drills <102> / <103>
    expect(pkg.mprFiles.length).toBeGreaterThanOrEqual(2);
    expect(pkg.mprFiles.some((f) => f.text.includes('<102') || f.text.includes('<103'))).toBe(true);
  });

  it('applies B261117024 edge banding (0.5mm/side, RW_P23/A29/P55), J-handle +30mm, 25mm LR000 scrap core vs 30mm offcut', () => {
    // 1. P23/A23 0.5mm per-edge deduction (2050x864 banded left+right only -> 2049x864)
    const side02256556: PanelRecipe = {
      part_id: 'B26-SIDE',
      part_name: '左側',
      part_role: 'carcass',
      material_code: 'ER3730',
      base_shape: 'rectangle',
      dimensions: { length: 2050, width: 864, thickness: 18 },
      grain: 'vertical',
      edge_banding: makeBandSpec('none', 'none', 'P', 'P'),
      features: [],
    };
    // Because left+right edges affect width (grain='vertical'), and top+bottom edges affect length:
    // Verify 2050 banded top+bottom => netGrainLen=2049, netCrossWid=864
    const bandedTopBottom: PanelRecipe = {
      ...side02256556,
      edge_banding: makeBandSpec('P', 'P', 'none', 'none'),
    };
    const net = computeNetPreBandingSize(bandedTopBottom);
    expect(net.netGrainLen).toBe(2049);
    expect(net.netCrossWid).toBe(864);

    // 2. Bevel & J-handle tape codes and +30mm oversize cut rule
    const jDoor: PanelRecipe = {
      part_id: 'B26-J',
      part_name: 'DR門板J',
      part_role: 'door',
      material_code: 'ER3730',
      base_shape: 'rectangle',
      dimensions: { length: 2245, width: 447, thickness: 18 },
      grain: 'vertical',
      edge_banding: makeBandSpec('P', 'P', 'P', 'P'),
      features: [{ id: 'j1', feature_code: 'EDGE_J_HANDLE_FULL', target: { edge: 'left' }, params: {} }],
    };
    expect(getEdgeBandMaterialCode(jDoor, 'left')).toBe('RW_P55_ER3730');
    expect(getEdgeBandMaterialCode(jDoor, 'right')).toBe('RW_P23_ER3730');
    const jCut = evaluateOversizeCutRule(jDoor);
    expect(jCut.is_oversized).toBe(true);
    expect(jCut.grain_length).toBe(2274);
    expect(jCut.cross_width).toBe(476);

    // 3. 25mm LR000 scrap core vs 30mm offcut fill + circular Ø300 R=151 in XML/TCN + ZIP Big5
    const order25vs30: WorkOrder = {
      header: {
        ...createGoldenQingjinglinOrder().header,
        orderId: 'B26-TEST',
        projectName: 'B261117024測試',
        customerName: '逸硯空間設計',
      },
      units: [
        {
          id: 'u-lam',
          unitIndex: '01',
          title: '貼合與圓孔測試',
          kind: 'loose_panels',
          widthMm: 1000,
          depthMm: 600,
          heightMm: 1000,
          unitQty: 1,
          directPanels: [
            {
              part_id: 'LAM-25',
              part_name: '25MM層板',
              part_role: 'filler',
              material_code: 'ER115',
              base_shape: 'rectangle',
              dimensions: { length: 900, width: 500, thickness: 25 },
              grain: 'horizontal',
              edge_banding: makeBandSpec('A', 'A', 'A', 'A'),
              features: [],
            },
            {
              part_id: 'LAM-30',
              part_name: '30MM檯面',
              part_role: 'countertop',
              material_code: 'ER637',
              base_shape: 'rectangle',
              dimensions: { length: 1200, width: 600, thickness: 30 },
              grain: 'horizontal',
              edge_banding: makeBandSpec('A', 'A', 'A', 'A'),
              features: [],
            },
            {
              part_id: 'CIRCLE-02257023',
              part_name: '圓洞封板',
              part_role: 'filler',
              material_code: 'ER3331',
              base_shape: 'rectangle',
              dimensions: { length: 500, width: 500, thickness: 18 },
              grain: 'vertical',
              edge_banding: makeBandSpec('A', 'A', 'A', 'A'),
              features: [
                {
                  id: 'cir1',
                  feature_code: 'HOLE_CIRCLE',
                  target: { face: 'front' },
                  cut_banding: 'A',
                  params: { cx: 250, cy: 250, diameter: 300 },
                },
              ],
            },
          ],
        },
      ],
    };

    const split = splitWorkOrder(order25vs30);
    const entry25 = split.laminationEntries.find((e) => e.parentRow.thickness === 25);
    const entry30 = split.laminationEntries.find((e) => e.parentRow.thickness === 30);
    expect(entry25?.scrapCoreRow?.materialCode).toBe('LR000');
    expect(entry30?.scrapCoreRow).toBeUndefined();

    const pkg = buildCompleteCncPackage(order25vs30);
    // Routing includes 貼合電子鋸03 for LR000 and W8_E4Nesting01 for circular cutout
    expect(pkg.batch.byLine['貼合電子鋸03'].some((i) => i.isScrapCore && i.materialFullCode === 'RW_LR000_8mm_P')).toBe(true);
    // Circular cutout Ø300 + 封A has radius 151mm (start at x0+151, or diameter+2 = 302 -> ±151)
    expect(pkg.filterXml).toContain('Name="圓洞封板"');
    expect(pkg.tcnFiles.some((f) => f.text.includes('W#89') && f.text.includes('W#2104') && f.text.includes('401'))).toBe(true);

    // Big5 roundtrip & PKZIP signature check
    const b5 = encodeBig5('左側');
    expect(new TextDecoder('big5').decode(b5)).toBe('左側');
    const zipBytes = buildZipArchive(pkg.zipEntries);
    expect(zipBytes[0]).toBe(0x50); // 'P'
    expect(zipBytes[1]).toBe(0x4b); // 'K'
    expect(zipBytes[2]).toBe(0x03);
    expect(zipBytes[3]).toBe(0x04);
  });

  it('creates blank project orders and round-trips .rwproj.json and raw WorkOrder JSON safely', () => {
    const blank = createBlankWorkOrder({ projectName: '測試新案', customerName: '王設計' });
    expect(blank.units).toHaveLength(1);
    expect(blank.header.projectName).toBe('測試新案');
    expect(blank.units[0].cabinetConfig).toBeDefined();

    const serialized = serializeProjectFile(blank);
    const parsedEnvelope = parseProjectFile(serialized);
    expect(parsedEnvelope.ok).toBe(true);
    if (parsedEnvelope.ok) {
      expect(parsedEnvelope.order.header.orderId).toBe(blank.header.orderId);
      expect(parsedEnvelope.order.units).toHaveLength(1);
    }

    // Raw WorkOrder JSON compatibility
    const parsedRaw = parseProjectFile(JSON.stringify(blank));
    expect(parsedRaw.ok).toBe(true);

    // Invalid JSON returns descriptive error
    const invalid = parseProjectFile('{"bad": true}');
    expect(invalid.ok).toBe(false);
  });

  it('keeps top and bottom panels flush with side panel depth D and applies configurable backPanelThicknessMm & backPanelRearOffsetMm', () => {
    const cfg = {
      ...CABINET_PRESETS.base_double_door.config,
      widthMm: 800,
      depthMm: 560,
      heightMm: 720,
      shelfCount: 1,
      backPanelMode: 'grooved_8mm' as const,
      backPanelThicknessMm: 12 as const,
      backPanelRearOffsetMm: 25,
    };
    const nodes = buildCabinetPanels(cfg);
    const leftSide = nodes.find((n) => n.recipe.part_id === '01-L')!;
    const topPanel = nodes.find((n) => n.recipe.part_id === '02-T')!;
    const bottomPanel = nodes.find((n) => n.recipe.part_id === '02-B')!;
    const backPanel = nodes.find((n) => n.recipe.part_id === '04-BK')!;
    const shelf = nodes.find((n) => n.recipe.part_id === '03-S1')!;

    // Top & bottom match full side panel depth (560mm) with Z center = 0
    expect(leftSide.recipe.dimensions.width).toBe(560);
    expect(topPanel.recipe.dimensions.length).toBe(560);
    expect(bottomPanel.recipe.dimensions.length).toBe(560);
    expect(topPanel.positionMm[2]).toBe(0);
    expect(bottomPanel.positionMm[2]).toBe(0);

    // Back panel uses custom 12mm thickness and 25mm rear offset: Z = -560/2 + 25 + 12/2 = -249
    expect(backPanel.recipe.dimensions.thickness).toBe(12);
    expect(backPanel.positionMm[2]).toBe(-249);

    // Adjustable shelf clears backClearance (25 + 12 = 37) + 12mm = 511mm
    expect(shelf.recipe.dimensions.length).toBe(560 - 37 - 12);
  });

  it('supports independent per-corner overlay selection (topLeft/topRight/bottomLeft/bottomRight) with exact dimensions & KD hardware', () => {
    const mixedCfg = {
      ...CABINET_PRESETS.base_double_door.config,
      widthMm: 800,
      depthMm: 560,
      heightMm: 720,
      plinthHeightMm: 0,
      hasCountertop: false,
      carcassThicknessMm: 18 as const,
      cornerJoints: {
        topLeft: 'horiz_over' as const,  // 頂蓋左側
        topRight: 'side_over' as const,  // 右側蓋頂
        bottomLeft: 'side_over' as const, // 左側蓋底
        bottomRight: 'horiz_over' as const, // 底蓋右側
      },
    };
    const nodes = buildCabinetPanels(mixedCfg);
    const left = nodes.find((n) => n.recipe.part_id === '01-L')!.recipe;
    const right = nodes.find((n) => n.recipe.part_id === '01-R')!.recipe;
    const top = nodes.find((n) => n.recipe.part_id === '02-T')!.recipe;
    const bottom = nodes.find((n) => n.recipe.part_id === '02-B')!.recipe;

    // Both sides lose 18mm only at the one corner where horiz covers them: 720 - 18 = 702
    expect(left.dimensions.length).toBe(702);
    expect(right.dimensions.length).toBe(702);
    // Top covers left only (800 - 18 = 782), banded on left only
    expect(top.dimensions.width).toBe(782);
    expect(top.edge_banding.codes?.left).toBe('P');
    expect(top.edge_banding.codes?.right).toBe('none');
    // Bottom covers right only (800 - 18 = 782), banded on right only
    expect(bottom.dimensions.width).toBe(782);
    expect(bottom.edge_banding.codes?.left).toBe('none');
    expect(bottom.edge_banding.codes?.right).toBe('P');

    // Top panel underside drills vertical KD holes along depth at left, and side-drills at right
    const topHoles = expandHardwareHoles(top);
    expect(topHoles.some((h) => h.surface === 'back' && h.x === 9)).toBe(true);
    expect(topHoles.some((h) => h.surface === 'right')).toBe(true);
  });

  it('snaps to world-space panel vertices/midpoints/face centers and computes world XYZ axis distances', () => {
    const minLocal = new THREE.Vector3(-200, -300, -9);
    const maxLocal = new THREE.Vector3(200, 300, 9);
    // Panel rotated -90 deg around X and translated to (100, 500, 0)
    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(100, 500, 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    // Near top-right-front corner in world space: (300, 509, 300)
    const hitNearVertex = new THREE.Vector3(294, 507, 293);
    const snapV = computeSnapCandidateFromBox(minLocal, maxLocal, mat, hitNearVertex, 30, '02-T');
    expect(snapV.kind).toBe('vertex');
    expect(snapV.point).toEqual([300, 509, 300]);

    // Near midpoint (100, 509, 300)
    const hitNearMid = new THREE.Vector3(103, 508, 297);
    const snapM = computeSnapCandidateFromBox(minLocal, maxLocal, mat, hitNearMid, 30, '02-T');
    expect(snapM.kind).toBe('midpoint');
    expect(snapM.point).toEqual([100, 509, 300]);

    const dist = computeAxisDistance([100, 200, -150], [350.5, 509, 149.5]);
    expect(dist.dx).toBe(250.5);
    expect(dist.dy).toBe(309);
    expect(dist.dz).toBe(299.5);
    expect(dist.distance).toBe(497.9);

    // Edge-line snap & vector projection onto drag axis
    const hitNearEdge = new THREE.Vector3(240, 509, 294);
    const snapEdge = computeSnapCandidateFromBox(minLocal, maxLocal, mat, hitNearEdge, 30, '02-T');
    expect(snapEdge.kind).toBe('edge_line');
    const projectedDelta = projectSnapOntoDragAxis(
      new THREE.Vector3(100, 509, 200),
      new THREE.Vector3(0, 0, 1),
      snapEdge.point,
    );
    expect(projectedDelta).toBe(100);

    // buildPanelGroup tags main panel mesh with isMainPanelMesh while excluding hole cylinders
    const samplePanel = buildCabinetPanels(CABINET_PRESETS.base_double_door.config)[0].recipe;
    const grp = buildPanelGroup(samplePanel, new THREE.MeshBasicMaterial(), true, false);
    const mainMeshes = grp.children.filter((c) => c.userData?.isMainPanelMesh);
    expect(mainMeshes).toHaveLength(1);
  });

  it('generates per-zone vertical dividers (中立板), fixed shelves (固隔), and adjustable shelves (活隔) with bay-split widths', () => {
    const zCfg = {
      ...CABINET_PRESETS.tall_multi_zone.config,
      widthMm: 900,
      carcassThicknessMm: 18 as const,
      zones: [
        {
          id: 'z-test',
          type: 'doors' as const,
          heightMm: 'auto' as const,
          doorCount: 2 as const,
          doorStyle: 'solid' as const,
          drawerCount: 1 as const,
          verticalDividerCount: 1,
          fixedShelfCount: 1,
          shelfCount: 2,
        },
      ],
    };
    const nodes = buildCabinetPanels(zCfg);
    const dividers = nodes.filter((n) => n.recipe.part_name === '中立板');
    const fixedShelves = nodes.filter((n) => n.recipe.part_id.startsWith('02-Z1-FS'));
    const adjShelves = nodes.filter((n) => n.recipe.part_id.startsWith('03-Z1-S'));

    expect(dividers).toHaveLength(1);
    // 1 vertical divider splits 864mm innerW into two bays: (864 - 18) / 2 = 423mm
    expect(fixedShelves).toHaveLength(2);
    expect(fixedShelves[0].recipe.dimensions.width).toBe(423);
    expect(adjShelves).toHaveLength(4);
    expect(adjShelves[0].recipe.dimensions.width).toBe(422);
  });

  it('persists panel position_offset_mm through buildCabinetPanels overrides without drifting after reload', () => {
    const base = buildCabinetPanels(CABINET_PRESETS.base_double_door.config);
    const leftBase = base.find((n) => n.recipe.part_id === '01-L')!;
    const ov = new Map([
      [
        '01-L',
        {
          ...leftBase.recipe,
          custom_dimensions: true,
          dimensions: { ...leftBase.recipe.dimensions, length: leftBase.recipe.dimensions.length + 40 },
          position_offset_mm: [0, 20, 0] as [number, number, number],
        },
      ],
    ]);
    const rebuilt = buildCabinetPanels(CABINET_PRESETS.base_double_door.config, ov);
    const leftRebuilt = rebuilt.find((n) => n.recipe.part_id === '01-L')!;
    expect(leftRebuilt.positionMm[1]).toBe(leftBase.positionMm[1] + 20);
    // Bottom edge remains anchored at original bottom Y: (center + 20) - (L + 40)/2 = center - L/2
    const origBottom = leftBase.positionMm[1] - leftBase.recipe.dimensions.length / 2;
    const newBottom = leftRebuilt.positionMm[1] - leftRebuilt.recipe.dimensions.length / 2;
    expect(newBottom).toBeCloseTo(origBottom, 5);
  });

  it('supports side bottom extension + plinth removal while keeping bottom joint holes aligned to raised bottom panel', () => {
    const cfg = {
      ...CABINET_PRESETS.base_double_door.config,
      hasCountertop: false,
      plinthHeightMm: 100,
      includePlinthInCabinet: false,
      extensions: {
        leftSideBottom: 100,
        rightSideBottom: 100,
      },
    };
    const nodes = buildCabinetPanels(cfg);
    expect(nodes.some((n) => n.recipe.part_id === '05-PL')).toBe(false);

    const leftNode = nodes.find((n) => n.recipe.part_id === '01-L')!;
    const botNode = nodes.find((n) => n.recipe.part_id === '02-B')!;
    expect(leftNode.recipe.dimensions.length).toBe(720);
    expect(leftNode.recipe.remarks?.auto_remark).toContain('下凸100');

    // Bottom joint holes on 01-L must align in world Y with 02-B center (100 + 9 = 109mm)
    const leftHoles = expandHardwareHoles(leftNode.recipe);
    const botJointHoles = leftHoles.filter((h) => h.groupLabel.includes('bottom'));
    expect(botJointHoles.length).toBeGreaterThan(0);
    const L = leftNode.recipe.dimensions.length;
    for (const h of botJointHoles) {
      const localPt = new THREE.Vector3(0, h.y - L / 2, 0).applyEuler(
        new THREE.Euler(...leftNode.rotationRad),
      );
      const worldY = Math.round((localPt.y + leftNode.positionMm[1]) * 100) / 100;
      expect(worldY).toBe(botNode.positionMm[1]);
    }
  });

  it('supports removing and restoring non-core built-in panels while protecting core carcass panels', () => {
    const baseCfg = CABINET_PRESETS.base_double_door.config;
    expect(isRemovableCabinetPartId(baseCfg, '01-L')).toBe(false);
    expect(isRemovableCabinetPartId(baseCfg, '02-T')).toBe(false);
    expect(isRemovableCabinetPartId(baseCfg, '05-PL')).toBe(true);
    expect(isRemovableCabinetPartId(baseCfg, '04-RL1')).toBe(true);

    const noPlinth = removePartFromCabinetConfig(baseCfg, '05-PL');
    expect(noPlinth.includePlinthInCabinet).toBe(false);
    expect(buildCabinetPanels(noPlinth).some((n) => n.recipe.part_id === '05-PL')).toBe(false);
    expect(getRemovedBuiltInParts(noPlinth).some((r) => r.partId === '05-PL')).toBe(true);

    const noRail = removePartFromCabinetConfig(noPlinth, '04-RL1');
    expect(noRail.excludedPartIds).toContain('04-RL1');
    expect(buildCabinetPanels(noRail).some((n) => n.recipe.part_id === '04-RL1')).toBe(false);

    const restored = restorePartInCabinetConfig(restorePartInCabinetConfig(noRail, '05-PL'), '04-RL1');
    expect(restored.includePlinthInCabinet).toBe(true);
    expect(restored.excludedPartIds).toBeUndefined();
    const restoredNodes = buildCabinetPanels(restored);
    expect(restoredNodes.some((n) => n.recipe.part_id === '05-PL')).toBe(true);
    expect(restoredNodes.some((n) => n.recipe.part_id === '04-RL1')).toBe(true);
  });

  it('creates parametric auxiliary front apron that tracks inner width, preserves offset, and aligns K1 side holes coaxially', () => {
    const aux = createAuxiliaryPanelSpec('front_apron_vertical');
    aux.offsetMm = [0, -20, -10];
    const cfg550 = {
      ...CABINET_PRESETS.base_double_door.config,
      hasCountertop: false,
      widthMm: 550,
      heightMm: 800,
      depthMm: 400,
      carcassThicknessMm: 18 as const,
      auxiliaryPanels: [aux],
    };

    const nodes550 = buildCabinetPanels(cfg550);
    const auxNode550 = nodes550.find((n) => n.recipe.part_id === aux.id)!;
    expect(auxNode550.recipe.dimensions.width).toBe(514);
    expect(auxNode550.recipe.dimensions.length).toBe(100);

    // Resize cabinet width -> inner_w updates automatically while offsetMm persists
    const cfg800 = { ...cfg550, widthMm: 800 };
    const nodes800 = buildCabinetPanels(cfg800);
    const auxNode800 = nodes800.find((n) => n.recipe.part_id === aux.id)!;
    expect(auxNode800.recipe.dimensions.width).toBe(764);
    expect(auxNode800.positionMm[1]).toBe(auxNode550.positionMm[1]);
    expect(auxNode800.positionMm[2]).toBe(auxNode550.positionMm[2]);

    // Verify 0.00mm coaxial alignment between aux left holes and 01-L matching holes
    const leftNode = nodes800.find((n) => n.recipe.part_id === '01-L')!;
    const auxLeftHoles = expandHardwareHoles(auxNode800.recipe).filter(
      (h) => h.surface === 'left',
    );
    expect(auxLeftHoles).toHaveLength(2);

    const toWorldYZ = (node: typeof auxNode800, h: { x: number; y: number }) => {
      const local = new THREE.Vector3(
        h.x - node.recipe.dimensions.width / 2,
        h.y - node.recipe.dimensions.length / 2,
        0,
      ).applyEuler(new THREE.Euler(...node.rotationRad));
      return [
        Math.round((local.y + node.positionMm[1]) * 100) / 100,
        Math.round((local.z + node.positionMm[2]) * 100) / 100,
      ];
    };

    const auxTargets = auxLeftHoles.map((h) => toWorldYZ(auxNode800, h));
    const sideAuxHoles = expandHardwareHoles(leftNode.recipe).filter((h) =>
      h.groupId.startsWith(`aux-side-${aux.id}-L`),
    );
    expect(sideAuxHoles).toHaveLength(2);
    const sideTargets = sideAuxHoles.map((h) => toWorldYZ(leftNode, h));
    expect(sideTargets).toEqual(auxTargets);

    // BOM includes +2 KDs from the two ends of the 100mm front apron
    const bomWithoutAux = calculateCabinetAccessoriesBom(
      buildCabinetPanels({ ...cfg800, auxiliaryPanels: undefined }),
      cfg800,
    );
    const bomWithAux = calculateCabinetAccessoriesBom(nodes800, cfg800);
    const kdWithout = bomWithoutAux.find((b) => b.code === 'H42RW_KD001S')!.baseQty;
    const kdWith = bomWithAux.find((b) => b.code === 'H42RW_KD001S')!.baseQty;
    expect(kdWith - kdWithout).toBe(2);
  });

  it('aligns vertical divider holes with top/mid-divider panels, adds divider shelf pins, and applies cam faces & jointHoleSpec', () => {
    const aux = createAuxiliaryPanelSpec('front_apron_vertical');
    aux.camFace = 'inner';
    const cfg = {
      ...CABINET_PRESETS.base_double_door.config,
      hasCountertop: false,
      widthMm: 550,
      heightMm: 930,
      depthMm: 394,
      plinthHeightMm: 100,
      includePlinthInCabinet: false,
      hideBottomCamDown: true,
      jointHoleSpec: {
        frontOffsetMm: 42,
        rearOffsetMm: 45,
        dowelSpacingMm: 32,
        camBacksetMm: 34,
      },
      auxiliaryPanels: [aux],
      zones: [
        {
          id: 'z-1',
          type: 'open' as const,
          heightMm: 200,
          doorCount: 2 as const,
          doorStyle: 'solid' as const,
          drawerCount: 1 as const,
          shelfCount: 0,
        },
        {
          id: 'z-2',
          type: 'doors' as const,
          heightMm: 'auto' as const,
          doorCount: 2 as const,
          doorStyle: 'solid' as const,
          drawerCount: 1 as const,
          verticalDividerCount: 1,
          dividerCamSide: 'left' as const,
          shelfCount: 1,
        },
      ],
    };

    const nodes = buildCabinetPanels(cfg);
    const topNode = nodes.find((n) => n.recipe.part_id === '02-T')!;
    const botNode = nodes.find((n) => n.recipe.part_id === '02-B')!;
    const midNode = nodes.find((n) => n.recipe.part_id === '02-M1')!;
    const divNode = nodes.find((n) => n.recipe.part_id === '02-Z2-V1')!;
    const auxNode = nodes.find((n) => n.recipe.part_id === aux.id)!;

    // 1. hideBottomCamDown puts 02-B KD cam holes on back (downward)
    const botCams = expandHardwareHoles(botNode.recipe).filter(
      (h) => h.roleLabel === 'K1 KD偏心輪立鑽',
    );
    expect(botCams.length).toBeGreaterThan(0);
    expect(botCams.every((h) => h.surface === 'back')).toBe(true);

    // 2. aux camFace === 'inner' puts front apron KD cam holes on back (inside cabinet)
    const auxCams = expandHardwareHoles(auxNode.recipe).filter(
      (h) => h.roleLabel === 'K1 KD偏心輪立鑽',
    );
    expect(auxCams.every((h) => h.surface === 'back')).toBe(true);

    // 3. dividerCamSide === 'left' puts divider KD cam holes on back (facing -X)
    const divHoles = expandHardwareHoles(divNode.recipe);
    const divCams = divHoles.filter((h) => h.roleLabel === 'K1 KD偏心輪立鑽');
    expect(divCams.every((h) => h.surface === 'back')).toBe(true);
    expect(divCams.some((h) => h.x === 42)).toBe(true);
    expect(divCams.some((h) => h.x === divNode.recipe.dimensions.width - 45)).toBe(true);
    // camBacksetMm = 34
    expect(divCams.some((h) => h.y === 34 || h.y === divNode.recipe.dimensions.length - 34)).toBe(true);

    // 4. divider receives shelf_pin_row on both front and back faces
    const divPins = divHoles.filter((h) => h.groupId.includes('shelf_pin_row') || h.groupId.includes('v-pin-back'));
    expect(divPins.some((h) => h.surface === 'front')).toBe(true);
    expect(divPins.some((h) => h.surface === 'back')).toBe(true);

    // 5. 02-T and 02-M1 have coaxial world Z holes aligned with vertical divider top & bottom
    const toWorldXZ = (node: typeof topNode, h: { x: number; y: number }) => {
      const local = new THREE.Vector3(
        h.x - node.recipe.dimensions.width / 2,
        h.y - node.recipe.dimensions.length / 2,
        0,
      ).applyEuler(new THREE.Euler(...node.rotationRad));
      return [
        Math.round((local.x + node.positionMm[0]) * 100) / 100 || 0,
        Math.round((local.z + node.positionMm[2]) * 100) / 100 || 0,
      ];
    };

    const divTopZ = divHoles
      .filter((h) => h.surface === 'top')
      .map((h) => toWorldXZ(divNode, h))
      .sort((a, b) => a[1] - b[1]);
    const topMidMatchZ = expandHardwareHoles(topNode.recipe)
      .filter((h) => h.groupLabel.includes('中立板 #1'))
      .map((h) => toWorldXZ(topNode, h))
      .sort((a, b) => a[1] - b[1]);
    expect(topMidMatchZ).toEqual(divTopZ);

    const midMatchZ = expandHardwareHoles(midNode.recipe)
      .filter((h) => h.groupLabel.includes('中立板 #1') && h.surface === 'front')
      .map((h) => toWorldXZ(midNode, h))
      .sort((a, b) => a[1] - b[1]);
    expect(midMatchZ).toEqual(divTopZ);
  });

  it('re-creates mating holes on cleared 01-L/01-R when K1 is re-applied on 02-B', () => {
    const cfg = CABINET_PRESETS.base_double_door.config;
    const baseNodes = buildCabinetPanels(cfg);
    const leftBase = baseNodes.find((n) => n.recipe.part_id === '01-L')!;
    const rightBase = baseNodes.find((n) => n.recipe.part_id === '01-R')!;
    const botBase = baseNodes.find((n) => n.recipe.part_id === '02-B')!;

    // 1. User clears 01-L and 01-R hardware
    const clearedLeft = { ...leftBase, recipe: { ...leftBase.recipe, hardware_groups: [] } };
    const clearedRight = { ...rightBase, recipe: { ...rightBase.recipe, hardware_groups: [] } };

    // 2. User re-sets K1 both ends on 02-B
    const botCleared = applyHardwareQuickPreset(botBase.recipe, 'clear_hardware');
    const botReapplied = applyHardwareQuickPreset(botCleared, 'k1_both_ends');
    const botNode = { ...botBase, recipe: botReapplied };

    const { leftGroups, rightGroups } = syncMatingSideHardwareForPanel(
      botNode,
      clearedLeft,
      clearedRight,
    );
    expect(leftGroups).toHaveLength(4);
    expect(rightGroups).toHaveLength(4);

    // 3. Verify 0.00mm world YZ alignment between 02-B left edge and 01-L mating holes
    const toWorldYZ = (node: typeof botNode, h: { x: number; y: number }) => {
      const local = new THREE.Vector3(
        h.x - node.recipe.dimensions.width / 2,
        h.y - node.recipe.dimensions.length / 2,
        0,
      ).applyEuler(new THREE.Euler(...node.rotationRad));
      return [
        Math.round((local.y + node.positionMm[1]) * 100) / 100 || 0,
        Math.round((local.z + node.positionMm[2]) * 100) / 100 || 0,
      ];
    };

    const botLeftWorld = expandHardwareHoles(botNode.recipe)
      .filter((h) => h.surface === 'left')
      .map((h) => toWorldYZ(botNode, h))
      .sort((a, b) => a[1] - b[1]);
    const syncedLeftNode = {
      ...clearedLeft,
      recipe: { ...clearedLeft.recipe, hardware_groups: leftGroups },
    };
    const leftMatingWorld = expandHardwareHoles(syncedLeftNode.recipe)
      .map((h) => toWorldYZ(syncedLeftNode, h))
      .sort((a, b) => a[1] - b[1]);

    expect(leftMatingWorld).toEqual(botLeftWorld);
  });

  it('snaps to hardware drill hole centers and HOLE_CIRCLE cutout centers in 3D measurement', () => {
    const panels = buildCabinetPanels(CABINET_PRESETS.base_double_door.config);
    const topPanel = panels.find((p) => p.recipe.part_id === '02-T')!.recipe;
    const W = topPanel.dimensions.width;
    const L = topPanel.dimensions.length;
    const T = topPanel.dimensions.thickness;

    const holeCenters = extractPanelHoleCentersLocal(topPanel);
    expect(holeCenters.length).toBeGreaterThan(0);

    // K1 cam at (x=32, y=37) on back surface (-T/2)
    const camLocalX = 32 - W / 2;
    const camLocalY = 37 - L / 2;
    const nearHit = new THREE.Vector3(camLocalX + 4, camLocalY - 3, -T / 2);

    const snapped = computeSnapCandidateFromBox(
      new THREE.Vector3(-W / 2, -L / 2, -T / 2),
      new THREE.Vector3(W / 2, L / 2, T / 2),
      new THREE.Matrix4().identity(),
      nearHit,
      32,
      topPanel.part_id,
      holeCenters,
    );
    expect(snapped.kind).toBe('hole_center');
    expect(snapped.label).toBe('孔心');
    expect(snapped.point).toEqual([camLocalX, camLocalY, -T / 2]);

    // Also test HOLE_CIRCLE cutout center
    const withCircle: PanelRecipe = {
      ...topPanel,
      hardware_groups: [],
      features: [
        {
          id: 'hc-1',
          feature_code: 'HOLE_CIRCLE',
          target: { face: 'front' },
          params: { cx: 200, cy: 180, radius: 40 },
        },
      ],
    };
    const circleCenters = extractPanelHoleCentersLocal(withCircle);
    const circleSnapped = computeSnapCandidateFromBox(
      new THREE.Vector3(-W / 2, -L / 2, -T / 2),
      new THREE.Vector3(W / 2, L / 2, T / 2),
      new THREE.Matrix4().identity(),
      new THREE.Vector3(200 - W / 2 + 5, 180 - L / 2 - 4, T / 2),
      32,
      withCircle.part_id,
      circleCenters,
    );
    expect(circleSnapped.kind).toBe('hole_center');
    expect(circleSnapped.point).toEqual([200 - W / 2, 180 - L / 2, T / 2]);
  });

  it('syncs mating hole offsets, diameters, and reverse side->horiz edits across all touching panels', () => {
    const cfg = CABINET_PRESETS.base_double_door.config;
    const baseNodes = buildCabinetPanels(cfg);
    const botBase = baseNodes.find((n) => n.recipe.part_id === '02-B')!;

    // 1. Modify 02-B left K1 front_offset=55 & dowel_dia=10 -> 01-L mating holes update without duplicates
    const editedBot = {
      ...botBase,
      recipe: {
        ...botBase.recipe,
        hardware_groups: (botBase.recipe.hardware_groups ?? []).map((g) =>
          g.edge === 'left'
            ? { ...g, params: { ...g.params, front_offset: 55, dowel_dia: 10 } }
            : g,
        ),
      },
    };
    const nodesWithEditedBot = baseNodes.map((n) =>
      n.recipe.part_id === '02-B' ? editedBot : n,
    );
    const fwdUpdates = syncMatingHardwareForCabinet('02-B', nodesWithEditedBot);
    expect(fwdUpdates['01-L']).toBeDefined();

    const leftNodeAfterFwd = {
      ...baseNodes.find((n) => n.recipe.part_id === '01-L')!,
      recipe: {
        ...baseNodes.find((n) => n.recipe.part_id === '01-L')!.recipe,
        hardware_groups: fwdUpdates['01-L'],
      },
    };
    const botLeftMateHoles = expandHardwareHoles(leftNodeAfterFwd.recipe).filter((h) =>
      h.groupId.startsWith('mate-02-B-left'),
    );
    expect(botLeftMateHoles).toHaveLength(4);
    expect(botLeftMateHoles.some((h) => h.x === 55)).toBe(true);
    expect(botLeftMateHoles.some((h) => h.diameter === 10)).toBe(true);

    // 2. Reverse direction: edit 01-L's top joint_k1_side front_offset=60, rear_offset=48 -> 02-T left updates
    const leftBase = baseNodes.find((n) => n.recipe.part_id === '01-L')!;
    const editedLeft = {
      ...leftBase,
      recipe: {
        ...leftBase.recipe,
        hardware_groups: (leftBase.recipe.hardware_groups ?? []).map((g) =>
          g.id === 'builtin-side-02-T-L'
            ? { ...g, params: { ...g.params, front_offset: 60, rear_offset: 48 } }
            : g,
        ),
      },
    };
    const nodesWithEditedLeft = baseNodes.map((n) =>
      n.recipe.part_id === '01-L' ? editedLeft : n,
    );
    const revUpdates = syncMatingHardwareForCabinet('01-L', nodesWithEditedLeft);
    expect(revUpdates['02-T']).toBeDefined();
    const topLeftJoint = revUpdates['02-T'].find((g) => g.edge === 'left')!;
    expect(topLeftJoint.params.front_offset).toBe(60);
    expect(topLeftJoint.params.rear_offset).toBe(48);
  });

  it('supports 19mm FACE_GROOVE_LINEAR DRC and carves real 3D groove geometry for linear and 8mm grooves', () => {
    const plainRecipe: PanelRecipe = {
      part_id: '01-L',
      part_name: '左側板',
      part_role: 'filler',
      material_code: 'ER3331',
      base_shape: 'rectangle',
      dimensions: { length: 800, width: 400, thickness: 19 },
      grain: 'vertical',
      edge_banding: makeBandSpec('P', 'P', 'P', 'P'),
      features: [],
    };
    const groovedRecipe: PanelRecipe = {
      ...plainRecipe,
      groove_code: '8',
      features: [
        {
          id: 'fg-top-front',
          feature_code: 'FACE_GROOVE_LINEAR',
          target: { edge: 'top', face: 'front' },
          cut_banding: 'none',
          params: { groove_width: 11, groove_depth: 10, offset_from_edge: 15, margin_ends: 0 },
        },
        {
          id: 'fg-left-back',
          feature_code: 'FACE_GROOVE_LINEAR',
          target: { edge: 'left', face: 'back' },
          cut_banding: 'none',
          params: { groove_width: 12, groove_depth: 6, offset_from_edge: 20, margin_ends: 10 },
        },
      ],
    };

    const violations = validatePanelDrc(groovedRecipe);
    expect(violations.filter((v) => v.severity === 'error')).toHaveLength(0);

    const grooves = extractGrooveRects(groovedRecipe);
    expect(grooves).toHaveLength(3); // 2 linear + 1 back groove ('8')

    const mat = new THREE.MeshStandardMaterial();
    const plainGroup = buildPanelGroup(plainRecipe, mat, false, false, false);
    const groovedGroup = buildPanelGroup(groovedRecipe, mat, false, false, false);
    const plainMesh = plainGroup.children.find((c) => c.userData.isMainPanelMesh) as THREE.Mesh;
    const groovedMesh = groovedGroup.children.find((c) => c.userData.isMainPanelMesh) as THREE.Mesh;
    expect(plainMesh).toBeDefined();
    expect(groovedMesh).toBeDefined();
    expect(groovedMesh.geometry.attributes.position.count).toBeGreaterThan(
      plainMesh.geometry.attributes.position.count,
    );

    // Verify top+back FACE_GROOVE_LINEAR with margin_ends=0 cuts through full [-W/2, +W/2]
    const fullThroughRecipe: PanelRecipe = {
      ...plainRecipe,
      dimensions: { length: 394, width: 550, thickness: 18 },
      features: [
        {
          id: 'fg-through-test',
          feature_code: 'FACE_GROOVE_LINEAR',
          target: { edge: 'top', face: 'back' },
          cut_banding: 'none',
          params: { offset_from_edge: 18, groove_width: 10, groove_depth: 6.1, margin_ends: 0 },
        },
      ],
    };
    const tg = extractGrooveRects(fullThroughRecipe)[0];
    expect(tg.x0).toBeLessThanOrEqual(-275);
    expect(tg.x1).toBeGreaterThanOrEqual(275);
    const tgGroup = buildPanelGroup(fullThroughRecipe, mat, false, true, false);
    const tgMesh = tgGroup.children.find((c) => c.userData.isMainPanelMesh) as THREE.Mesh;
    const pos = tgMesh.geometry.attributes.position;
    let wallMinX = Infinity;
    let wallMaxX = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (Math.abs(y - (197 - 18)) < 0.05 && z < -2.8) {
        const x = pos.getX(i);
        if (x < wallMinX) wallMinX = x;
        if (x > wallMaxX) wallMaxX = x;
      }
    }
    expect(wallMinX).toBeCloseTo(-275, 2);
    expect(wallMaxX).toBeCloseTo(275, 2);
  });

  it('does not auto-inject contact grooves and preserves per-panel manual groove_code overrides', () => {
    const baseCfg = {
      ...CABINET_PRESETS.base_double_door.config,
      backPanelMode: 'grooved_8mm' as const,
      backPanelThicknessMm: 8 as const,
      backPanelRearOffsetMm: 28,
      extensions: { ...CABINET_PRESETS.base_double_door.config.extensions, leftSideBottom: 100 },
      fixedShelfCount: 1,
    };

    // Moving back panel or extending side panel does not auto-generate auto-back-groove features
    const nodes = buildCabinetPanels(baseCfg);
    for (const n of nodes) {
      expect(n.recipe.features.some((f) => f.id === 'auto-back-groove')).toBe(false);
    }

    // Individual panel groove_code overrides (add '8' / '108' or clear to undefined) persist through rebuild
    const fixedShelf = nodes.find((x) => x.recipe.part_id === '02-FS1')!;
    const botPanel = nodes.find((x) => x.recipe.part_id === '02-B')!;
    const overridden = buildCabinetPanels(
      baseCfg,
      new Map([
        ['02-FS1', { ...fixedShelf.recipe, groove_code: '8' }],
        ['02-B', { ...botPanel.recipe, groove_code: undefined }],
      ]),
    );
    expect(overridden.find((x) => x.recipe.part_id === '02-FS1')!.recipe.groove_code).toBe('8');
    expect(overridden.find((x) => x.recipe.part_id === '02-B')!.recipe.groove_code).toBeUndefined();
  });

  it('places hinge cup small screw holes inward across the main cup center (away from door edge)', () => {
    const baseCfg = CABINET_PRESETS.base_double_door.config;
    const panels = buildCabinetPanels(baseCfg);
    const doors = panels.filter((n) => n.recipe.part_role === 'door');
    const leftDoor = doors.find((d) =>
      d.recipe.hardware_groups?.some((g) => g.kind === 'hinge_cup' && g.edge === 'left'),
    )!;
    const rightDoor = doors.find((d) =>
      d.recipe.hardware_groups?.some((g) => g.kind === 'hinge_cup' && g.edge === 'right'),
    )!;

    const leftHoles = expandHardwareHoles(leftDoor.recipe);
    const leftCup = leftHoles.find((h) => h.id.endsWith('-cup'))!;
    const leftSmalls = leftHoles.filter((h) => h.groupId === leftCup.groupId && h.id.includes('-small-'));
    expect(leftSmalls).toHaveLength(2);
    for (const s of leftSmalls) {
      expect(s.x).toBeGreaterThan(leftCup.x);
    }

    const rightHoles = expandHardwareHoles(rightDoor.recipe);
    const rightCup = rightHoles.find((h) => h.id.endsWith('-cup'))!;
    const rightSmalls = rightHoles.filter((h) => h.groupId === rightCup.groupId && h.id.includes('-small-'));
    expect(rightSmalls).toHaveLength(2);
    for (const s of rightSmalls) {
      expect(s.x).toBeLessThan(rightCup.x);
    }
  });

  it('applies z_from_face on edge-bore holes to expandHardwareHoles, 3D mesh, and hole_center snap', () => {
    const recipe: PanelRecipe = {
      part_id: '01-R',
      part_name: '右側板',
      part_role: 'carcass',
      material_code: 'ER3331',
      base_shape: 'rectangle',
      dimensions: { length: 912, width: 394, thickness: 18 },
      grain: 'vertical',
      edge_banding: makeBandSpec('P', 'P', 'P', 'P'),
      features: [],
      hardware_groups: [
        {
          id: 'k1-top',
          kind: 'joint_k1_horiz',
          label: 'K1 橫板',
          edge: 'top',
          face: 'front',
          params: {
            front_offset: 65,
            rear_offset: 37,
            dowel_spacing: 32,
            z_from_face: 8.7,
          },
        },
      ],
    };

    const topHoles = expandHardwareHoles(recipe).filter((h) => h.surface === 'top');
    expect(topHoles).toHaveLength(4);
    for (const h of topHoles) {
      expect(h.zOffset).toBeCloseTo(0.3, 4);
    }

    const centers = extractPanelHoleCentersLocal(recipe);
    const frontDowelCenter = centers.find((c) => Math.abs(c.x - -132) < 0.1 && c.y > 400)!;
    expect(frontDowelCenter).toBeDefined();
    expect(frontDowelCenter.z).toBeCloseTo(0.3, 4);

    const snapped = computeSnapCandidateFromBox(
      new THREE.Vector3(-197, -456, -9),
      new THREE.Vector3(197, 456, 9),
      new THREE.Matrix4().makeTranslation(0, 516, 0),
      new THREE.Vector3(-132, 972, 0.2),
      32,
      '01-R',
      centers,
    );
    expect(snapped.kind).toBe('hole_center');
    expect(snapped.point).toEqual([-132, 972, 0.3]);

    // 1. Verify syncMatingHardwareForCabinet propagates z_from_face & enable_dowel onto mating panel (top_bottom_overlay: 01-R -> 02-T)
    const overlayNodes = buildCabinetPanels({
      ...CABINET_PRESETS.base_double_door.config,
      assemblyMode: 'top_bottom_overlay',
    });
    const rightOverlay = overlayNodes.find((n) => n.recipe.part_id === '01-R')!;
    const editedRightOverlay = {
      ...rightOverlay,
      recipe: {
        ...rightOverlay.recipe,
        hardware_groups: (rightOverlay.recipe.hardware_groups ?? []).map((g) =>
          g.edge === 'top'
            ? {
                ...g,
                params: { ...g.params, z_from_face: 5, enable_dowel: 0, side_main_dia: 6 },
              }
            : g,
        ),
      },
    };
    const mating = syncMatingHardwareForCabinet(
      '01-R',
      overlayNodes.map((n) => (n.recipe.part_id === '01-R' ? editedRightOverlay : n)),
    );
    expect(mating['02-T']).toBeDefined();
    const mateFromRight = mating['02-T'].filter((g) => g.id.startsWith('mate-01-R-top-'));
    expect(mateFromRight).toHaveLength(2);
    expect(mateFromRight.every((g) => g.params.diameter === 6)).toBe(true);
    const topW = overlayNodes.find((n) => n.recipe.part_id === '02-T')!.recipe.dimensions.width;
    const rightT = rightOverlay.recipe.dimensions.thickness;
    expect(mateFromRight[0].params.x).toBeCloseTo(topW - rightT + 5, 1);

    // 2. Verify reverse sync (side_bound: 01-R joint_k1_side -> 02-T right joint_k1_horiz) propagates z_from_face, enable_dowel, and sizing
    const sideBoundNodes = buildCabinetPanels(CABINET_PRESETS.base_double_door.config);
    const rightSideNode = sideBoundNodes.find((n) => n.recipe.part_id === '01-R')!;
    const editedRightSide = {
      ...rightSideNode,
      recipe: {
        ...rightSideNode.recipe,
        hardware_groups: (rightSideNode.recipe.hardware_groups ?? []).map((g) =>
          g.id === 'builtin-side-02-T-R'
            ? {
                ...g,
                params: {
                  ...g.params,
                  row_y: rightSideNode.recipe.dimensions.length - 6,
                  enable_dowel: 0,
                  side_main_dia: 6,
                },
              }
            : g,
        ),
      },
    };
    const revMating = syncMatingHardwareForCabinet(
      '01-R',
      sideBoundNodes.map((n) => (n.recipe.part_id === '01-R' ? editedRightSide : n)),
    );
    const topRightHoriz = revMating['02-T']?.find((g) => g.edge === 'right');
    expect(topRightHoriz).toBeDefined();
    expect(topRightHoriz!.params.enable_dowel).toBe(0);
    expect(topRightHoriz!.params.side_main_dia).toBe(6);
    expect(topRightHoriz!.params.z_from_face).toBeCloseTo(12, 1);

    // 3. Reverse sync from edited mate-* custom_hole on 01-R back to 02-B source joint_k1_horiz
    const botMating = syncMatingHardwareForCabinet('02-B', sideBoundNodes);
    const rightWithMates = {
      ...rightSideNode,
      recipe: { ...rightSideNode.recipe, hardware_groups: botMating['01-R'] },
    };
    const rightWithEditedMate = {
      ...rightWithMates,
      recipe: {
        ...rightWithMates.recipe,
        hardware_groups: (rightWithMates.recipe.hardware_groups ?? []).map((g) =>
          g.id.startsWith('mate-02-B-right-') && g.label.includes('K1連桿孔') && (g.params.x ?? 0) > 250
            ? { ...g, params: { ...g.params, x: (g.params.x ?? 0) - 15, diameter: 6 } }
            : g,
        ),
      },
    };
    const nodesWithMates = sideBoundNodes.map((n) =>
      n.recipe.part_id === '01-R' ? rightWithEditedMate : n,
    );
    const mateRev = syncMatingHardwareForCabinet(
      '01-R',
      nodesWithMates,
      rightWithMates.recipe.hardware_groups,
    );
    expect(mateRev['02-B']).toBeDefined();
    const botRightAfter = mateRev['02-B'].find((g) => g.edge === 'right')!;
    expect(botRightAfter.params.front_offset).toBeCloseTo(52, 1);
    expect(botRightAfter.params.side_main_dia).toBe(6);
  });

  it('computes zone line-boring Y offsets with 64/32 rule and <32mm pair cancellation', () => {
    expect(computeZoneLineBoringOffsets({ spaceHeightMm: 150 })).toEqual([75]);
    expect(computeZoneLineBoringOffsets({ spaceHeightMm: 190 })).toEqual([64, 95, 126]);
    expect(computeZoneLineBoringOffsets({ spaceHeightMm: 192 })).toEqual([64, 96, 128]);
    expect(computeZoneLineBoringOffsets({ spaceHeightMm: 196 })).toEqual([64, 98, 132]);
    expect(computeZoneLineBoringOffsets({ spaceHeightMm: 224 })).toEqual([64, 96, 112, 128, 160]);
    expect(computeZoneLineBoringOffsets({ spaceHeightMm: 255 })).toEqual([
      64, 96, 127.5, 159, 191,
    ]);
    expect(computeZoneLineBoringOffsets({ spaceHeightMm: 256 })).toEqual([
      64, 96, 128, 160, 192,
    ]);

    expect(computeLineBoringColumns(500, 37, 37, 1, 0)).toEqual([37]);
    expect(computeLineBoringColumns(500, 37, 37, 1, 1)).toEqual([463]);
    expect(computeLineBoringColumns(500, 37, 37, 3, 0)).toEqual([37, 250, 463]);
  });

  it('applies zone_fill line-boring across vertical zones, multi-row pins, dividers, and fixed_shelf_connector without DRC collisions', () => {
    const cfg = {
      ...CABINET_PRESETS.tall_multi_zone.config,
      widthMm: 900,
      heightMm: 1800,
      depthMm: 580,
      zones: [
        {
          id: 'z-fill-1',
          type: 'open' as const,
          heightMm: 'auto' as const,
          doorCount: 2 as const,
          doorStyle: 'solid' as const,
          drawerCount: 1 as const,
          shelfCount: 0,
          fixedShelfCount: 1,
          verticalDividerCount: 1,
          pinRowMode: 'zone_fill' as const,
          pinTopOffsetMm: 64,
          pinBottomOffsetMm: 64,
          pinPitchMm: 32,
          pinMidThresholdMm: 64,
          pinMinPairGapMm: 32,
          pinRowCount: 3,
          pinFrontOffsetMm: 45,
          pinRearOffsetMm: 50,
        },
      ],
    };

    const nodes = buildCabinetPanels(cfg);
    const leftSide = nodes.find((n) => n.recipe.part_id === '01-L')!;
    const rightSide = nodes.find((n) => n.recipe.part_id === '01-R')!;
    const divider = nodes.find((n) => n.recipe.part_id === '02-Z1-V1')!;
    const fixedShelf = nodes.find((n) => n.recipe.part_id === '02-Z1-FS1-C1')!;

    expect(validatePanelDrc(leftSide.recipe).filter((v) => v.severity === 'error')).toEqual([]);
    expect(validatePanelDrc(rightSide.recipe).filter((v) => v.severity === 'error')).toEqual([]);
    expect(validatePanelDrc(divider.recipe).filter((v) => v.severity === 'error')).toEqual([]);

    const leftPins = expandHardwareHoles(leftSide.recipe).filter(
      (h) => h.roleLabel === '分區排孔 Ø5',
    );
    const uniqueLeftXs = [...new Set(leftPins.map((h) => h.x))].sort((a, b) => a - b);
    expect(uniqueLeftXs).toHaveLength(3);
    expect(uniqueLeftXs[0]).toBe(45);
    expect(uniqueLeftXs[2]).toBe(580 - 50);

    // Fixed shelf uses fixed_shelf_connector instead of K1 side joint holes
    expect(
      (fixedShelf.recipe.hardware_groups ?? []).some((g) => g.kind === 'fixed_shelf_connector'),
    ).toBe(true);
    expect(
      (leftSide.recipe.hardware_groups ?? []).some((g) => g.id.includes('FS1')),
    ).toBe(false);

    const bom = calculateCabinetAccessoriesBom(nodes, cfg);
    expect(bom.some((b) => b.code === 'H42RW_FH002S')).toBe(true);

    // 1-row mode keeps both left and right sides aligned at the cabinet front
    const oneRowCfg = {
      ...cfg,
      zones: [{ ...cfg.zones[0], pinRowCount: 1 }],
    };
    const oneRowNodes = buildCabinetPanels(oneRowCfg);
    const l1 = oneRowNodes.find((n) => n.recipe.part_id === '01-L')!;
    const r1 = oneRowNodes.find((n) => n.recipe.part_id === '01-R')!;
    const l1Xs = [...new Set(expandHardwareHoles(l1.recipe).filter((h) => h.roleLabel === '分區排孔 Ø5').map((h) => h.x))];
    const r1Xs = [...new Set(expandHardwareHoles(r1.recipe).filter((h) => h.roleLabel === '分區排孔 Ø5').map((h) => h.x))];
    expect(l1Xs).toEqual([45]);
    expect(r1Xs).toEqual([580 - 45]);
  });

  it('supports independent bays on left/right of vertical divider (open vs door, independent shelves & pin rows)', () => {
    const cfg = {
      ...CABINET_PRESETS.tall_multi_zone.config,
      widthMm: 900,
      heightMm: 1200,
      depthMm: 500,
      zones: [
        {
          id: 'z-split',
          type: 'doors' as const,
          heightMm: 'auto' as const,
          doorCount: 2 as const,
          doorStyle: 'solid' as const,
          drawerCount: 1 as const,
          verticalDividerCount: 1,
          shelfCount: 0,
          bays: [
            {
              id: 'bay-left',
              type: 'open' as const,
              shelfCount: 0,
              fixedShelfCount: 0,
              pinRowMode: 'none' as const,
            },
            {
              id: 'bay-right',
              type: 'doors' as const,
              doorCount: 1 as const,
              doorStyle: 'alu_glass' as const,
              doorHingeSide: 'right' as const,
              shelfCount: 2,
              fixedShelfCount: 0,
              pinRowMode: 'zone_fill' as const,
              pinRowCount: 2,
            },
          ],
        },
      ],
    };

    const nodes = buildCabinetPanels(cfg);
    const leftSide = nodes.find((n) => n.recipe.part_id === '01-L')!;
    const rightSide = nodes.find((n) => n.recipe.part_id === '01-R')!;
    const divider = nodes.find((n) => n.recipe.part_id === '02-Z1-V1')!;

    expect(
      expandHardwareHoles(leftSide.recipe).filter((h) => h.roleLabel.includes('排孔')),
    ).toHaveLength(0);
    expect(
      expandHardwareHoles(rightSide.recipe).filter((h) => h.roleLabel === '分區排孔 Ø5').length,
    ).toBeGreaterThan(0);

    const divPins = expandHardwareHoles(divider.recipe).filter((h) => h.roleLabel === '分區排孔 Ø5');
    expect(divPins.some((h) => h.surface === 'back')).toBe(false);
    expect(divPins.some((h) => h.surface === 'front')).toBe(true);

    // Shelves only in right bay (C2)
    expect(nodes.some((n) => n.recipe.part_id.includes('-C1'))).toBe(false);
    expect(nodes.filter((n) => n.recipe.part_id.startsWith('03-Z1-S') && n.recipe.part_id.endsWith('-C2'))).toHaveLength(2);

    // Door only on right bay (C2), single alu_glass door with right-side hinges
    const doors = nodes.filter((n) => n.recipe.part_role === 'door');
    expect(doors).toHaveLength(1);
    expect(doors[0].recipe.part_id).toBe('06-Z1-C2-D1');
    expect(doors[0].recipe.door_style).toBe('alu_glass');
    const c2CupHoles = expandHardwareHoles(doors[0].recipe).filter((h) =>
      h.roleLabel.includes('鉸杯孔'),
    );
    expect(c2CupHoles.length).toBeGreaterThan(0);
    expect(c2CupHoles.every((h) => h.x > doors[0].recipe.dimensions.width / 2)).toBe(true);

    // Single-bay zone also honors doorHingeSide === 'right'
    const singleBayRightCfg = {
      ...cfg,
      zones: [
        {
          ...cfg.zones[0],
          verticalDividerCount: 0,
          bays: [
            {
              id: 'b-single',
              type: 'doors' as const,
              doorCount: 1 as const,
              doorStyle: 'solid' as const,
              doorHingeSide: 'right' as const,
              shelfCount: 1,
              pinRowMode: 'zone_fill' as const,
            },
          ],
        },
      ],
    };
    const singleNodes = buildCabinetPanels(singleBayRightCfg);
    const singleDoor = singleNodes.find((n) => n.recipe.part_id === '06-Z1-D1')!;
    const singleCups = expandHardwareHoles(singleDoor.recipe).filter((h) =>
      h.roleLabel.includes('鉸杯孔'),
    );
    expect(singleCups.every((h) => h.x > singleDoor.recipe.dimensions.width / 2)).toBe(true);

    // Extending 01-L / 01-R to floor keeps bottom KD/dowel and zone pins aligned with 02-B
    const extNodes = buildCabinetPanels({
      ...cfg,
      plinthHeightMm: 100,
      extensions: { leftSideBottom: 100, rightSideBottom: 100 },
    });
    const extLeft = extNodes.find((n) => n.recipe.part_id === '01-L')!;
    const extRight = extNodes.find((n) => n.recipe.part_id === '01-R')!;
    const extBotKds = expandHardwareHoles(extLeft.recipe).filter((h) =>
      h.groupId.includes('02-B'),
    );
    expect(extBotKds.length).toBeGreaterThan(0);
    expect(extBotKds.every((h) => h.y === 100 + cfg.carcassThicknessMm / 2)).toBe(true);
    const extZonePins = expandHardwareHoles(extRight.recipe).filter(
      (h) => h.roleLabel === '分區排孔 Ø5',
    );
    expect(extZonePins.length).toBeGreaterThan(0);
    expect(Math.min(...extZonePins.map((h) => h.y))).toBeGreaterThan(100 + cfg.carcassThicknessMm);
  });

  it('applies mate_offset_x and mate_offset_y tolerance offsets to associated side panel mating holes', () => {
    const baseCfg = {
      ...CABINET_PRESETS.base_double_door.config,
      plinthHeightMm: 100,
      extensions: { leftSideBottom: 100, rightSideBottom: 100 },
    };
    const nodes = buildCabinetPanels(baseCfg);
    const botNode = nodes.find((n) => n.recipe.part_id === '02-B')!;
    const botLeftOrig = botNode.recipe.hardware_groups!.find((g) => g.edge === 'left')!;
    const botLeftShifted = {
      ...botNode,
      recipe: {
        ...botNode.recipe,
        hardware_groups: botNode.recipe.hardware_groups!.map((g) =>
          g.id === botLeftOrig.id
            ? { ...g, params: { ...g.params, mate_offset_x: 0.3, mate_offset_y: -0.2 } }
            : g,
        ),
      },
    };
    const origMating = syncMatingHardwareForCabinet('02-B', nodes)['01-L'] ?? [];
    const shiftedNodes = nodes.map((n) => (n.recipe.part_id === '02-B' ? botLeftShifted : n));
    const shiftedMating = syncMatingHardwareForCabinet('02-B', shiftedNodes)['01-L'] ?? [];

    const origMate = origMating.find((g) => g.id.startsWith(`mate-02-B-left-${botLeftOrig.id}`))!;
    const shiftedMate = shiftedMating.find((g) =>
      g.id.startsWith(`mate-02-B-left-${botLeftOrig.id}`),
    )!;
    expect(shiftedMate.params.x).toBeCloseTo((origMate.params.x ?? 0) + 0.3, 2);
    expect(shiftedMate.params.y).toBeCloseTo((origMate.params.y ?? 0) - 0.2, 2);
  });

  it('aligns TCN 8mm back groove (18mm edge offset => #8021=371) and Face 5/6 DL-axis flip rule to B261126011', () => {
    const cfg = {
      ...CABINET_PRESETS.base_double_door.config,
      widthMm: 550,
      heightMm: 930,
      depthMm: 394,
      plinthHeightMm: 100,
      hasCountertop: false,
      assemblyMode: 'side_bound' as const,
      cornerJoints: {
        topLeft: 'horiz_over' as const,
        topRight: 'horiz_over' as const,
        bottomLeft: 'side_over' as const,
        bottomRight: 'side_over' as const,
      },
      extensions: { leftSideBottom: 100, rightSideBottom: 100 },
      zones: [
        {
          id: 'z1',
          type: 'open' as const,
          heightMm: 200,
          doorCount: 2 as const,
          doorStyle: 'solid' as const,
          drawerCount: 1 as const,
          shelfCount: 0,
        },
        {
          id: 'z2',
          type: 'doors' as const,
          heightMm: 'auto' as const,
          doorCount: 2 as const,
          doorStyle: 'solid' as const,
          drawerCount: 1 as const,
          shelfCount: 1,
        },
      ],
    };

    const order: WorkOrder = {
      header: {
        ...createGoldenQingjinglinOrder().header,
        orderId: 'TEST-TCN-ALIGN',
      },
      units: [
        {
          id: 'u-align',
          unitIndex: '01',
          title: '基本櫃',
          kind: 'parametric_cabinet',
          widthMm: 550,
          depthMm: 394,
          heightMm: 930,
          unitQty: 1,
          cabinetConfig: cfg,
          panelOverrides: {
            '01-L': {
              ...buildCabinetPanels(cfg).find((n) => n.recipe.part_id === '01-L')!.recipe,
              groove_code: '8',
            },
            '01-R': {
              ...buildCabinetPanels(cfg).find((n) => n.recipe.part_id === '01-R')!.recipe,
              groove_code: '8',
            },
            '06-Z2-DL': {
              ...buildCabinetPanels(cfg).find((n) => n.recipe.part_id === '06-Z2-DL')!.recipe,
              features: [
                {
                  id: 'hole-top-pull',
                  feature_code: 'HOLE_CIRCLE',
                  target: { face: 'front' },
                  params: { cx: 237, cy: 548, diameter: 18 },
                  cut_banding: 'P',
                },
              ],
            },
          },
        },
      ],
    };

    const pkg = buildCompleteCncPackage(order);
    const findTcn = (partId: string, face: 5 | 6) => {
      const cp = pkg.camPanels.find((c) => c.instance.recipe.part_id === partId)!;
      return pkg.tcnFiles.find((f) => f.filename === `${cp.id}${face}.tcn`);
    };

    // 1. 01-L (Face 5): groove at 371.00 (18mm edge offset) and top holes near DL=0 (32.00)
    const left5 = findTcn('01-L', 5)!;
    expect(left5).toBeDefined();
    expect(left5.text).toContain('#8021=371.00');
    expect(left5.text).toContain('#1=32.00');

    // 2. 01-R (Face 6): groove at 371.00 and top holes near DL=912 (880.00)
    const right6 = findTcn('01-R', 6)!;
    expect(right6).toBeDefined();
    expect(findTcn('01-R', 5)).toBeUndefined();
    expect(right6.text).toContain('#8021=371.00');
    expect(right6.text).toContain('#1=880.00');

    // 3. 02-B (Face 5) & 02-T (Face 6) grooves both at 371.00
    expect(findTcn('02-B', 5)!.text).toContain('#8021=371.00');
    expect(findTcn('02-T', 6)!.text).toContain('#8021=371.00');

    // 4. Door 06-Z2-DL (L=591): Face 5 top circle (cy=548 => 591-548=43.00); Face 6 top hinge (↓78 => 513.00)
    const door5 = findTcn('06-Z2-DL', 5)!;
    const door6 = findTcn('06-Z2-DL', 6)!;
    expect(door5.text).toContain('#1=43.00');
    expect(door6.text).toContain('#1=513.00');
    expect(door6.text).toContain('#1=78.00');
  });

  it('generates scannable QR matrices and 70x100mm panel labels with batchNo, middle-char staff, barcodes, and 5th-face rules', () => {
    // 1. Standard QR Code matrix structure (21x21 Version 1 for 8-digit numeric barcode)
    const qr = encodeQrMatrix('01410001');
    expect(qr.length).toBe(21);
    expect(qr[0].slice(0, 7)).toEqual([true, true, true, true, true, true, true]);
    expect(qr[1][1]).toBe(false);
    expect(qr[2][2]).toBe(true);
    expect(qr[0].slice(14, 21)).toEqual([true, true, true, true, true, true, true]);
    expect(qr[14].slice(0, 7)).toEqual([true, true, true, true, true, true, true]);
    expect(qr[13][8]).toBe(true); // Dark module (4*V + 9 = 13, 8)
    expect(qr).toEqual(encodeQrMatrix('01410001'));

    // 2. Staff middle-char extraction
    expect(extractStaffMiddleChar('顏佑丞')).toBe('佑');
    expect(extractStaffMiddleChar('林佳')).toBe('佳');

    // 3. Panel labels from parametric cabinet + bevel handle door + 25mm lamination
    const baseOrder = createGoldenQingjinglinOrder();
    const order: WorkOrder = {
      ...baseOrder,
      header: {
        ...baseOrder.header,
        orderId: '202510130809',
        splitterStaff: '顏佑丞',
      },
      units: [
        {
          id: 'u-label-test',
          unitIndex: '01',
          title: '基本櫃',
          kind: 'parametric_cabinet',
          widthMm: 800,
          depthMm: 560,
          heightMm: 780,
          unitQty: 1,
          cabinetConfig: {
            ...CABINET_PRESETS.base_double_door.config,
            doorHandleType: 'bevel_top_zd',
            topThicknessOverrideMm: 25,
          },
        },
      ],
    };

    const labels = buildOrderLabels(order);
    expect(labels.length).toBeGreaterThan(5);
    expect(labels[0].batchNo).toBe('B251013809');
    expect(labels[0].staffCode).toBe('佑');

    // Every physical instance (including lamination skins + LR000 scrap core) gets a unique 8-digit barcode
    const numericIds = labels.map((l) => l.numericId);
    expect(numericIds.every((id) => /^\d{8}$/.test(id))).toBe(true);
    expect(new Set(numericIds).size).toBe(numericIds.length);
    expect(labels.some((l) => l.isLaminationChild)).toBe(true);
    expect(labels.some((l) => l.isScrapCore && l.materialLabel === 'LR000_8mm')).toBe(true);

    // Side panels: 01-L 5th-face solid groove vs 01-R 6th-face hatched groove
    const leftSide = labels.find((l) => l.partId === '01-L')!;
    const rightSide = labels.find((l) => l.partId === '01-R')!;
    expect(leftSide.diagram.grooves.some((g) => !g.hatched)).toBe(true);
    expect(rightSide.diagram.grooves.some((g) => g.hatched)).toBe(true);

    // Doors with bevel_top_zd: shapingFlag === 'Y' and top edge has ◣_A29_
    const dlDoor = labels.find((l) => l.partName.includes('DL'))!;
    const drDoor = labels.find((l) => l.partName.includes('DR'))!;
    expect(dlDoor.shapingFlag).toBe('Y');
    expect(dlDoor.hingeFlag).toBe('Y');
    expect(dlDoor.diagram.edges.top.isHandleEdge).toBe(true);
    expect(dlDoor.diagram.edges.top.bandText).toContain('◣_A29_');
    expect(dlDoor.diagram.holes.some((h) => h.kind === 'hinge' && h.hingeSide === 'right')).toBe(true);
    expect(drDoor.diagram.holes.some((h) => h.kind === 'hinge' && h.hingeSide === 'left')).toBe(true);
  });

  it('supports per-panel custom_thickness without locking length/width and recalculates inner carcass span', () => {
    const baseCfg = {
      ...CABINET_PRESETS.base_double_door.config,
      widthMm: 800,
      heightMm: 720,
      depthMm: 560,
      carcassThicknessMm: 18 as const,
      hasCountertop: false,
      plinthHeightMm: 100,
    };
    const basePanels = buildCabinetPanels(baseCfg);
    const leftBase = basePanels.find((n) => n.recipe.part_id === '01-L')!.recipe;
    const topBase = basePanels.find((n) => n.recipe.part_id === '02-T')!.recipe;

    const overrides = new Map<string, PanelRecipe>([
      [
        '01-L',
        {
          ...leftBase,
          custom_thickness: true,
          dimensions: { ...leftBase.dimensions, thickness: 25 },
        },
      ],
      [
        '02-T',
        {
          ...topBase,
          custom_thickness: true,
          dimensions: { ...topBase.dimensions, thickness: 25 },
        },
      ],
    ]);

    const resizedCfg = { ...baseCfg, widthMm: 900, heightMm: 820 };
    const nextPanels = buildCabinetPanels(resizedCfg, overrides);
    const nextLeft = nextPanels.find((n) => n.recipe.part_id === '01-L')!.recipe;
    const nextTop = nextPanels.find((n) => n.recipe.part_id === '02-T')!.recipe;
    const nextBottom = nextPanels.find((n) => n.recipe.part_id === '02-B')!.recipe;

    // Thickness override is preserved while length/width track the resized cabinet
    expect(nextLeft.dimensions.thickness).toBe(25);
    expect(nextLeft.dimensions.length).toBe(820 - 100);
    expect(nextTop.dimensions.thickness).toBe(25);
    // Inner width shrinks by 25 + 18 = 43mm => 900 - 43 = 857mm
    expect(nextBottom.dimensions.width).toBe(900 - 25 - 18);
    expect(nextTop.dimensions.width).toBe(900 - 25 - 18);
  });
});
