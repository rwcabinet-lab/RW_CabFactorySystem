import { MATERIAL_PALETTE } from './catalog';
import { getAccessoryRule, getFactoryConfig } from './factoryConfig';
import type {
  AccessoryBomLine,
  CabinetConfig,
  CabinetPanelNode,
  CarcassJointMethod,
  DoorDrillPreset,
  DoorHandleType,
  DrillSurface,
  EdgeSide,
  ExpandedDrillHole,
  HardwareGroupKind,
  HardwarePlacementGroup,
  HingeBrandSystem,
  HingeDowelOption,
  PanelRecipe,
} from './types';

export interface HardwareParamFieldSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step?: number;
  isSizing?: boolean; // true = 加工孔徑/深度/邊距設定; false = 位置設定
}

export const HARDWARE_KIND_META: Record<
  HardwareGroupKind,
  { name: string; badge: string; description: string; fields: HardwareParamFieldSpec[] }
> = {
  joint_k1_horiz: {
    name: 'K1 橫板結合組 (KD + 木榫)',
    badge: 'K1 橫板',
    description: '立鑽 Ø15×D14 + 側鑽 Ø8×D24 (KD) + 側鑽 Ø8×D20 (木榫)',
    fields: [
      { key: 'front_offset', label: '首孔距起邊 (mm)', min: 20, max: 300 },
      { key: 'rear_offset', label: '末孔距終邊 (mm)', min: 20, max: 300 },
      { key: 'dowel_spacing', label: '主孔與木榫間距 (mm)', min: 20, max: 128 },
      { key: 'mate_offset_x', label: '關聯孔 X 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'mate_offset_y', label: '關聯孔 Y 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'backset', label: 'Ø15圓心距端面 (mm)', min: 15, max: 60, isSizing: true },
      { key: 'cam_dia', label: 'KD立鑽孔徑 Ø (mm)', min: 10, max: 25, isSizing: true },
      { key: 'cam_depth', label: 'KD立鑽深度 D (mm)', min: 8, max: 45, isSizing: true },
      { key: 'bolt_side_dia', label: '連桿側鑽孔徑 Ø (mm)', min: 5, max: 12, isSizing: true },
      { key: 'bolt_side_depth', label: '連桿側鑽深度 D (mm)', min: 15, max: 45, isSizing: true },
      { key: 'dowel_dia', label: '木榫孔徑 Ø (mm)', min: 6, max: 12, isSizing: true },
      { key: 'dowel_side_depth', label: '木榫側鑽深度 D (mm)', min: 10, max: 35, isSizing: true },
      { key: 'z_from_face', label: '圓心距板面 (mm)', min: 3, max: 40, step: 0.5, isSizing: true },
      { key: 'side_main_dia', label: '對應板件孔徑 Ø (mm)', min: 2, max: 12, step: 0.1, isSizing: true },
    ],
  },
  joint_k1_side: {
    name: 'K1 側板結合排 (KD + 木榫)',
    badge: 'K1 側板',
    description: '距前/後 37mm 立鑽 Ø5×D14 (KD) + 間隔 32mm 立鑽 Ø8×D14 (木榫)',
    fields: [
      { key: 'row_y', label: '結合排高度 Y (mm)', min: 9, max: 2400 },
      { key: 'front_offset', label: '首孔距起邊 (mm)', min: 20, max: 300 },
      { key: 'rear_offset', label: '末孔距終邊 (mm)', min: 20, max: 300 },
      { key: 'dowel_spacing', label: '主孔與木榫間距 (mm)', min: 20, max: 128 },
      { key: 'mate_offset_x', label: '關聯孔 X 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'mate_offset_y', label: '關聯孔 Y 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'side_main_dia', label: 'KD立鑽孔徑 Ø (mm)', min: 3, max: 10, isSizing: true },
      { key: 'side_main_depth', label: 'KD立鑽深度 D (mm)', min: 8, max: 25, isSizing: true },
      { key: 'dowel_dia', label: '木榫孔徑 Ø (mm)', min: 6, max: 12, isSizing: true },
      { key: 'dowel_face_depth', label: '木榫立鑽深度 D (mm)', min: 8, max: 25, isSizing: true },
    ],
  },
  joint_k2_horiz: {
    name: 'K2 橫板結合組 (螺絲 + 木榫)',
    badge: 'K2 橫板',
    description: '側鑽 Ø3×D20 (螺絲引孔) + 側鑽 Ø8×D20 (木榫)',
    fields: [
      { key: 'front_offset', label: '首孔距起邊 (mm)', min: 20, max: 300 },
      { key: 'rear_offset', label: '末孔距終邊 (mm)', min: 20, max: 300 },
      { key: 'dowel_spacing', label: '主孔與木榫間距 (mm)', min: 20, max: 128 },
      { key: 'mate_offset_x', label: '關聯孔 X 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'mate_offset_y', label: '關聯孔 Y 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'bolt_side_dia', label: '螺絲側鑽孔徑 Ø (mm)', min: 2, max: 6, isSizing: true },
      { key: 'bolt_side_depth', label: '螺絲側鑽深度 D (mm)', min: 10, max: 35, isSizing: true },
      { key: 'dowel_dia', label: '木榫孔徑 Ø (mm)', min: 6, max: 12, isSizing: true },
      { key: 'dowel_side_depth', label: '木榫側鑽深度 D (mm)', min: 10, max: 35, isSizing: true },
      { key: 'z_from_face', label: '圓心距板面 (mm)', min: 3, max: 40, step: 0.5, isSizing: true },
      { key: 'side_main_dia', label: '對應板件孔徑 Ø (mm)', min: 2, max: 12, step: 0.1, isSizing: true },
    ],
  },
  joint_k2_side: {
    name: 'K2 側板結合排 (螺絲穿透 + 木榫)',
    badge: 'K2 側板',
    description: '距前/後 37mm 立鑽 Ø3 穿透 + 間隔 32mm 立鑽 Ø8×D14 (木榫)',
    fields: [
      { key: 'row_y', label: '結合排高度 Y (mm)', min: 9, max: 2400 },
      { key: 'front_offset', label: '首孔距起邊 (mm)', min: 20, max: 300 },
      { key: 'rear_offset', label: '末孔距終邊 (mm)', min: 20, max: 300 },
      { key: 'dowel_spacing', label: '主孔與木榫間距 (mm)', min: 20, max: 128 },
      { key: 'mate_offset_x', label: '關聯孔 X 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'mate_offset_y', label: '關聯孔 Y 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'side_main_dia', label: '螺絲穿透孔徑 Ø (mm)', min: 2, max: 6, isSizing: true },
      { key: 'dowel_dia', label: '木榫孔徑 Ø (mm)', min: 6, max: 12, isSizing: true },
      { key: 'dowel_face_depth', label: '木榫立鑽深度 D (mm)', min: 8, max: 25, isSizing: true },
    ],
  },
  joint_k3_horiz: {
    name: 'K3 橫板結合組 (快結螺絲 + 木榫)',
    badge: 'K3 橫板',
    description: '側鑽 Ø8×D32 (快速結合螺絲) + 側鑽 Ø8×D20 (木榫)',
    fields: [
      { key: 'front_offset', label: '首孔距起邊 (mm)', min: 20, max: 300 },
      { key: 'rear_offset', label: '末孔距終邊 (mm)', min: 20, max: 300 },
      { key: 'dowel_spacing', label: '主孔與木榫間距 (mm)', min: 20, max: 128 },
      { key: 'mate_offset_x', label: '關聯孔 X 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'mate_offset_y', label: '關聯孔 Y 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'bolt_side_dia', label: '快結側鑽孔徑 Ø (mm)', min: 5, max: 12, isSizing: true },
      { key: 'bolt_side_depth', label: '快結側鑽深度 D (mm)', min: 20, max: 45, isSizing: true },
      { key: 'dowel_dia', label: '木榫孔徑 Ø (mm)', min: 6, max: 12, isSizing: true },
      { key: 'dowel_side_depth', label: '木榫側鑽深度 D (mm)', min: 10, max: 35, isSizing: true },
      { key: 'z_from_face', label: '圓心距板面 (mm)', min: 3, max: 40, step: 0.5, isSizing: true },
      { key: 'side_main_dia', label: '對應板件孔徑 Ø (mm)', min: 2, max: 12, step: 0.1, isSizing: true },
    ],
  },
  joint_k3_side: {
    name: 'K3 側板結合排 (快結螺絲 + 木榫)',
    badge: 'K3 側板',
    description: '距前/後 37mm 立鑽 Ø8×D14 + 間隔 32mm 立鑽 Ø8×D14 (木榫)',
    fields: [
      { key: 'row_y', label: '結合排高度 Y (mm)', min: 9, max: 2400 },
      { key: 'front_offset', label: '首孔距起邊 (mm)', min: 20, max: 300 },
      { key: 'rear_offset', label: '末孔距終邊 (mm)', min: 20, max: 300 },
      { key: 'dowel_spacing', label: '主孔與木榫間距 (mm)', min: 20, max: 128 },
      { key: 'mate_offset_x', label: '關聯孔 X 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'mate_offset_y', label: '關聯孔 Y 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'side_main_dia', label: '快結立鑽孔徑 Ø (mm)', min: 5, max: 12, isSizing: true },
      { key: 'side_main_depth', label: '快結立鑽深度 D (mm)', min: 8, max: 25, isSizing: true },
      { key: 'dowel_dia', label: '木榫孔徑 Ø (mm)', min: 6, max: 12, isSizing: true },
      { key: 'dowel_face_depth', label: '木榫立鑽深度 D (mm)', min: 8, max: 25, isSizing: true },
    ],
  },
  joint_k4_horiz: {
    name: 'K4 橫板純木榫組 (EQ 等分)',
    badge: 'K4 橫板',
    description: '前後距邊 37mm，中間 EQ 等分側鑽 Ø8×D20',
    fields: [
      { key: 'front_offset', label: '前緣首孔距邊 (mm)', min: 20, max: 300 },
      { key: 'rear_offset', label: '後緣對稱距邊 (mm)', min: 20, max: 300 },
      { key: 'eq_count', label: '木榫總顆數 (EQ)', min: 2, max: 6 },
      { key: 'mate_offset_x', label: '關聯孔 X 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'mate_offset_y', label: '關聯孔 Y 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'dowel_dia', label: '木榫孔徑 Ø (mm)', min: 6, max: 12, isSizing: true },
      { key: 'dowel_side_depth', label: '木榫側鑽深度 D (mm)', min: 10, max: 35, isSizing: true },
    ],
  },
  joint_k4_side: {
    name: 'K4 側板純木榫排 (EQ 等分)',
    badge: 'K4 側板',
    description: '前後距邊 37mm，中間 EQ 等分立鑽 Ø8×D14',
    fields: [
      { key: 'row_y', label: '結合排高度 Y (mm)', min: 9, max: 2400 },
      { key: 'front_offset', label: '前緣首孔距邊 (mm)', min: 20, max: 300 },
      { key: 'rear_offset', label: '後緣對稱距邊 (mm)', min: 20, max: 300 },
      { key: 'eq_count', label: '木榫總顆數 (EQ)', min: 2, max: 6 },
      { key: 'mate_offset_x', label: '關聯孔 X 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'mate_offset_y', label: '關聯孔 Y 偏移 (mm)', min: -20, max: 20, step: 0.1 },
      { key: 'dowel_dia', label: '木榫孔徑 Ø (mm)', min: 6, max: 12, isSizing: true },
      { key: 'dowel_face_depth', label: '木榫立鑽深度 D (mm)', min: 8, max: 25, isSizing: true },
    ],
  },
  hinge_cup: {
    name: '門板 Ø35 鉸鍊孔組',
    badge: '鉸鍊',
    description: 'Ø35×D13.1 鉸杯孔（邊距 5.5mm / 圓心距邊 23mm）＋ 兩側固定小孔（52mm / 偏距 6mm / D12.1）',
    fields: [
      { key: 'hinge_offset_from_end', label: '距端基準高度 (mm)', min: 50, max: 1200 },
      { key: 'edge_margin', label: 'A 邊距 (mm)', min: 3, max: 8, step: 0.5, isSizing: true },
      { key: 'cup_dia', label: '鉸杯孔徑 Ø (mm)', min: 26, max: 40, isSizing: true },
      { key: 'cup_depth', label: 'C 鉸杯深度 D (mm)', min: 9, max: 15, step: 0.5, isSizing: true },
      { key: 'pitch_b', label: 'B 兩小孔距 (45/52)', min: 32, max: 60, isSizing: true },
      { key: 'small_offset_x', label: 'D 小孔軸心偏距 (mm)', min: 4, max: 14, step: 0.5, isSizing: true },
      { key: 'small_dia', label: '小孔徑 Ø (10/3/0)', min: 0, max: 12, isSizing: true },
      { key: 'small_depth', label: '小孔深度 D (mm)', min: 6, max: 15, step: 0.5, isSizing: true },
    ],
  },
  shelf_pin_row: {
    name: '活動層板隔板粒排孔 (32mm 系統孔)',
    badge: '隔板粒',
    description: '前後排各鑽 Ø5×D12mm 三聯排孔（間距 32mm）',
    fields: [
      { key: 'row_y', label: '排孔中心高度 Y (mm)', min: 50, max: 2300 },
      { key: 'front_offset', label: '前排距前緣 (mm)', min: 20, max: 200 },
      { key: 'rear_offset', label: '後排距後緣 (mm)', min: 20, max: 200 },
      { key: 'pin_pitch', label: '上下孔距 (mm)', min: 16, max: 64, isSizing: true },
      { key: 'pin_count', label: '每排孔數', min: 1, max: 7 },
      { key: 'pin_dia', label: '隔板粒孔徑 Ø (mm)', min: 3, max: 8, isSizing: true },
      { key: 'pin_depth', label: '隔板粒孔深 D (mm)', min: 8, max: 18, isSizing: true },
    ],
  },
  shelf_pin_zone: {
    name: '分區系統排孔 (上下首孔64 / 32mm步進)',
    badge: '分區排孔',
    description: '依空間上下緣起算首孔距，每 32mm 向中心步進；最中間不足 64mm 保留並補中心孔（新孔距 < 32mm 改單開中心）',
    fields: [
      { key: 'zone_start_y', label: '空間下緣起算 Y (mm)', min: 0, max: 2400 },
      { key: 'zone_height', label: '空間淨高 (mm)', min: 40, max: 2400 },
      { key: 'top_offset', label: '上方首孔距上緣 (mm)', min: 16, max: 300 },
      { key: 'bottom_offset', label: '下方首孔距下緣 (mm)', min: 16, max: 300 },
      { key: 'pin_pitch', label: '步進間距 (mm)', min: 16, max: 128, isSizing: true },
      { key: 'mid_threshold', label: '中心補孔閾值 (mm)', min: 32, max: 200, isSizing: true },
      { key: 'min_pair_gap', label: '新增兩孔最小間距 (mm)', min: 16, max: 128, isSizing: true },
      { key: 'row_count', label: '排數 (1~5)', min: 1, max: 5 },
      { key: 'front_offset', label: '起邊距 (mm)', min: 15, max: 300 },
      { key: 'rear_offset', label: '終邊距 (mm)', min: 15, max: 300 },
      { key: 'pin_dia', label: '隔板粒孔徑 Ø (mm)', min: 3, max: 8, isSizing: true },
      { key: 'pin_depth', label: '隔板粒孔深 D (mm)', min: 6, max: 18, isSizing: true },
    ],
  },
  fixed_shelf_connector: {
    name: '固隔器 (Ø20×D13.5)',
    badge: '固隔器',
    description: '背面(底面) Ø20×D13.5 固隔器孔（端距 9.7mm、前後緣距 36mm）',
    fields: [
      { key: 'edge_offset', label: '圓心距端邊 (mm)', min: 5, max: 50, step: 0.1 },
      { key: 'front_offset', label: '首孔距起邊 (mm)', min: 15, max: 300 },
      { key: 'rear_offset', label: '末孔距終邊 (mm)', min: 15, max: 300 },
      { key: 'hole_dia', label: '固隔器孔徑 Ø (mm)', min: 10, max: 30, isSizing: true },
      { key: 'hole_depth', label: '固隔器孔深 D (mm)', min: 6, max: 18, step: 0.5, isSizing: true },
    ],
  },
  custom_hole: {
    name: '自訂自由單孔',
    badge: '自訂孔',
    description: '於指定面自訂 X/Y 座標、孔徑 Ø 與深度 D',
    fields: [
      { key: 'x', label: '座標 X / 沿邊位置 (mm)', min: 10, max: 2400 },
      { key: 'y', label: '座標 Y (mm)', min: 10, max: 2400 },
      { key: 'diameter', label: '孔徑 Ø (mm)', min: 2, max: 50, isSizing: true },
      { key: 'depth', label: '孔深 D (mm)', min: 3, max: 50, isSizing: true },
    ],
  },
};

/**
 * 計算分區系統排孔相對於空間下緣的 Y 座標陣列 (mm)
 * 規則：
 * 1. 下方第一孔距下緣 bottomOffsetMm (預設 64)、上方第一孔距上緣 topOffsetMm (預設 64)
 * 2. 往空間中心每 pitchMm (預設 32) 新增一對孔；若新增兩孔距離 < minPairGapMm (預設 32) 則取消該兩孔並改於兩孔中心開一孔
 * 3. 當最終保留之最中間兩孔間距 < midThresholdMm (預設 64) 時，該兩孔保留並取中心再開一孔
 */
export interface ZoneLineBoringSpec {
  spaceHeightMm: number;
  topOffsetMm?: number;
  bottomOffsetMm?: number;
  pitchMm?: number;
  midThresholdMm?: number;
  minPairGapMm?: number;
}

export function computeZoneLineBoringOffsets(spec: ZoneLineBoringSpec): number[] {
  const H = spec.spaceHeightMm;
  if (H < 20) return [];

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const topOff = Math.max(4, spec.topOffsetMm ?? 64);
  const botOff = Math.max(4, spec.bottomOffsetMm ?? 64);
  const pitch = Math.max(8, spec.pitchMm ?? 32);
  const midThreshold = Math.max(8, spec.midThresholdMm ?? 64);
  const minPairGap = Math.max(4, spec.minPairGapMm ?? 32);

  let b = botOff;
  let t = H - topOff;

  if (t - b < minPairGap) {
    const mid = Math.max(2, Math.min(H - 2, (b + t) / 2));
    return [round2(mid)];
  }

  const bottomList: number[] = [b];
  const topList: number[] = [t];
  let centerHole: number | null = null;

  while (t - b >= midThreshold) {
    const nextB = b + pitch;
    const nextT = t - pitch;
    if (nextT - nextB < minPairGap) {
      centerHole = (nextB + nextT) / 2;
      break;
    }
    b = nextB;
    t = nextT;
    bottomList.push(b);
    topList.push(t);
  }

  if (centerHole === null && t - b > 0 && t - b < midThreshold) {
    centerHole = (b + t) / 2;
  }

  const result = [
    ...bottomList,
    ...(centerHole !== null ? [centerHole] : []),
    ...topList.reverse(),
  ];
  return result.map(round2);
}

export function computeLineBoringColumns(
  panelWidthMm: number,
  frontOffsetMm: number,
  rearOffsetMm: number,
  rowCount: number,
  singleRowEnd: 0 | 1 = 0,
): number[] {
  const count = Math.max(1, Math.round(rowCount));
  const xStart = Math.max(5, Math.min(panelWidthMm - 5, frontOffsetMm));
  const xEnd = Math.max(5, Math.min(panelWidthMm - 5, panelWidthMm - rearOffsetMm));
  if (count === 1) {
    return [Math.round((singleRowEnd === 1 ? xEnd : xStart) * 100) / 100];
  }
  if (Math.abs(xEnd - xStart) < 1) {
    return [Math.round(xStart * 100) / 100];
  }
  const cols: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = xStart + (i * (xEnd - xStart)) / (count - 1);
    cols.push(Math.round(x * 100) / 100);
  }
  return cols;
}

