import { describe, expect, it } from 'vitest';
import { buildCabinetPanels, CABINET_PRESETS } from './cabinetBuilder';
import { expandHardwareHoles } from './hardware';
import type { CabinetConfig, PanelRecipe } from './types';

/**
 * 基準對照檔：辦公室物品收納櫃 (W550 × D394 × H930)
 * 用於日後更新時對照驗證：板件尺寸、分區邊界、排孔 (64/32) 與五金孔位不可跑掉。
 */
export const OFFICE_CABINET_BASELINE_CONFIG: CabinetConfig = {
  ...CABINET_PRESETS.base_double_door.config,
  widthMm: 550,
  heightMm: 930,
  depthMm: 394,
  carcassThicknessMm: 18,
  doorThicknessMm: 18,
  plinthHeightMm: 100,
  includePlinthInCabinet: true,
  hasCountertop: false,
  backPanelMode: 'grooved_8mm',
  hasBackPanel: true,
  backPanelThicknessMm: 8,
  backPanelRearOffsetMm: 18,
  assemblyMode: 'side_bound',
  cornerJoints: {
    topLeft: 'horiz_over',
    topRight: 'horiz_over',
    bottomLeft: 'side_over',
    bottomRight: 'side_over',
  },
  extensions: {
    leftSideBottom: 100,
    rightSideBottom: 100,
  },
  excludedPartIds: ['04-RL1'],
  auxiliaryPanels: [
    {
      id: '09-AUX-1',
      preset: 'front_apron_vertical',
      partName: '18mm封板',
      partRole: 'carcass',
      orientation: 'front_vertical',
      widthMode: 'inner_w',
      widthMm: 514,
      lengthMm: 100,
      materialSource: 'carcass',
      edgeBandingMode: '2P',
      yRef: 'below_top',
      zRef: 'flush_front',
      offsetMm: [0, 0, 0],
      joinToSides: true,
    },
  ],
  zones: [
    {
      id: 'z-office-1',
      type: 'open',
      heightMm: 200,
      doorCount: 2,
      doorStyle: 'solid',
      drawerCount: 1,
      shelfCount: 0,
      fixedShelfCount: 0,
      pinRowMode: 'none',
    },
    {
      id: 'z-office-2',
      type: 'doors',
      heightMm: 'auto',
      doorCount: 2,
      doorStyle: 'solid',
      drawerCount: 1,
      verticalDividerCount: 1,
      shelfCount: 1,
      fixedShelfCount: 0,
      bays: [
        {
          id: 'z-office-2-bay-0',
          type: 'doors',
          doorCount: 1,
          doorStyle: 'solid',
          doorHingeSide: 'left',
          shelfCount: 1,
          fixedShelfCount: 0,
          pinRowMode: 'zone_fill',
          pinTopOffsetMm: 64,
          pinBottomOffsetMm: 64,
          pinPitchMm: 32,
          pinMidThresholdMm: 64,
          pinMinPairGapMm: 32,
          pinRowCount: 2,
        },
        {
          id: 'z-office-2-bay-1',
          type: 'doors',
          doorCount: 1,
          doorStyle: 'solid',
          doorHingeSide: 'right',
          shelfCount: 1,
          fixedShelfCount: 0,
          pinRowMode: 'zone_fill',
          pinTopOffsetMm: 64,
          pinBottomOffsetMm: 64,
          pinPitchMm: 32,
          pinMidThresholdMm: 64,
          pinMinPairGapMm: 32,
          pinRowCount: 2,
        },
      ],
    },
  ],
};