/**
 * 依桶身可用內深自動匹配最大可用三節緩衝滑軌規格（每 50mm 一級：25 / 30 / 35 / 40 / 45 / 50 CM）
 */
export function selectDrawerSlideSpec(usableInnerDepthMm: number): {
  lengthMm: 250 | 300 | 350 | 400 | 450 | 500;
  cm: number;
  code: string;
  name: string;
} {
  const steps: Array<500 | 450 | 400 | 350 | 300 | 250> = [500, 450, 400, 350, 300, 250];
  const clearance = 15;
  const matched = steps.find((s) => s <= usableInnerDepthMm - clearance) ?? 250;
  const cm = matched / 10;

  return {
    lengthMm: matched,
    cm,
    code: `H08RW_H90${cm}`,
    name:
      cm === 25
        ? '25CM湖林緩衝三節式滑軌'
        : `${cm}CM川湖三節式緩衝滑軌`,
  };
}

export function createDefaultHardwareGroup(
  kind: HardwareGroupKind,
  recipe: PanelRecipe,
  edge: EdgeSide = 'left',
  opts?: {
    rowY?: number;
    hingeAnchor?: 0 | 1; // 1 = 距頂(↓), 0 = 距底(↑)
    hingeOffset?: number;
    hingeBrand?: HingeBrandSystem;
    hingeDowel?: HingeDowelOption;
  },
): HardwarePlacementGroup {
  const id = `hw-${kind}-${Math.random().toString(36).slice(2, 8)}`;
  const meta = HARDWARE_KIND_META[kind];
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const T = recipe.dimensions.thickness;

  const dd = getFactoryConfig().hardware.drillingDefaults;
  const baseParams: Record<string, number> = {
    front_offset: dd.jointFrontOffsetMm,
    rear_offset: dd.jointRearOffsetMm,
    dowel_spacing: dd.jointDowelSpacingMm,
    mate_offset_x: 0,
    mate_offset_y: 0,
    backset: dd.kdBacksetMm,
    cam_dia: dd.kdCamDiaMm,
    cam_depth: dd.kdCamDepthMm,
    bolt_side_dia: kind === 'joint_k2_horiz' ? 3 : dd.kdBoltDiaMm,
    bolt_side_depth: kind === 'joint_k3_horiz' ? 32 : kind === 'joint_k2_horiz' ? 20 : dd.kdBoltDepthMm,
    dowel_dia: dd.dowelDiaMm,
    dowel_side_depth: dd.dowelSideDepthMm,
    dowel_face_depth: dd.dowelFaceDepthMm,
    side_main_dia: kind === 'joint_k2_side' ? 3 : kind === 'joint_k3_side' ? 8 : 5,
    side_main_depth: kind === 'joint_k2_side' ? T : 14,
    eq_count: 3,
    row_y: opts?.rowY ?? Math.round(L / 2),
  };

  if (kind === 'hinge_cup') {
    const brand = opts?.hingeBrand ?? 'GRASS_52';
    const dowelOpt = opts?.hingeDowel ?? 'doweled_10';
    const anchor = opts?.hingeAnchor ?? 1;
    const offset = opts?.hingeOffset ?? 78;

  return {
      id,
      kind,
      label: `${anchor === 1 ? '↓' : '↑'}${offset}mm 鉸鍊`,
      edge,
      face: 'back',
      params: {
        hinge_anchor: anchor,
        hinge_offset_from_end: offset,
        edge_margin: dd.hingeEdgeMarginMm,
        cup_dia: dd.hingeCupDiaMm,
        cup_depth: T <= 12 ? 10 : dd.hingeCupDepthMm,
        pitch_b: brand === 'BLUM_45' ? 45 : 52,
        small_offset_x: brand === 'BLUM_45' ? 9.5 : 6,
        small_dia: dowelOpt === 'doweled_10' ? 10 : dowelOpt === 'screw_3' ? 3 : 0,
        small_depth: T <= 12 ? 10 : dd.hingeSmallDepthMm,
      },
    };
  }

  if (kind === 'shelf_pin_row') {

  return {
      id,
      kind,
      label: `隔板粒排孔 (Y=${opts?.rowY ?? Math.round(L / 2)})`,
      edge,
      face: 'front',
      params: {
        row_y: opts?.rowY ?? Math.round(L / 2),
        front_offset: dd.zonePinFrontOffsetMm,
        rear_offset: dd.zonePinRearOffsetMm,
        pin_pitch: dd.zonePinPitchMm,
        pin_count: 3,
        pin_dia: dd.zonePinDiaMm,
        pin_depth: dd.zonePinDepthMm,
      },
    };
  }

  if (kind === 'shelf_pin_zone') {
    return {
      id,
      kind,
      label: '分區系統排孔',
      edge,
      face: 'front',
      params: {
        zone_start_y: 18,
        zone_height: Math.max(40, L - 36),
        top_offset: dd.zonePinTopOffsetMm,
        bottom_offset: dd.zonePinBottomOffsetMm,
        pin_pitch: dd.zonePinPitchMm,
        mid_threshold: 64,
        min_pair_gap: 32,
        row_count: 2,
        front_offset: dd.zonePinFrontOffsetMm,
        rear_offset: dd.zonePinRearOffsetMm,
        single_row_end: 0,
        pin_dia: dd.zonePinDiaMm,
        pin_depth: dd.zonePinDepthMm,
      },
    };
  }

  if (kind === 'fixed_shelf_connector') {
    return {
      id,
      kind,
      label: '固隔器 (雙端)',
      edge,
      face: 'back',
      params: {
        edge_offset: 9.7,
        front_offset: 36,
        rear_offset: 36,
        hole_dia: 20,
        hole_depth: 13.5,
      },
    };
  }

  if (kind === 'custom_hole') {
    return {
      id,
      kind,
      label: '自訂自由單孔',
      edge,
      face: 'front',
      params: {
        x: Math.round(W / 2),
        y: Math.round(L / 2),
        diameter: 8,
        depth: Math.min(14, Math.max(5, T - 4)),
        is_through: 0,
      },
    };
  }


  return {
    id,
    kind,
    label: `${meta.badge} (${edge})`,
    edge,
    face: 'front',
    params: baseParams,
  };
}

function computeFrontRearPositions(
  spanLen: number,
  frontOffset: number,
  rearOffset: number,
  dowelSpacing: number,
  swapDowel = false,
): { mainPositions: number[]; dowelPositions: number[] } {
  const outerFront = frontOffset;
  const innerFront = frontOffset + dowelSpacing;
  const outerRear = spanLen - rearOffset;
  const innerRear = spanLen - rearOffset - dowelSpacing;

  const mainFront = swapDowel ? innerFront : outerFront;
  const dowelFront = swapDowel ? outerFront : innerFront;
  const mainRear = swapDowel ? innerRear : outerRear;
  const dowelRear = swapDowel ? outerRear : innerRear;

  if (spanLen < 180) {

  return {
      mainPositions: [mainFront],
      dowelPositions: [dowelFront],
    };
  }

  return {
    mainPositions: [mainFront, mainRear],
    dowelPositions: [dowelFront, dowelRear],
  };
}

function computeEqPositions(
  spanLen: number,
  frontOffset: number,
  rearOffset: number,
  count: number,
): number[] {
  const n = Math.max(2, Math.round(count));
  const start = frontOffset;
  const end = Math.max(start + 20, spanLen - rearOffset);
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    pts.push(Math.round((start + ((end - start) * i) / (n - 1)) * 10) / 10);
  }
  return pts;
}