describe('辦公室物品收納櫃基準對照 (W550×D394×H930)', () => {
  it('matches baseline panel dimensions, zones (Z1=200, Z2=576), and 64/32 line boring', () => {
    const baseNodes = buildCabinetPanels(OFFICE_CABINET_BASELINE_CONFIG);
    const baseMap = new Map<string, PanelRecipe>(baseNodes.map((n) => [n.recipe.part_id, n.recipe]));
    const overrides = new Map<string, PanelRecipe>([
      [
        '05-PL',
        {
          ...baseMap.get('05-PL')!,
          custom_dimensions: true,
          dimensions: { length: 100, width: 514, thickness: 18 },
        },
      ],
      [
        '06-Z2-C1-D1',
        {
          ...baseMap.get('06-Z2-C1-D1')!,
          custom_dimensions: true,
          dimensions: { length: 624, width: 272, thickness: 18 },
        },
      ],
      [
        '06-Z2-C2-D1',
        {
          ...baseMap.get('06-Z2-C2-D1')!,
          custom_dimensions: true,
          dimensions: { length: 624, width: 272, thickness: 18 },
        },
      ],
    ]);

    const nodes = buildCabinetPanels(OFFICE_CABINET_BASELINE_CONFIG, overrides);
    const byId = new Map<string, PanelRecipe>(nodes.map((n) => [n.recipe.part_id, n.recipe]));

    // 1. 檢查 13 片板件與基準尺寸
    expect(nodes).toHaveLength(13);
    expect(byId.get('01-L')?.dimensions).toEqual({ length: 912, width: 394, thickness: 18 });
    expect(byId.get('01-R')?.dimensions).toEqual({ length: 912, width: 394, thickness: 18 });
    expect(byId.get('02-B')?.dimensions).toEqual({ length: 394, width: 514, thickness: 18 });
    expect(byId.get('02-T')?.dimensions).toEqual({ length: 394, width: 550, thickness: 18 });
    expect(byId.get('02-M1')?.dimensions).toEqual({ length: 367, width: 514, thickness: 18 });
    expect(byId.get('04-BK')?.dimensions).toEqual({ length: 804, width: 524, thickness: 8 });
    expect(byId.get('05-PL')?.dimensions).toEqual({ length: 100, width: 514, thickness: 18 });
    expect(byId.get('02-Z2-V1')?.dimensions).toEqual({ length: 576, width: 367, thickness: 18 });
    expect(byId.get('03-Z2-S1-C1')?.dimensions).toEqual({ length: 356, width: 247, thickness: 18 });
    expect(byId.get('03-Z2-S1-C2')?.dimensions).toEqual({ length: 356, width: 247, thickness: 18 });
    expect(byId.get('06-Z2-C1-D1')?.dimensions).toEqual({ length: 624, width: 272, thickness: 18 });
    expect(byId.get('06-Z2-C2-D1')?.dimensions).toEqual({ length: 624, width: 272, thickness: 18 });
    expect(byId.get('09-AUX-1')?.dimensions).toEqual({ length: 100, width: 514, thickness: 18 });

    // 2. 檢查 Z2 分區排孔 (64/32 規則) 與底板/中橫板對位高度
    const leftSide = byId.get('01-L')!;
    const rightSide = byId.get('01-R')!;
    const divider = byId.get('02-Z2-V1')!;

    const leftZonePins = expandHardwareHoles(leftSide).filter((h) => h.roleLabel === '分區排孔 Ø5');
    const rightZonePins = expandHardwareHoles(rightSide).filter((h) => h.roleLabel === '分區排孔 Ø5');
    const divPins = expandHardwareHoles(divider).filter((h) => h.roleLabel === '分區排孔 Ø5');

    // Z2 bottom = 100(plinth) + 18(bottomT) + 200(Z1) + 18(M1) = 336mm
    const leftPinYs = [...new Set(leftZonePins.map((h) => h.y))].sort((a, b) => a - b);
    const rightPinYs = [...new Set(rightZonePins.map((h) => h.y))].sort((a, b) => a - b);
    const divPinYs = [...new Set(divPins.map((h) => h.y))].sort((a, b) => a - b);

    expect(leftPinYs).toEqual(rightPinYs);
    expect(leftPinYs.length).toBeGreaterThan(0);
    expect(leftPinYs[0]).toBe(336 + 64); // 400mm
    expect(leftPinYs[leftPinYs.length - 1]).toBe(336 + 576 - 64); // 848mm

    expect(divPinYs[0]).toBe(64);
    expect(divPinYs[divPinYs.length - 1]).toBe(576 - 64);
  });
});