/**
 * 將板件上的結合五金群組展開為六面鑽孔位清單 (ExpandedDrillHole[])
 */
export function expandHardwareHoles(recipe: PanelRecipe): ExpandedDrillHole[] {
  const groups = recipe.hardware_groups ?? [];
  const holes: ExpandedDrillHole[] = [];
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const T = recipe.dimensions.thickness;

  for (const g of groups) {
    const p = g.params;

    if (
      g.kind === 'joint_k1_horiz' ||
      g.kind === 'joint_k2_horiz' ||
      g.kind === 'joint_k3_horiz' ||
      g.kind === 'joint_k4_horiz'
    ) {
      const isLeftOrRight = g.edge === 'left' || g.edge === 'right';
      const span = isLeftOrRight ? L : W;
      const surface: DrillSurface = g.edge;
      const frontOff = p.front_offset ?? 37;
      const rearOff = p.rear_offset ?? 37;
      const spacing = p.dowel_spacing ?? 32;
      const edgeZOffset =
        p.z_from_face !== undefined
          ? g.face === 'back'
            ? -(T / 2 - p.z_from_face)
            : T / 2 - p.z_from_face
          : 0;

      if (g.kind === 'joint_k4_horiz') {
        const eqPts = computeEqPositions(span, frontOff, rearOff, p.eq_count ?? 3);
        eqPts.forEach((pos, idx) => {
          holes.push({
            id: `${g.id}-dowel-${idx}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel: 'K4 木榫側鑽',
            surface,
            x: isLeftOrRight ? (g.edge === 'left' ? 0 : W) : pos,
            y: isLeftOrRight ? pos : g.edge === 'bottom' ? 0 : L,
            zOffset: edgeZOffset,
            diameter: p.dowel_dia ?? 8,
            depth: p.dowel_side_depth ?? 20,
            isThrough: false,
            colorHex: '#f59e0b',
          });
        });
      } else {
        const { mainPositions, dowelPositions } = computeFrontRearPositions(
          span,
          frontOff,
          rearOff,
          spacing,
          (p.swap_dowel ?? 0) !== 0,
        );
        const enableMain = (p.enable_main ?? 1) !== 0;
        const enableDowel = (p.enable_dowel ?? 1) !== 0;

        if (enableMain) mainPositions.forEach((pos, idx) => {
          holes.push({
            id: `${g.id}-side-main-${idx}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel:
              g.kind === 'joint_k1_horiz'
                ? 'K1 連桿側鑽'
                : g.kind === 'joint_k2_horiz'
                  ? 'K2 螺絲側鑽'
                  : 'K3 快結側鑽',
            surface,
            x: isLeftOrRight ? (g.edge === 'left' ? 0 : W) : pos,
            y: isLeftOrRight ? pos : g.edge === 'bottom' ? 0 : L,
            zOffset: edgeZOffset,
            diameter: p.bolt_side_dia ?? (g.kind === 'joint_k2_horiz' ? 3 : 8),
            depth:
              p.bolt_side_depth ??
              (g.kind === 'joint_k3_horiz' ? 32 : g.kind === 'joint_k2_horiz' ? 20 : 24),
            isThrough: false,
            colorHex: '#38bdf8',
          });

          if (g.kind === 'joint_k1_horiz') {
            const backset = p.backset ?? 32;
            const camX = isLeftOrRight
              ? g.edge === 'left'
                ? backset
                : W - backset
              : pos;
            const camY = isLeftOrRight
              ? pos
              : g.edge === 'bottom'
                ? backset
                : L - backset;
            holes.push({
              id: `${g.id}-cam-${idx}`,
              groupId: g.id,
              groupLabel: g.label,
              roleLabel: 'K1 KD偏心輪立鑽',
              surface: g.face,
              x: camX,
              y: camY,
              zOffset: 0,
              diameter: p.cam_dia ?? 15,
              depth: p.cam_depth ?? 14,
              isThrough: false,
              colorHex: '#ef4444',
            });
          }
        });

        if (enableDowel) dowelPositions.forEach((pos, idx) => {
          holes.push({
            id: `${g.id}-side-dowel-${idx}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel: '木榫側鑽',
            surface,
            x: isLeftOrRight ? (g.edge === 'left' ? 0 : W) : pos,
            y: isLeftOrRight ? pos : g.edge === 'bottom' ? 0 : L,
            zOffset: edgeZOffset,
            diameter: p.dowel_dia ?? 8,
            depth: p.dowel_side_depth ?? 20,
            isThrough: false,
            colorHex: '#f59e0b',
          });
        });
      }
    }

    if (
      g.kind === 'joint_k1_side' ||
      g.kind === 'joint_k2_side' ||
      g.kind === 'joint_k3_side' ||
      g.kind === 'joint_k4_side'
    ) {
      const isAlongY = g.edge === 'left' || g.edge === 'right';
      const span = isAlongY ? L : W;
      const rowY = p.row_y ?? L / 2;
      const colX = g.edge === 'left' ? (p.col_x ?? 9) : W - (p.col_x ?? 9);
      const frontOff = p.front_offset ?? 37;
      const rearOff = p.rear_offset ?? 37;
      const spacing = p.dowel_spacing ?? 32;

      if (g.kind === 'joint_k4_side') {
        const eqPts = computeEqPositions(span, frontOff, rearOff, p.eq_count ?? 3);
        eqPts.forEach((pos, idx) => {
          holes.push({
            id: `${g.id}-face-dowel-${idx}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel: 'K4 木榫立鑽',
            surface: g.face,
            x: isAlongY ? colX : pos,
            y: isAlongY ? pos : rowY,
            zOffset: 0,
            diameter: p.dowel_dia ?? 8,
            depth: p.dowel_face_depth ?? 14,
            isThrough: false,
            colorHex: '#f59e0b',
          });
        });
      } else {
        const { mainPositions, dowelPositions } = computeFrontRearPositions(
          span,
          frontOff,
          rearOff,
          spacing,
          (p.swap_dowel ?? 0) !== 0,
        );
        const enableMain = (p.enable_main ?? 1) !== 0;
        const enableDowel = (p.enable_dowel ?? 1) !== 0;
        const isThrough = g.kind === 'joint_k2_side';
        if (enableMain) mainPositions.forEach((pos, idx) => {
          holes.push({
            id: `${g.id}-face-main-${idx}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel:
              g.kind === 'joint_k1_side'
                ? 'K1 KD連桿立鑽'
                : g.kind === 'joint_k2_side'
                  ? 'K2 螺絲穿透孔'
                  : 'K3 快結立鑽',
            surface: g.face,
            x: isAlongY ? colX : pos,
            y: isAlongY ? pos : rowY,
            zOffset: 0,
            diameter:
              p.side_main_dia ?? (g.kind === 'joint_k2_side' ? 3 : g.kind === 'joint_k3_side' ? 8 : 5),
            depth: isThrough ? T : (p.side_main_depth ?? 14),
            isThrough,
            colorHex: '#38bdf8',
          });
        });

        if (enableDowel) dowelPositions.forEach((pos, idx) => {
          holes.push({
            id: `${g.id}-face-dowel-${idx}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel: '木榫立鑽',
            surface: g.face,
            x: isAlongY ? colX : pos,
            y: isAlongY ? pos : rowY,
            zOffset: 0,
            diameter: p.dowel_dia ?? 8,
            depth: p.dowel_face_depth ?? 14,
            isThrough: false,
            colorHex: '#f59e0b',
          });
        });
      }
    }

    if (g.kind === 'hinge_cup') {
      const anchor = p.hinge_anchor ?? 1;
      const offsetFromEnd = p.hinge_offset_from_end ?? 78;
      const cupDia = p.cup_dia ?? 35;
      const cupDepth = p.cup_depth ?? 13.1;
      const edgeMargin = p.edge_margin ?? 5.5;
      const centerDistFromEdge = edgeMargin + cupDia / 2;

      const cupY = anchor === 1 ? L - offsetFromEnd : offsetFromEnd;
      const isLeft = g.edge === 'left';
      const cupX = isLeft ? centerDistFromEdge : W - centerDistFromEdge;

      holes.push({
        id: `${g.id}-cup`,
        groupId: g.id,
        groupLabel: g.label,
        roleLabel: `鉸杯孔 Ø${cupDia}`,
        surface: g.face,
        x: cupX,
        y: cupY,
        zOffset: 0,
        diameter: cupDia,
        depth: cupDepth,
        isThrough: false,
        colorHex: '#a855f7',
      });

      const smallDia = p.small_dia ?? 10;
      if (smallDia > 0) {
        const pitchB = p.pitch_b ?? 52;
        const smallOffX = p.small_offset_x ?? 6;
        const smallDepth = p.small_depth ?? 12.1;
        const smallX = isLeft ? cupX + smallOffX : cupX - smallOffX;

        [-pitchB / 2, pitchB / 2].forEach((dy, idx) => {
          holes.push({
            id: `${g.id}-small-${idx}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel: smallDia >= 8 ? `有束小孔 Ø${smallDia}` : `無束小孔 Ø${smallDia}`,
            surface: g.face,
            x: smallX,
            y: cupY + dy,
            zOffset: 0,
            diameter: smallDia,
            depth: smallDepth,
            isThrough: false,
            colorHex: '#c084fc',
          });
        });
      }
    }

    if (g.kind === 'shelf_pin_row') {
      const rowY = p.row_y ?? L / 2;
      const frontOff = p.front_offset ?? 37;
      const rearOff = p.rear_offset ?? 37;
      const pitch = p.pin_pitch ?? 32;
      const count = Math.max(1, Math.round(p.pin_count ?? 3));
      const dia = p.pin_dia ?? 5;
      const depth = p.pin_depth ?? 12;
      const halfIdx = (count - 1) / 2;

      const xCols = W >= 160 ? [frontOff, W - rearOff] : [frontOff];
      xCols.forEach((xPos, cIdx) => {
        for (let i = 0; i < count; i++) {
          const yPos = rowY + (i - halfIdx) * pitch;
          holes.push({
            id: `${g.id}-pin-${cIdx}-${i}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel: '隔板粒排孔 Ø5',
            surface: g.face,
            x: xPos,
            y: yPos,
            zOffset: 0,
            diameter: dia,
            depth,
            isThrough: false,
            colorHex: '#10b981',
          });
        }
      });
    }

    if (g.kind === 'shelf_pin_zone') {
      const startY = p.zone_start_y ?? 0;
      const zoneH = Math.max(20, p.zone_height ?? L);
      const yOffsets = computeZoneLineBoringOffsets({
        spaceHeightMm: zoneH,
        topOffsetMm: p.top_offset ?? 64,
        bottomOffsetMm: p.bottom_offset ?? 64,
        pitchMm: p.pin_pitch ?? 32,
        midThresholdMm: p.mid_threshold ?? 64,
        minPairGapMm: p.min_pair_gap ?? 32,
      });
      const xCols = computeLineBoringColumns(
        W,
        p.front_offset ?? 37,
        p.rear_offset ?? 37,
        p.row_count ?? 2,
        (p.single_row_end ?? 0) >= 1 ? 1 : 0,
      );
      const dia = p.pin_dia ?? 5;
      const depth = p.pin_depth ?? 12;

      xCols.forEach((xPos, cIdx) => {
        yOffsets.forEach((yOff, rIdx) => {
          holes.push({
            id: `${g.id}-zpin-${cIdx}-${rIdx}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel: '分區排孔 Ø5',
            surface: g.face,
            x: xPos,
            y: Math.round((startY + yOff) * 100) / 100,
            zOffset: 0,
            diameter: dia,
            depth,
            isThrough: false,
            colorHex: '#10b981',
          });
        });
      });
    }

    if (g.kind === 'fixed_shelf_connector') {
      const isLeftOrRight = g.edge === 'left' || g.edge === 'right';
      const span = isLeftOrRight ? L : W;
      const edgeOff = p.edge_offset ?? 9.7;
      const frontOff = p.front_offset ?? 36;
      const rearOff = p.rear_offset ?? 36;
      const dia = p.hole_dia ?? 20;
      const depth = p.hole_depth ?? 13.5;
      const yPts = span >= 160 ? [frontOff, span - rearOff] : [span / 2];
      const xPts = isLeftOrRight ? [edgeOff, W - edgeOff] : [edgeOff, L - edgeOff];

      xPts.forEach((xEdge, ei) => {
        yPts.forEach((pos, pi) => {
          holes.push({
            id: `${g.id}-fsc-${ei}-${pi}`,
            groupId: g.id,
            groupLabel: g.label,
            roleLabel: `固隔器 Ø${dia}`,
            surface: g.face,
            x: isLeftOrRight ? xEdge : pos,
            y: isLeftOrRight ? pos : xEdge,
            zOffset: 0,
            diameter: dia,
            depth,
            isThrough: false,
            colorHex: '#ec4899',
          });
        });
      });
    }

    if (g.kind === 'custom_hole') {
      const isThrough = Boolean(p.is_through);
      holes.push({
        id: `${g.id}-custom`,
        groupId: g.id,
        groupLabel: g.label,
        roleLabel: isThrough ? '自訂貫穿孔' : '自訂盲孔',
        surface: g.face,
        x: p.x ?? W / 2,
        y: p.y ?? L / 2,
        zOffset: 0,
        diameter: p.diameter ?? 8,
        depth: isThrough ? T : (p.depth ?? 14),
        isThrough,
        colorHex: '#22d3ee',
      });
    }
  }

  return holes;
}

/**
 * 依門板鑽孔模板、門高、斜把避讓、門片下凸延伸與寬重門雙鉸鍊補強自動生成鉸鍊孔群組
 */
export function buildDoorHingeGroups(
  doorHeightMm: number,
  doorThicknessMm: number,
  hingeEdge: EdgeSide,
  preset: DoorDrillPreset,
  brand: HingeBrandSystem,
  dowelOpt: HingeDowelOption,
  opts?: {
    doorWidthMm?: number;
    handleType?: DoorHandleType;
    bottomExtendMm?: number;
    doubleTopHinge?: boolean;
  },
): HardwarePlacementGroup[] {
  let topFirst = preset === 'sink_238_78' ? 238 : 78;
  let bottomFirst = preset === 'hood_78_150' ? 150 : 78;

  // 斜把避讓與門片下凸補償（如 11/12_吊櫃 上斜把 ↓90 ↑78；14/15_吊櫃 下斜把+下凸 ↓78 ↑98）
  if (opts?.handleType === 'bevel_top_zd') {
    topFirst = Math.max(90, topFirst);
  }
  if (opts?.bottomExtendMm && opts.bottomExtendMm > 0) {
    bottomFirst += opts.bottomExtendMm;
  }
  if (opts?.handleType === 'bevel_bottom_zd') {
    bottomFirst = Math.max(98, bottomFirst);
  }

  const baseCount =
    doorHeightMm >= 2150
      ? 5
      : doorHeightMm >= 1600
        ? 4
        : doorHeightMm >= 1000
          ? 3
          : 2;

  const needDoubleTop =
    Boolean(opts?.doubleTopHinge) ||
    ((opts?.doorWidthMm ?? 0) >= 600 && doorHeightMm >= 2000);

  const mockRecipe: PanelRecipe = {
    part_id: 'tmp',
    part_name: 'tmp',
    part_role: 'door',
    material_code: 'ER708',
    base_shape: 'rectangle',
    dimensions: { length: doorHeightMm, width: opts?.doorWidthMm ?? 400, thickness: doorThicknessMm },
    grain: 'vertical',
    edge_banding: { top: 2, bottom: 2, left: 2, right: 2 },
    features: [],
  };

  const placements: Array<{ anchor: 0 | 1; offset: number }> = [
    { anchor: 1, offset: topFirst },
  ];

  if (needDoubleTop) {
    placements.push({ anchor: 1, offset: topFirst + 96 });
  }

  const innerCount = Math.max(0, baseCount - 2 - (needDoubleTop ? 1 : 0));
  const spanStart = needDoubleTop ? topFirst + 96 : topFirst;
  const span = Math.max(100, doorHeightMm - spanStart - bottomFirst);
  for (let i = 1; i <= innerCount; i++) {
    const distFromTop = Math.round(spanStart + (span * i) / (innerCount + 1));
    const distFromBottom = doorHeightMm - distFromTop;
    if (distFromTop <= distFromBottom) {
      placements.push({ anchor: 1, offset: distFromTop });
    } else {
      placements.push({ anchor: 0, offset: distFromBottom });
    }
  }

  placements.push({ anchor: 0, offset: bottomFirst });

  return placements.map((pl) =>
    createDefaultHardwareGroup('hinge_cup', mockRecipe, hingeEdge, {
      hingeAnchor: pl.anchor,
      hingeOffset: pl.offset,
      hingeBrand: brand,
      hingeDowel: dowelOpt,
    }),
  );
}

/**
 * 生成符合《門板單》規範的鉸鍊座標備註字串（如 ↓78 ↑78 或 ↓75 ↓715 ↑718 ↑78 35單孔.）
 */
export function formatDoorHingeRemark(recipe: PanelRecipe): string {
  const hinges = (recipe.hardware_groups ?? []).filter((g) => g.kind === 'hinge_cup');
  if (hinges.length === 0) return '';

  const tokens = hinges.map((h) => {
    const anchor = (h.params.hinge_anchor ?? 1) === 1 ? '↓' : '↑';
    const off = Math.round(h.params.hinge_offset_from_end ?? 78);
    return `${anchor}${off}`;
  });

  const isCupOnly = hinges.some((h) => (h.params.small_dia ?? 10) === 0);
  return `${tokens.join(' ')}${isCupOnly ? ' 35單孔.' : ''}`;
}

/**
 * 統計單櫃結合五金、安裝五金與花色耗材，套用《零配件》Math.floor(baseQty * 0.1) 無條件捨去備品公式
 */
export function calculateCabinetAccessoriesBom(
  panels: CabinetPanelNode[],
  config: CabinetConfig,
): AccessoryBomLine[] {
  let hingeCount = 0;
  let kdCount = 0;
  let dowelCount = 0;
  let screwK2Count = 0;
  let quickScrewK3Count = 0;
  let fixedShelfConnCount = 0;
  let shelfCount = 0;
  let aluDoorCount = 0;
  let drawerFrontCount = 0;
  let maxDrawerSideLen = 0;
  let curvedWallPanel: PanelRecipe | null = null;
  const kdByMaterial = new Map<string, number>();
  const usedMaterials = new Set<string>();

  for (const { recipe } of panels) {
    const qty = recipe.quantity ?? 1;
    usedMaterials.add(recipe.material_code);

    if (recipe.part_id.startsWith('03-') || recipe.part_name.includes('活隔') || recipe.part_name.includes('活動層板')) {
      shelfCount += qty;
    }
    if (
      (recipe.part_id.startsWith('08-') && /DF\d*$/.test(recipe.part_id)) ||
      recipe.part_name.includes('抽頭') ||
      recipe.part_name.includes('抽屜面板')
    ) {
      drawerFrontCount += qty;
    }
    if (recipe.part_name.includes('抽牆左')) {
      const sideLen = Math.max(recipe.dimensions.length, recipe.dimensions.width);
      maxDrawerSideLen = Math.max(maxDrawerSideLen, sideLen);
    }
    if (recipe.part_role === 'door' && recipe.door_style === 'alu_glass') {
      aluDoorCount += qty;
    }
    if (recipe.base_shape === 'curved_wall') {
      curvedWallPanel = recipe;
    }

    for (const g of recipe.hardware_groups ?? []) {
      const span =
        g.edge === 'left' || g.edge === 'right'
          ? recipe.dimensions.length
          : recipe.dimensions.width;
      const pairCount = (span < 180 ? 1 : 2) * qty;

      if (g.kind === 'hinge_cup') {
        hingeCount += qty;
      } else if (g.kind === 'joint_k1_horiz') {
        kdCount += pairCount;
        dowelCount += pairCount;
        kdByMaterial.set(
          recipe.material_code,
          (kdByMaterial.get(recipe.material_code) ?? 0) + pairCount,
        );
      } else if (g.kind === 'joint_k2_horiz') {
        screwK2Count += pairCount;
        dowelCount += pairCount;
      } else if (g.kind === 'joint_k3_horiz') {
        quickScrewK3Count += pairCount;
        dowelCount += pairCount;
      } else if (g.kind === 'joint_k4_horiz') {
        dowelCount += Math.max(2, Math.round(g.params.eq_count ?? 3)) * qty;
      } else if (g.kind === 'fixed_shelf_connector') {
        fixedShelfConnCount += pairCount * 2;
      }
    }
  }

  const lines: AccessoryBomLine[] = [];

  const addWithSpare = (
    code: string,
    name: string,
    baseQty: number,
    with10PercentFloorSpare: boolean,
    remark?: string,
  ) => {
    if (baseQty <= 0) return;
    const rule = getAccessoryRule(code);
    const rate = rule ? rule.spareRate : with10PercentFloorSpare ? 0.1 : 0;
    const spareQty = rate > 0 ? Math.floor(baseQty * rate) : 0;
    const totalQty = baseQty + spareQty;
    lines.push({
      code,
      name: rule?.name && !code.startsWith('H02RW_') && !code.startsWith('H42RW_order') ? rule.name : name,
      baseQty,
      spareQty,
      totalQty,
      displayFormula: rate > 0 ? `${baseQty}+${spareQty}=${totalQty}` : `${totalQty}`,
      remark: remark ?? rule?.remark,
    });
  };

  if (hingeCount > 0) {
    const brandName = config.hingeBrand === 'BLUM_45' ? 'BLUM' : 'GRASS';
    const dowelName =
      config.hingeDowel === 'doweled_10'
        ? '有束'
        : config.hingeDowel === 'screw_3'
          ? '無束'
          : '35單孔';
    addWithSpare(
      'H02RW_B903608',
      `${brandName}_6分_${dowelName}_內建緩衝鉸鍊`,
      hingeCount,
      false,
    );
  }

  const totalDrawers = Math.max(config.drawerCount, drawerFrontCount);
  if (totalDrawers > 0) {
    const backMode = config.backPanelMode ?? (config.hasBackPanel ? 'grooved_8mm' : 'none');
    const usableD =
      maxDrawerSideLen > 0
        ? maxDrawerSideLen + 16
        : backMode === 'grooved_8mm'
          ? config.depthMm - 29
          : backMode === 'thick_flush'
            ? config.depthMm - config.carcassThicknessMm
            : config.depthMm - 10;
    const slideSpec = selectDrawerSlideSpec(usableD);
    addWithSpare(slideSpec.code, slideSpec.name, totalDrawers, false);
    addWithSpare('H42RW_7014016', '平頭螺絲4x16', totalDrawers * 4, false, '抽頭/滑軌固定');
  }

  if (config.isWallHung) {
    addWithSpare('H42RW_2803', '六角螺絲', 2, false, '梅花釘');
    addWithSpare('H42RW_2808_G', '六角螺絲_灰', 2, false, '梅花釘飾蓋');
  } else if (config.plinthHeightMm > 0) {
    if (config.plinthHeightMm >= 120) {
      addWithSpare('H15RW_2532A', '12CM調整腳平座', 4, false);
    } else {
      addWithSpare('H15RW_2530A', '10CM調整腳平座', 4, false);
    }
  }

  if (aluDoorCount > 0) {
    addWithSpare(
      'H42RW_ALU_DOOR',
      '鋁框玻璃門訂製 (含5mm強化灰玻)',
      aluDoorCount,
      false,
      '外購/訂製項目',
    );
  }

  if (config.golaCutoutEnabled) {
    addWithSpare(
      'H42RW_GOLA_C',
      `免把手 C/L 型鋁槽 (${config.widthMm}mm)`,
      1,
      false,
      '對應側板 19×61 凹槽',
    );
  }

  if (curvedWallPanel && curvedWallPanel.curved_wall_spec) {
    const sp = curvedWallPanel.curved_wall_spec;
    addWithSpare(
      'H42RW_order001',
      `圓弧壁板/${curvedWallPanel.material_code}/R${sp.outer_radius}/W${sp.wing_a}*D${sp.wing_b}*H${curvedWallPanel.dimensions.length}`,
      1,
      false,
      '新弘. 外購訂購品',
    );
  }

  if (shelfCount > 0) {
    addWithSpare('H42RW_DJ001S', '隔板粒', shelfCount * 4, true);
  }
  if (fixedShelfConnCount > 0) {
    addWithSpare('H42RW_FH002S', '固隔器_金屬', fixedShelfConnCount, true);
  }

  addWithSpare('H42RW_KD001S', 'KD', kdCount, true);
  addWithSpare('H42RW_7014332', '平頭螺絲4.3x32', screwK2Count, true, '結櫃螺絲');
  addWithSpare('H42RW_QK008S', '快速結合螺絲組', quickScrewK3Count, true);
  addWithSpare('H42RW_SC001W', '木榫', dowelCount, true);

  for (const mat of usedMaterials) {
    const spec = MATERIAL_PALETTE[mat];
    const suffix = spec?.textureCode ? `${mat}_${spec.textureCode}` : mat;
    addWithSpare(`H42RW_81000010_${suffix}`, `補土筆_${mat}`, 1, false);
    const matKd = kdByMaterial.get(mat) ?? (kdCount > 0 && mat === config.carcassMaterialCode ? kdCount : 0);
    if (matKd >= 20) {
      addWithSpare(
        `H42RW_KDB_${suffix}`,
        `KD孔蓋_無背膠_${mat}_(30片包裝)`,
        Math.ceil(matKd / 30),
        false,
      );
    } else if (matKd > 0) {
      addWithSpare(
        `H42RW_KDA_${suffix}`,
        `KD孔蓋_無背膠_${mat}`,
        Math.ceil(matKd / 10) * 10,
        false,
      );
    }
  }

  return lines;
}

export function getJointHorizKind(method: CarcassJointMethod): HardwareGroupKind {
  return method === 'K1'
    ? 'joint_k1_horiz'
    : method === 'K2'
      ? 'joint_k2_horiz'
      : method === 'K3'
        ? 'joint_k3_horiz'
        : 'joint_k4_horiz';
}

export function getJointSideKind(method: CarcassJointMethod): HardwareGroupKind {
  return method === 'K1'
    ? 'joint_k1_side'
    : method === 'K2'
      ? 'joint_k2_side'
      : method === 'K3'
        ? 'joint_k3_side'
        : 'joint_k4_side';
}

export type HardwareQuickPresetId =
  | 'k1_both_ends'
  | 'k1_left_end'
  | 'k1_right_end'
  | 'shelf_pins_center'
  | 'back_groove_8mm'
  | 'clear_hardware';

/**
 * 單板五金快速模板（徹底取代 RW_Virtual001 假板）：
 * 讓單片補料（例如單補一片固隔或側板）無須建構虛擬相鄰板即可直接掛載結合孔、排孔或背板槽。
 */
export function applyHardwareQuickPreset(
  recipe: PanelRecipe,
  preset: HardwareQuickPresetId,
): PanelRecipe {
  const existing = recipe.hardware_groups ?? [];
  if (preset === 'clear_hardware') {

  return {
      ...recipe,
      groove_code: undefined,
      has_drilling: false,
      hardware_groups: [],
    };
  }
  if (preset === 'back_groove_8mm') {

  return {
      ...recipe,
      groove_code: '8',
    };
  }
  if (preset === 'shelf_pins_center') {
    const grp = createDefaultHardwareGroup('shelf_pin_row', recipe, 'left', {
      rowY: Math.round(recipe.dimensions.length / 2),
    });

  return {
      ...recipe,
      has_drilling: true,
      hardware_groups: [...existing, grp],
    };
  }
  if (preset === 'k1_left_end') {

  return {
      ...recipe,
      has_drilling: true,
      hardware_groups: [...existing, createDefaultHardwareGroup('joint_k1_horiz', recipe, 'left')],
    };
  }
  if (preset === 'k1_right_end') {

  return {
      ...recipe,
      has_drilling: true,
      hardware_groups: [...existing, createDefaultHardwareGroup('joint_k1_horiz', recipe, 'right')],
    };
  }
  // k1_both_ends
  const nonHoriz = existing.filter(
    (g) => g.kind !== 'joint_k1_horiz' || (g.edge !== 'left' && g.edge !== 'right'),
  );

  return {
    ...recipe,
    has_drilling: true,
    hardware_groups: [
      ...nonHoriz,
      createDefaultHardwareGroup('joint_k1_horiz', recipe, 'left'),
      createDefaultHardwareGroup('joint_k1_horiz', recipe, 'right'),
    ],
  };
}
