import * as THREE from 'three';
import {
  buildDoorHingeGroups,
  computeZoneLineBoringOffsets,
  createDefaultHardwareGroup,
  expandHardwareHoles,
  formatDoorHingeRemark,
  getJointHorizKind,
  getJointSideKind,
  selectDrawerSlideSpec,
} from './hardware';
import type {
  AuxiliaryPanelPreset,
  AuxiliaryPanelSpec,
  CabinetConfig,
  CabinetPanelNode,
  CabinetPreset,
  CabinetZoneBay,
  HardwarePlacementGroup,
  PanelFeature,
  PanelRecipe,
} from './types';

export const CORE_CARCASS_PART_IDS = new Set(['01-L', '01-R', '02-B', '02-T']);

export interface AuxiliaryPresetMeta {
  preset: AuxiliaryPanelPreset;
  label: string;
  description: string;
}

export const AUXILIARY_PANEL_PRESETS: AuxiliaryPresetMeta[] = [
  {
    preset: 'front_apron_vertical',
    label: '立式前橫板（上擋板）',
    description: '貼齊頂板下緣前側，寬度自動連動兩側板內淨寬，可選兩端 K1~K4 結合孔',
  },
  {
    preset: 'front_rail_flat',
    label: '平放前橫板（前拉條）',
    description: '水平平放於頂板下前緣（如 100mm 拉條），寬度連動內淨寬',
  },
  {
    preset: 'rear_rail',
    label: '追加背拉橫板',
    description: '立式橫板貼齊後背位置，補強櫃體後方剛性',
  },
  {
    preset: 'filler_front',
    label: '前封板／假抽頭',
    description: '立式封板（4A 封邊，齊門板前緣），適合假門／假抽頭／收口補板',
  },
  {
    preset: 'plinth_front',
    label: '補加踢腳板／下封板',
    description: '貼地前封板，預設內縮 40mm（可自由切換高度與位置）',
  },
  {
    preset: 'custom',
    label: '自由附加板件',
    description: '自訂名稱、尺寸、朝向與定位基準的通用附加板',
  },
];

export function createAuxiliaryPanelSpec(
  preset: AuxiliaryPanelPreset,
  existing: AuxiliaryPanelSpec[] = [],
): AuxiliaryPanelSpec {
  let seq = existing.length + 1;
  const used = new Set(existing.map((a) => a.id));
  while (used.has(`09-AUX-${seq}`)) {
    seq += 1;
  }
  const id = `09-AUX-${seq}`;

  switch (preset) {
    case 'front_apron_vertical':
      return {
        id,
        preset,
        partName: '前橫板',
        partRole: 'carcass',
        orientation: 'front_vertical',
        widthMode: 'inner_w',
        widthMm: 500,
        lengthMm: 100,
        materialSource: 'carcass',
        edgeBandingMode: '2P',
        yRef: 'below_top',
        zRef: 'flush_front',
        offsetMm: [0, 0, 0],
        joinToSides: true,
      };
    case 'front_rail_flat':
      return {
        id,
        preset,
        partName: '前橫板',
        partRole: 'carcass',
        orientation: 'horizontal',
        widthMode: 'inner_w',
        widthMm: 500,
        lengthMm: 100,
        materialSource: 'carcass',
        edgeBandingMode: '2P',
        yRef: 'below_top',
        zRef: 'flush_front',
        offsetMm: [0, 0, 0],
        joinToSides: true,
      };
    case 'rear_rail':
      return {
        id,
        preset,
        partName: '橫板',
        partRole: 'carcass',
        orientation: 'front_vertical',
        widthMode: 'inner_w',
        widthMm: 500,
        lengthMm: 100,
        materialSource: 'carcass',
        edgeBandingMode: '2P',
        yRef: 'above_bottom',
        zRef: 'flush_back',
        offsetMm: [0, 0, 18],
        joinToSides: true,
      };
    case 'filler_front':
      return {
        id,
        preset,
        partName: '18mm封板4A',
        partRole: 'filler',
        orientation: 'front_vertical',
        widthMode: 'full_w',
        widthMm: 500,
        lengthMm: 120,
        materialSource: 'door',
        edgeBandingMode: '4A',
        yRef: 'below_top',
        zRef: 'door_front',
        offsetMm: [0, 0, 0],
        joinToSides: false,
      };
    case 'plinth_front':
      return {
        id,
        preset,
        partName: '18mm封板',
        partRole: 'filler',
        orientation: 'front_vertical',
        widthMode: 'inner_w',
        widthMm: 500,
        lengthMm: 100,
        materialSource: 'carcass',
        edgeBandingMode: '4P',
        yRef: 'floor',
        zRef: 'recess_40',
        offsetMm: [0, 0, 0],
        joinToSides: false,
      };
    case 'custom':
    default:
      return {
        id,
        preset: 'custom',
        partName: '附加封板',
        partRole: 'filler',
        orientation: 'front_vertical',
        widthMode: 'inner_w',
        widthMm: 500,
        lengthMm: 100,
        materialSource: 'carcass',
        edgeBandingMode: '4P',
        yRef: 'center',
        zRef: 'flush_front',
        offsetMm: [0, 0, 0],
        joinToSides: false,
      };
  }
}

export function isAuxiliaryPartId(cfg: CabinetConfig | undefined, partId: string): boolean {
  return Boolean(cfg?.auxiliaryPanels?.some((a) => a.id === partId));
}

export function isRemovableCabinetPartId(cfg: CabinetConfig | undefined, partId: string): boolean {
  if (isAuxiliaryPartId(cfg, partId)) return true;
  return !CORE_CARCASS_PART_IDS.has(partId);
}

export function removePartFromCabinetConfig(
  cfg: CabinetConfig,
  partId: string,
): CabinetConfig {
  if (cfg.auxiliaryPanels?.some((a) => a.id === partId)) {
    const nextAux = cfg.auxiliaryPanels.filter((a) => a.id !== partId);
    return {
      ...cfg,
      auxiliaryPanels: nextAux.length > 0 ? nextAux : undefined,
    };
  }
  if (partId === '05-PL') {
    const nextExcluded = (cfg.excludedPartIds ?? []).filter((id) => id !== '05-PL');
    return {
      ...cfg,
      includePlinthInCabinet: false,
      excludedPartIds: nextExcluded.length > 0 ? nextExcluded : undefined,
    };
  }
  if (partId === '09-CW1') {
    return {
      ...cfg,
      hasCurvedWallPanel: false,
    };
  }
  if (CORE_CARCASS_PART_IDS.has(partId)) {
    return cfg;
  }
  const nextSet = new Set(cfg.excludedPartIds ?? []);
  nextSet.add(partId);
  return {
    ...cfg,
    excludedPartIds: Array.from(nextSet),
  };
}

export function restorePartInCabinetConfig(
  cfg: CabinetConfig,
  partId: string,
): CabinetConfig {
  const nextExcluded = (cfg.excludedPartIds ?? []).filter((id) => id !== partId);
  if (partId === '05-PL') {
    return {
      ...cfg,
      includePlinthInCabinet: true,
      excludedPartIds: nextExcluded.length > 0 ? nextExcluded : undefined,
    };
  }
  return {
    ...cfg,
    excludedPartIds: nextExcluded.length > 0 ? nextExcluded : undefined,
  };
}

export function getRemovedBuiltInParts(
  cfg: CabinetConfig,
): Array<{ partId: string; label: string }> {
  const removed: Array<{ partId: string; label: string }> = [];
  const plinthH = cfg.isWallHung ? 0 : cfg.plinthHeightMm;
  if (plinthH > 0 && cfg.includePlinthInCabinet === false) {
    removed.push({ partId: '05-PL', label: '05-PL · 前踢腳板' });
  }
  for (const id of cfg.excludedPartIds ?? []) {
    if (id === '05-PL' && removed.some((r) => r.partId === '05-PL')) continue;
    let name = '預設板件';
    if (id === '05-PL') name = '前踢腳板';
    else if (id.startsWith('04-RL')) name = `背拉橫板 #${id.replace('04-RL', '')}`;
    else if (id === '04-BK') name = '背板';
    else if (id === '04-BKT') name = '厚背板';
    else if (id.startsWith('02-FS')) name = `固隔 #${id.replace('02-FS', '')}`;
    else if (id.startsWith('03-S')) name = `活隔 #${id.replace('03-S', '')}`;
    else if (id === '07-CT') name = '檯面';
    else if (id.startsWith('06-')) name = '門板';
    removed.push({ partId: id, label: `${id} · ${name}` });
  }
  return removed;
}

export const CABINET_PRESETS: Record<
  CabinetPreset,
  { label: string; description: string; config: CabinetConfig }
> = {
  base_double_door: {
    label: '雙門地櫃（含檯面）',
    description: '800×720×560mm 標準雙門下櫃，K1(KD+木榫)結合，含 30mm 貼合檯面',
    config: {
      preset: 'base_double_door',
      cabinetShape: 'standard',
      armDepthMm: 500,
      widthMm: 800,
      heightMm: 720,
      depthMm: 560,
      carcassThicknessMm: 18,
      doorThicknessMm: 18,
      doorCount: 2,
      drawerCount: 0,
      doorStyle: 'solid',
      shelfCount: 1,
      hasBackPanel: true,
      hasCountertop: true,
      countertopThicknessMm: 30,
      countertopOverhangMm: 20,
      plinthHeightMm: 100,
      includePlinthInCabinet: true,
      carcassMaterialCode: 'ER708',
      doorMaterialCode: 'ER417',
      patternMatchDoors: false,
      jointMethod: 'K1',
      hingeBrand: 'GRASS_52',
      hingeDowel: 'doweled_10',
      doorOverlay: 'full_overlay_6fen',
      doorDrillPreset: 'platform_78_78',
    },
  },
  tall_wardrobe: {
    label: '高身雙門衣櫃（對花）',
    description: '900×2100×600mm 高櫃，啟用雙門對花群組與 4 顆鉸鍊自動排孔',
    config: {
      preset: 'tall_wardrobe',
      cabinetShape: 'standard',
      armDepthMm: 500,
      widthMm: 900,
      heightMm: 2100,
      depthMm: 600,
      carcassThicknessMm: 18,
      doorThicknessMm: 18,
      doorCount: 2,
      drawerCount: 0,
      doorStyle: 'solid',
      shelfCount: 3,
      hasBackPanel: true,
      hasCountertop: false,
      countertopThicknessMm: 18,
      countertopOverhangMm: 0,
      plinthHeightMm: 80,
      includePlinthInCabinet: true,
      carcassMaterialCode: 'ER708',
      doorMaterialCode: 'AR1386',
      patternMatchDoors: true,
      jointMethod: 'K1',
      hingeBrand: 'GRASS_52',
      hingeDowel: 'doweled_10',
      doorOverlay: 'full_overlay_6fen',
      doorDrillPreset: 'platform_78_78',
    },
  },
  tall_multi_zone: {
    label: '高櫃多區組合（上玻璃/中開放/下雙門）',
    description: '900×2100×580mm 垂直分區堆疊：下抽屜 + 中系統雙門 + 中開放格 + 上鋁框玻璃門',
    config: {
      preset: 'tall_multi_zone',
      cabinetShape: 'standard',
      armDepthMm: 500,
      widthMm: 900,
      heightMm: 2100,
      depthMm: 580,
      carcassThicknessMm: 18,
      doorThicknessMm: 18,
      doorCount: 2,
      drawerCount: 0,
      doorStyle: 'solid',
      shelfCount: 0,
      hasBackPanel: true,
      hasCountertop: false,
      countertopThicknessMm: 18,
      countertopOverhangMm: 0,
      plinthHeightMm: 80,
      includePlinthInCabinet: true,
      carcassMaterialCode: 'ER708',
      doorMaterialCode: 'ER417',
      patternMatchDoors: false,
      jointMethod: 'K1',
      hingeBrand: 'GRASS_52',
      hingeDowel: 'doweled_10',
      doorOverlay: 'full_overlay_6fen',
      doorDrillPreset: 'platform_78_78',
      zones: [
        {
          id: 'z-1',
          type: 'drawers',
          heightMm: 360,
          doorCount: 2,
          doorStyle: 'solid',
          drawerCount: 2,
          shelfCount: 0,
        },
        {
          id: 'z-2',
          type: 'doors',
          heightMm: 620,
          doorCount: 2,
          doorStyle: 'solid',
          drawerCount: 1,
          shelfCount: 1,
        },
        {
          id: 'z-3',
          type: 'open',
          heightMm: 380,
          doorCount: 2,
          doorStyle: 'solid',
          drawerCount: 1,
          shelfCount: 1,
        },
        {
          id: 'z-4',
          type: 'doors',
          heightMm: 'auto',
          doorCount: 2,
          doorStyle: 'alu_glass',
          drawerCount: 1,
          shelfCount: 1,
        },
      ],
    },
  },
  open_shelf: {
    label: '開放式書櫃',
    description: '800×1600×350mm 開放層架，25mm 加厚層板與隔板粒排孔',
    config: {
      preset: 'open_shelf',
      cabinetShape: 'standard',
      armDepthMm: 350,
      widthMm: 800,
      heightMm: 1600,
      depthMm: 350,
      carcassThicknessMm: 25,
      doorThicknessMm: 18,
      doorCount: 0,
      drawerCount: 0,
      doorStyle: 'solid',
      shelfCount: 4,
      hasBackPanel: true,
      hasCountertop: false,
      countertopThicknessMm: 18,
      countertopOverhangMm: 0,
      plinthHeightMm: 80,
      includePlinthInCabinet: true,
      carcassMaterialCode: 'ER708',
      doorMaterialCode: 'ER708',
      patternMatchDoors: false,
      jointMethod: 'K1',
      hingeBrand: 'GRASS_52',
      hingeDowel: 'doweled_10',
      doorOverlay: 'full_overlay_6fen',
      doorDrillPreset: 'platform_78_78',
    },
  },
  countertop_island: {
    label: '中島水槽檯面組',
    description: '1200×850×650mm 含 40mm 貼合檯面與水槽門板避讓孔位 (↓238 / ↑78)',
    config: {
      preset: 'countertop_island',
      cabinetShape: 'standard',
      armDepthMm: 500,
      widthMm: 1200,
      heightMm: 850,
      depthMm: 650,
      carcassThicknessMm: 18,
      doorThicknessMm: 18,
      doorCount: 2,
      drawerCount: 0,
      doorStyle: 'solid',
      shelfCount: 1,
      hasBackPanel: true,
      hasCountertop: true,
      countertopThicknessMm: 40,
      countertopOverhangMm: 25,
      plinthHeightMm: 100,
      includePlinthInCabinet: true,
      carcassMaterialCode: 'AR1386',
      doorMaterialCode: 'ER708',
      patternMatchDoors: true,
      jointMethod: 'K1',
      hingeBrand: 'GRASS_52',
      hingeDowel: 'doweled_10',
      doorOverlay: 'full_overlay_6fen',
      doorDrillPreset: 'sink_238_78',
    },
  },
  l_corner_cabinet: {
    label: 'L 型轉角櫃',
    description: '900×720×900mm 雙翼 L 型轉角地櫃，支援轉角連動門與 L 型層板',
    config: {
      preset: 'l_corner_cabinet',
      cabinetShape: 'l_corner',
      armDepthMm: 500,
      widthMm: 900,
      heightMm: 720,
      depthMm: 700,
      carcassThicknessMm: 18,
      doorThicknessMm: 18,
      doorCount: 1,
      drawerCount: 0,
      doorStyle: 'solid',
      shelfCount: 1,
      hasBackPanel: true,
      hasCountertop: false,
      countertopThicknessMm: 18,
      countertopOverhangMm: 0,
      plinthHeightMm: 100,
      includePlinthInCabinet: true,
      carcassMaterialCode: 'ER708',
      doorMaterialCode: 'ER417',
      patternMatchDoors: false,
      jointMethod: 'K1',
      hingeBrand: 'GRASS_52',
      hingeDowel: 'doweled_10',
      doorOverlay: 'full_overlay_6fen',
      doorDrillPreset: 'platform_78_78',
    },
  },
  diagonal_corner_cabinet: {
    label: '五角斜角櫃（鋁框玻璃門）',
    description: '900×1600×700mm 五角斜角展示櫃，搭配 45° 斜角鋁框玻璃門',
    config: {
      preset: 'diagonal_corner_cabinet',
      cabinetShape: 'diagonal_corner',
      armDepthMm: 420,
      widthMm: 900,
      heightMm: 1600,
      depthMm: 700,
      carcassThicknessMm: 18,
      doorThicknessMm: 18,
      doorCount: 1,
      drawerCount: 0,
      doorStyle: 'solid' === ('alu_glass' as string) ? 'solid' : 'alu_glass',
      shelfCount: 3,
      hasBackPanel: true,
      hasCountertop: false,
      countertopThicknessMm: 18,
      countertopOverhangMm: 0,
      plinthHeightMm: 80,
      includePlinthInCabinet: true,
      carcassMaterialCode: 'AR1386',
      doorMaterialCode: 'ER417',
      patternMatchDoors: false,
      jointMethod: 'K1',
      hingeBrand: 'GRASS_52',
      hingeDowel: 'doweled_10',
      doorOverlay: 'full_overlay_6fen',
      doorDrillPreset: 'platform_78_78',
    },
  },
};

function mergeExistingFeatures(
  base: PanelRecipe,
  existing?: Map<string, PanelRecipe>,
  isAuxiliary = false,
): PanelRecipe {
  const prev = existing?.get(base.part_id);
  if (!prev) return base;
  const merged: PanelRecipe = {
    ...base,
    is_produce: prev.is_produce ?? base.is_produce,
    base_shape: prev.base_shape,
    dimensions: isAuxiliary
      ? base.dimensions
      : prev.custom_dimensions
        ? prev.dimensions
        : prev.custom_thickness
          ? { ...base.dimensions, thickness: prev.dimensions.thickness }
          : base.dimensions,
    custom_dimensions: isAuxiliary ? false : prev.custom_dimensions,
    custom_thickness: isAuxiliary ? false : prev.custom_thickness,
    material_code: prev.custom_material ? prev.material_code : base.material_code,
    custom_material: prev.custom_material,
    position_offset_mm: isAuxiliary ? undefined : prev.position_offset_mm,
    features: prev.features,
    groove_code: 'groove_code' in prev ? prev.groove_code : base.groove_code,
    groove_spec: prev.groove_spec ?? base.groove_spec,
    hardware_groups: prev.hardware_groups ?? base.hardware_groups,
    edge_banding: isAuxiliary ? base.edge_banding : prev.edge_banding,
    curved_wall_spec: prev.curved_wall_spec ?? base.curved_wall_spec,
    full_wrap_notice: prev.full_wrap_notice ?? base.full_wrap_notice,
    is_bevel_handle: prev.is_bevel_handle ?? base.is_bevel_handle,
    has_shaping: prev.has_shaping ?? base.has_shaping,
    drawing_ref: prev.drawing_ref ?? base.drawing_ref,
    remarks: {
      auto_remark: base.remarks?.auto_remark,
      manual_override_remark: prev.remarks?.manual_override_remark,
    },
  };
  if (merged.part_role === 'door') {
    const hingeStr = formatDoorHingeRemark(merged);
    const parts: string[] = [];
    if (hingeStr) parts.push(hingeStr);
    if (merged.pattern_match?.enabled) {
      parts.push(`對花群組 ${merged.pattern_match.group_id} #${merged.pattern_match.sequence}`);
    }
    if (parts.length > 0) {
      merged.remarks = {
        ...merged.remarks,
        auto_remark: parts.join('；'),
      };
    }
  }
  return merged;
}

function buildDoorHandleDecorations(
  handleType: CabinetConfig['doorHandleType'],
  widthMm: number,
  heightMm: number,
): {
  features: PanelFeature[];
  isBevel: boolean;
  hasShaping: boolean;
  remarkSuffix: string;
} {
  if (handleType === 'bevel_top_zd') {
    return {
      features: [
        {
          id: 'handle-bevel-top',
          feature_code: 'EDGE_BEVEL_45',
          target: { edge: 'top' },
          params: { depth: 14 },
        },
      ],
      isBevel: true,
      hasShaping: true,
      remarkSuffix: `W${Math.round(widthMm)};上斜型把手ZD`,
    };
  }
  if (handleType === 'bevel_bottom_zd') {
    return {
      features: [
        {
          id: 'handle-bevel-bottom',
          feature_code: 'EDGE_BEVEL_45',
          target: { edge: 'bottom' },
          params: { depth: 14 },
        },
      ],
      isBevel: true,
      hasShaping: true,
      remarkSuffix: `W${Math.round(widthMm)};下斜型把手ZD`,
    };
  }
  if (handleType === 'j_handle_zd') {
    return {
      features: [
        {
          id: 'handle-j-full',
          feature_code: 'EDGE_J_HANDLE_FULL',
          target: { edge: 'top' },
          params: {},
        },
      ],
      isBevel: false,
      hasShaping: true,
      remarkSuffix: `H${Math.round(heightMm)};J型把手ZD`,
    };
  }
  return { features: [], isBevel: false, hasShaping: false, remarkSuffix: '' };
}

/**
 * 依櫃體結構參數生成精確的板件配方清單、結合五金、五件式抽屜組、頂底蓋側/延伸凸出與 3D 裝配座標。
 */
export function buildCabinetPanels(
  cfg: CabinetConfig,
  existingOverrides?: Map<string, PanelRecipe>,
): CabinetPanelNode[] {
  const nodes: CabinetPanelNode[] = [];
  const t = cfg.carcassThicknessMm;
  const W = cfg.widthMm;
  const D = cfg.depthMm;
  const ext = cfg.extensions ?? {};
  const assemblyMode = cfg.assemblyMode ?? 'side_bound';
  const backMode = cfg.backPanelMode ?? (cfg.hasBackPanel ? 'grooved_8mm' : 'none');
  const backT = cfg.backPanelThicknessMm ?? (backMode === 'thick_flush' ? t : 8);
  const backRearOff = Math.max(
    0,
    cfg.backPanelRearOffsetMm ?? (backMode === 'thick_flush' ? 0 : 18),
  );
  const backClearance = backMode === 'none' ? 0 : backRearOff + backT;

  const plinthH = cfg.isWallHung ? 0 : cfg.plinthHeightMm;
  const ctT = cfg.hasCountertop ? cfg.countertopThicknessMm : 0;
  const bodyH = Math.max(140, cfg.heightMm - plinthH - ctT);
  const bodyBottomY = plinthH;

  const getOverrideThickness = (partId: string, fallback: number): number => {
    const ov = existingOverrides?.get(partId);
    return ov?.custom_thickness ? ov.dimensions.thickness : fallback;
  };
  const leftT = getOverrideThickness('01-L', t);
  const rightT = getOverrideThickness('01-R', t);
  const topT = getOverrideThickness('02-T', cfg.topThicknessOverrideMm ?? t);
  const bottomT = getOverrideThickness('02-B', t);
  const isOverlay = assemblyMode === 'top_bottom_overlay';

  const innerW = Math.max(40, W - leftT - rightT);
  const innerCenterX = (leftT - rightT) / 2;
  // 頂板與底板正常與左右側板同深 D（不因嵌溝背板而縮短 8mm）
  const innerD = D;
  const bodyCenterZ = 0;

  const shape = cfg.cabinetShape ?? 'standard';
  const isCorner = shape === 'l_corner' || shape === 'diagonal_corner';
  const armD = isCorner ? Math.max(260, Math.min(Math.min(W, D) - 140, cfg.armDepthMm || 450)) : D;
  const cornerCutW = isCorner ? Math.max(120, innerW - (armD - t)) : 0;
  const cornerCutD = isCorner ? Math.max(120, innerD - armD) : 0;

  const cornerFeatureForHoriz = (): PanelFeature[] => {
    if (shape === 'l_corner') {
      return [
        {
          id: 'l-corner-notch',
          feature_code: 'CORNER_NOTCH_RECT',
          target: { corner: 'bottom_right' },
          params: { w: cornerCutW, h: cornerCutD },
        },
      ];
    }
    if (shape === 'diagonal_corner') {
      return [
        {
          id: 'diag-corner-chamfer',
          feature_code: 'CORNER_CHAMFER',
          target: { corner: 'bottom_right' },
          params: { w: cornerCutW, h: cornerCutD },
        },
      ];
    }
    return [];
  };

  const jointSideKind = getJointSideKind(cfg.jointMethod);
  const jointHorizKind = getJointHorizKind(cfg.jointMethod);
  const fallbackCorner = isOverlay ? 'horiz_over' : 'side_over';
  const tlHoriz = (cfg.cornerJoints?.topLeft ?? fallbackCorner) === 'horiz_over';
  const trHoriz = (cfg.cornerJoints?.topRight ?? fallbackCorner) === 'horiz_over';
  const blHoriz = (cfg.cornerJoints?.bottomLeft ?? fallbackCorner) === 'horiz_over';
  const brHoriz = (cfg.cornerJoints?.bottomRight ?? fallbackCorner) === 'horiz_over';

  const leftBottomY = bodyBottomY + (blHoriz ? bottomT : 0);
  const leftTopY = bodyBottomY + bodyH - (tlHoriz ? topT : 0);
  const leftCoreH = Math.max(80, leftTopY - leftBottomY);

  const rightBottomY = bodyBottomY + (brHoriz ? bottomT : 0);
  const rightTopY = bodyBottomY + bodyH - (trHoriz ? topT : 0);
  const rightCoreH = Math.max(80, rightTopY - rightBottomY);

  const sideCoreH = Math.max(leftCoreH, rightCoreH);
  const clearH = Math.max(80, bodyH - topT - bottomT);
  const hasZones = shape === 'standard' && Array.isArray(cfg.zones) && cfg.zones.length > 0;

  interface ResolvedZone {
    zone: NonNullable<CabinetConfig['zones']>[number];
    bottomY: number;
    height: number;
  }
  const resolvedZones: ResolvedZone[] = [];
  const dividerLocalYs: number[] = [];

  if (hasZones && cfg.zones) {
    const zones = cfg.zones;
    const dividerTotalT = Math.max(0, zones.length - 1) * t;
    const fixedSum = zones.reduce(
      (sum, z) => sum + (typeof z.heightMm === 'number' ? Math.max(120, z.heightMm) : 0),
      0,
    );
    const autoCount = zones.filter((z) => z.heightMm === 'auto').length;
    const autoHeight =
      autoCount > 0
        ? Math.max(140, Math.round((clearH - dividerTotalT - fixedSum) / autoCount))
        : 0;

    let cursorY = bodyBottomY + bottomT;
    zones.forEach((z, idx) => {
      const h = typeof z.heightMm === 'number' ? Math.max(120, z.heightMm) : autoHeight;
      resolvedZones.push({ zone: z, bottomY: cursorY, height: h });
      cursorY += h;
      if (idx < zones.length - 1) {
        dividerLocalYs.push(Math.round(cursorY - bodyBottomY + t / 2));
        cursorY += t;
      }
    });
  }

  const resolveZoneBay = (
    z: NonNullable<CabinetConfig['zones']>[number],
    bayIdx: number,
  ): CabinetZoneBay => {
    const b = z.bays?.[bayIdx];
    const fallbackType: CabinetZoneBay['type'] =
      z.type === 'open' ? 'open' : z.type === 'drawers' ? 'drawers' : 'doors';
    return {
      id: b?.id ?? `${z.id}-bay-${bayIdx}`,
      type: b?.type ?? fallbackType,
      doorCount: b?.doorCount ?? z.doorCount,
      doorStyle: b?.doorStyle ?? z.doorStyle,
      doorHingeSide: b?.doorHingeSide ?? 'left',
      drawerCount: b?.drawerCount ?? z.drawerCount ?? 2,
      shelfCount: b?.shelfCount ?? z.shelfCount ?? 0,
      fixedShelfCount: b?.fixedShelfCount ?? z.fixedShelfCount ?? 0,
      pinRowMode: b?.pinRowMode ?? z.pinRowMode ?? 'per_shelf',
      pinTopOffsetMm: b?.pinTopOffsetMm ?? z.pinTopOffsetMm ?? 64,
      pinBottomOffsetMm: b?.pinBottomOffsetMm ?? z.pinBottomOffsetMm ?? 64,
      pinPitchMm: b?.pinPitchMm ?? z.pinPitchMm ?? 32,
      pinMidThresholdMm: b?.pinMidThresholdMm ?? z.pinMidThresholdMm ?? 64,
      pinMinPairGapMm: b?.pinMinPairGapMm ?? z.pinMinPairGapMm ?? 32,
      pinRowCount: b?.pinRowCount ?? z.pinRowCount ?? 2,
      pinFrontOffsetMm: b?.pinFrontOffsetMm ?? z.pinFrontOffsetMm,
      pinRearOffsetMm: b?.pinRearOffsetMm ?? z.pinRearOffsetMm,
    };
  };

  const hasAnyPinRows = hasZones
    ? resolvedZones.some((rz) => {
        if (rz.zone.type === 'drawers') return false;
        const bayCount = Math.max(0, Math.min(3, Math.round(rz.zone.verticalDividerCount ?? 0))) + 1;
        for (let ci = 0; ci < bayCount; ci++) {
          const bay = resolveZoneBay(rz.zone, ci);
          const mode = bay.pinRowMode ?? 'per_shelf';
          if (mode === 'zone_fill' || (mode === 'per_shelf' && bay.shelfCount > 0)) {
            return true;
          }
        }
        return false;
      })
    : cfg.shelfCount > 0;
  const isNoShelfPinRow = !hasAnyPinRows;

  const resolveZonePinSpec = (
    z: {
      pinTopOffsetMm?: number;
      pinBottomOffsetMm?: number;
      pinPitchMm?: number;
      pinMidThresholdMm?: number;
      pinMinPairGapMm?: number;
      pinRowCount?: number;
      pinFrontOffsetMm?: number;
      pinRearOffsetMm?: number;
    },
    zoneH: number,
    fallbackFront: number,
    fallbackRear: number,
  ) => ({
    spaceHeightMm: zoneH,
    topOffsetMm: z.pinTopOffsetMm ?? 64,
    bottomOffsetMm: z.pinBottomOffsetMm ?? 64,
    pitchMm: z.pinPitchMm ?? 32,
    midThresholdMm: z.pinMidThresholdMm ?? 64,
    minPairGapMm: z.pinMinPairGapMm ?? 32,
    rowCount: Math.max(1, Math.round(z.pinRowCount ?? 2)),
    frontOffsetMm: z.pinFrontOffsetMm ?? fallbackFront,
    rearOffsetMm: z.pinRearOffsetMm ?? fallbackRear,
  });

  const resolveFixedShelfWorldYs = (
    rz: ResolvedZone,
    bay: CabinetZoneBay,
    zFixed: number,
  ): number[] => {
    const pinMode = bay.pinRowMode ?? 'per_shelf';
    const holeLocalYs =
      pinMode === 'zone_fill'
        ? computeZoneLineBoringOffsets({
            spaceHeightMm: rz.height,
            topOffsetMm: bay.pinTopOffsetMm ?? 64,
            bottomOffsetMm: bay.pinBottomOffsetMm ?? 64,
            pitchMm: bay.pinPitchMm ?? 32,
            midThresholdMm: bay.pinMidThresholdMm ?? 64,
            minPairGapMm: bay.pinMinPairGapMm ?? 32,
          })
        : [];
    const ys: number[] = [];
    for (let fi = 0; fi < zFixed; fi++) {
      const targetRelY = ((fi + 1) * rz.height) / (zFixed + 1);
      if (holeLocalYs.length > 0) {
        let best = holeLocalYs[0];
        let bestDiff = Math.abs(best - targetRelY);
        for (const hy of holeLocalYs) {
          const diff = Math.abs(hy - targetRelY);
          if (diff < bestDiff) {
            best = hy;
            bestDiff = diff;
          }
        }
        ys.push(rz.bottomY + best);
      } else {
        ys.push(rz.bottomY + targetRelY);
      }
    }
    return ys;
  };

  const excludedSet = new Set(cfg.excludedPartIds ?? []);
  const jFront = Math.max(15, cfg.jointHoleSpec?.frontOffsetMm ?? 37);
  const jRear = Math.max(15, cfg.jointHoleSpec?.rearOffsetMm ?? 37);
  const jSpacing = Math.max(15, cfg.jointHoleSpec?.dowelSpacingMm ?? 32);
  const jBackset = Math.max(15, cfg.jointHoleSpec?.camBacksetMm ?? 32);

  const applyJointHoleParams = (
    grp: HardwarePlacementGroup,
    overrides?: { front?: number; rear?: number; face?: 'front' | 'back' },
  ): HardwarePlacementGroup => ({
    ...grp,
    face: overrides?.face ?? grp.face,
    params: {
      ...grp.params,
      front_offset: overrides?.front ?? jFront,
      rear_offset: overrides?.rear ?? jRear,
      dowel_spacing: jSpacing,
      backset: jBackset,
    },
  });

  const fixedShelfD = backMode === 'none' ? innerD : Math.max(39, D - backClearance - 1);
  const fixedShelfZ = backMode === 'none' ? 0 : (backClearance + 1) / 2;

  const leftBottomExt = ext.leftSideBottom ?? 0;
  const leftRearExt = ext.leftSideRear ?? 0;
  const rightBottomExt = ext.rightSideBottom ?? 0;
  const rightRearExt = ext.rightSideRear ?? 0;
  const leftSideH = leftCoreH + leftBottomExt;
  const leftSideD = D + leftRearExt;
  const rightSideH = rightCoreH + rightBottomExt;
  const rightSideD = (isCorner ? armD : D) + rightRearExt;

  const computeBandSpec = (
    mode: AuxiliaryPanelSpec['edgeBandingMode'],
  ): PanelRecipe['edge_banding'] => {
    if (mode === 'none') {
      return {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        codes: { top: 'none', bottom: 'none', left: 'none', right: 'none' },
      };
    }
    if (mode === '4A') {
      return {
        top: 2,
        bottom: 2,
        left: 2,
        right: 2,
        codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' },
      };
    }
    if (mode === '4P') {
      return {
        top: 1,
        bottom: 1,
        left: 1,
        right: 1,
        codes: { top: 'P', bottom: 'P', left: 'P', right: 'P' },
      };
    }
    return {
      top: 1,
      bottom: 1,
      left: 0,
      right: 0,
      codes: { top: 'P', bottom: 'P', left: 'none', right: 'none' },
    };
  };

  interface BuiltAuxEntry {
    spec: AuxiliaryPanelSpec;
    node: CabinetPanelNode;
    worldPos: [number, number, number];
    auxW: number;
    auxL: number;
  }

  const builtAuxEntries: BuiltAuxEntry[] = (cfg.auxiliaryPanels ?? []).map((spec) => {
    const auxT = spec.thicknessMm ?? (spec.partRole === 'door' ? cfg.doorThicknessMm : t);
    const auxW =
      spec.widthMode === 'inner_w'
        ? innerW
        : spec.widthMode === 'full_w'
          ? W
          : Math.max(40, spec.widthMm);
    const auxL = Math.max(40, spec.lengthMm);
    const rot: [number, number, number] =
      spec.orientation === 'horizontal'
        ? [-Math.PI / 2, 0, 0]
        : spec.orientation === 'side_vertical'
          ? [0, Math.PI / 2, 0]
          : [0, 0, 0];

    const spanY = spec.orientation === 'horizontal' ? auxT : auxL;
    const spanZ =
      spec.orientation === 'horizontal'
        ? auxL
        : spec.orientation === 'front_vertical'
          ? auxT
          : auxW;

    const baseY =
      spec.yRef === 'below_top'
        ? bodyBottomY + bodyH - topT - spanY / 2
        : spec.yRef === 'above_bottom'
          ? bodyBottomY + bottomT + spanY / 2
          : spec.yRef === 'floor'
            ? spanY / 2
            : bodyBottomY + bottomT + clearH / 2;

    const baseZ =
      spec.zRef === 'flush_front'
        ? D / 2 - spanZ / 2
        : spec.zRef === 'door_front'
          ? D / 2 + spanZ / 2 + 2
          : spec.zRef === 'recess_40'
            ? D / 2 - 40 - spanZ / 2
            : -D / 2 + spanZ / 2;

    const off = spec.offsetMm ?? [0, 0, 0];
    const worldPos: [number, number, number] = [off[0], baseY + off[1], baseZ + off[2]];

    const matCode =
      spec.materialSource === 'door' ? cfg.doorMaterialCode : cfg.carcassMaterialCode;
    const canJoinSides =
      Boolean(spec.joinToSides) &&
      spec.widthMode === 'inner_w' &&
      (spec.orientation === 'front_vertical' || spec.orientation === 'horizontal');

    const auxBase: PanelRecipe = {
      part_id: spec.id,
      part_name: spec.partName || '附加板',
      part_role: spec.partRole,
      material_code: matCode,
      base_shape: 'rectangle',
      dimensions: { length: auxL, width: auxW, thickness: auxT },
      grain: spec.partRole === 'door' ? 'vertical' : 'horizontal',
      has_drilling: canJoinSides,
      edge_banding: computeBandSpec(spec.edgeBandingMode),
      features: [],
      hardware_groups: [],
      remarks: {
        auto_remark: canJoinSides ? `附加板件；左右端 ${cfg.jointMethod} 結合孔` : '附加板件',
      },
    };
    if (canJoinSides) {
      const camDir = spec.camFace ?? 'inner';
      const auxCamFace: 'front' | 'back' =
        spec.orientation === 'horizontal'
          ? spec.yRef === 'below_top'
            ? camDir === 'inner'
              ? 'back'
              : 'front'
            : camDir === 'inner'
              ? 'front'
              : 'back'
          : spec.zRef === 'flush_back'
            ? camDir === 'inner'
              ? 'front'
              : 'back'
            : camDir === 'inner'
              ? 'back'
              : 'front';
      auxBase.hardware_groups = [
        applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, auxBase, 'left'), {
          face: auxCamFace,
        }),
        applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, auxBase, 'right'), {
          face: auxCamFace,
        }),
      ];
    }

    return {
      spec,
      worldPos,
      auxW,
      auxL,
      node: {
        label: `${spec.partName || '附加板'} (附加)`,
        positionMm: worldPos,
        rotationRad: rot,
        recipe: mergeExistingFeatures(auxBase, existingOverrides, true),
      },
    };
  });

  const buildSidePanelHardware = (
    baseSide: PanelRecipe,
    isRightSide: boolean,
  ): HardwarePlacementGroup[] => {
    const frontOff = jFront;
    const rearOff = jRear;
    const xStartOff = isRightSide ? rearOff : frontOff;
    const xEndOff = isRightSide ? frontOff : rearOff;

    const sideTag = isRightSide ? 'R' : 'L';
    const addSideJointRow = (rowY: number, edge: 'top' | 'bottom', customId?: string) => {
      const grp = applyJointHoleParams(
        createDefaultHardwareGroup(jointSideKind, baseSide, edge, { rowY }),
        {
          front: xStartOff,
          rear: xEndOff,
        },
      );
      return customId ? { ...grp, id: customId } : grp;
    };

    const topHoriz = isRightSide ? trHoriz : tlHoriz;
    const botHoriz = isRightSide ? brHoriz : blHoriz;
    const coreH = isRightSide ? rightCoreH : leftCoreH;
    const bottomExt = isRightSide ? rightBottomExt : leftBottomExt;
    const sideD = isRightSide ? rightSideD : leftSideD;
    const sideH = isRightSide ? rightSideH : leftSideH;
    const botShift = botHoriz ? bottomT : 0;

    const groups: HardwarePlacementGroup[] = [];

    if (botHoriz) {
      groups.push(createDefaultHardwareGroup(jointHorizKind, baseSide, 'bottom'));
    } else {
      groups.push(
        addSideJointRow(
          bottomExt + Math.round(bottomT / 2),
          'bottom',
          `builtin-side-02-B-${sideTag}`,
        ),
      );
    }

    if (topHoriz) {
      groups.push(createDefaultHardwareGroup(jointHorizKind, baseSide, 'top'));
    } else {
      groups.push(
        addSideJointRow(
          bottomExt + Math.round(coreH - topT / 2),
          'top',
          `builtin-side-02-T-${sideTag}`,
        ),
      );
    }

    dividerLocalYs.forEach((divY, idx) => {
      groups.push(
        addSideJointRow(
          bottomExt + Math.max(12, divY - botShift),
          'bottom',
          `builtin-side-02-M${idx + 1}-${sideTag}`,
        ),
      );
    });

    if (hasZones) {
      resolvedZones.forEach((rz, zi) => {
        if (rz.zone.type === 'drawers') return;
        const zDivCount = Math.max(0, Math.min(3, Math.round(rz.zone.verticalDividerCount ?? 0)));
        const bayCount = zDivCount + 1;
        const edgeBay = resolveZoneBay(rz.zone, isRightSide ? bayCount - 1 : 0);
        const pinMode = edgeBay.pinRowMode ?? 'per_shelf';
        const zFixed = Math.max(0, Math.min(5, Math.round(edgeBay.fixedShelfCount ?? 0)));
        if (pinMode !== 'zone_fill') {
          const fixedYs = resolveFixedShelfWorldYs(rz, edgeBay, zFixed);
          fixedYs.forEach((fyWorld, fi) => {
            groups.push(
              addSideJointRow(
                bottomExt + Math.max(12, Math.round(fyWorld - bodyBottomY - botShift)),
                'bottom',
                `builtin-side-02-Z${zi + 1}-FS${fi + 1}-${sideTag}`,
              ),
            );
          });
        }
        if (pinMode === 'zone_fill') {
          const spec = resolveZonePinSpec(edgeBay, rz.height, frontOff, rearOff);
          const zStartOff = isRightSide ? spec.rearOffsetMm : spec.frontOffsetMm;
          const zEndOff = isRightSide ? spec.frontOffsetMm : spec.rearOffsetMm;
          const zoneStartLocalY =
            bottomExt + Math.max(2, Math.round((rz.bottomY - bodyBottomY - botShift) * 100) / 100);
          const zoneGrp = createDefaultHardwareGroup('shelf_pin_zone', baseSide, 'left');
          groups.push({
            ...zoneGrp,
            id: `builtin-side-zone-pin-${zi + 1}-${sideTag}`,
            label: `分區${zi + 1} 系統排孔 (${spec.rowCount}排)`,
            params: {
              ...zoneGrp.params,
              zone_start_y: zoneStartLocalY,
              zone_height: rz.height,
              top_offset: spec.topOffsetMm,
              bottom_offset: spec.bottomOffsetMm,
              pin_pitch: spec.pitchMm,
              mid_threshold: spec.midThresholdMm,
              min_pair_gap: spec.minPairGapMm,
              row_count: spec.rowCount,
              front_offset: zStartOff,
              rear_offset: zEndOff,
              single_row_end: isRightSide ? 1 : 0,
            },
          });
        } else if (pinMode === 'per_shelf' && edgeBay.shelfCount > 0) {
          for (let i = 0; i < edgeBay.shelfCount; i++) {
            const shelfWorldY =
              rz.bottomY + ((i + 1) * rz.height) / (edgeBay.shelfCount + 1);
            const pinGrp = createDefaultHardwareGroup('shelf_pin_row', baseSide, 'left', {
              rowY: bottomExt + Math.max(20, Math.round(shelfWorldY - bodyBottomY - botShift)),
            });
            groups.push({
              ...pinGrp,
              params: { ...pinGrp.params, front_offset: xStartOff, rear_offset: xEndOff },
            });
          }
        }
      });
    } else {
      for (let i = 0; i < cfg.shelfCount; i++) {
        const shelfLocalY = Math.round(bottomT + ((i + 1) * clearH) / (cfg.shelfCount + 1) - botShift);
        const pinGrp = createDefaultHardwareGroup('shelf_pin_row', baseSide, 'left', {
          rowY: bottomExt + Math.max(20, shelfLocalY),
        });
        groups.push({
          ...pinGrp,
          params: {
            ...pinGrp.params,
            front_offset: xStartOff,
            rear_offset: xEndOff,
          },
        });
      }
    }

    // 對位附加橫板 / 前橫板之左右側板結合孔
    const sideBottomWorldY = (isRightSide ? rightBottomY : leftBottomY) - bottomExt;
    for (const aux of builtAuxEntries) {
      const { spec, worldPos, auxL } = aux;
      if (
        !spec.joinToSides ||
        spec.widthMode !== 'inner_w' ||
        (spec.orientation !== 'front_vertical' && spec.orientation !== 'horizontal')
      ) {
        continue;
      }

      const mainOffsets: number[] =
        cfg.jointMethod === 'K4'
          ? []
          : auxL < 180
            ? [jFront]
            : [jFront, auxL - jRear];
      const dowelOffsets: number[] =
        cfg.jointMethod === 'K4'
          ? [jFront, Math.round(auxL / 2), Math.max(jFront + 20, auxL - jRear)]
          : auxL < 180
            ? [jFront + jSpacing]
            : [jFront + jSpacing, auxL - jRear - jSpacing];

      const pushAuxSideHole = (
        tag: string,
        posAlongAux: number,
        dia: number,
        depth: number,
        isThrough: boolean,
        labelPrefix: string,
      ) => {
        const worldY =
          spec.orientation === 'front_vertical'
            ? worldPos[1] - auxL / 2 + posAlongAux
            : worldPos[1];
        const worldZ =
          spec.orientation === 'front_vertical'
            ? worldPos[2]
            : worldPos[2] + auxL / 2 - posAlongAux;

        const xOnSide = isRightSide ? sideD - (D / 2 - worldZ) : D / 2 - worldZ;
        const yOnSide = worldY - sideBottomWorldY;

        if (xOnSide < 5 || xOnSide > sideD - 5 || yOnSide < 5 || yOnSide > sideH - 5) {
          return;
        }
        groups.push({
          id: `aux-side-${spec.id}-${isRightSide ? 'R' : 'L'}-${tag}`,
          kind: 'custom_hole',
          label: `${spec.partName} ${labelPrefix}`,
          edge: 'bottom',
          face: 'front',
          params: {
            x: Math.round(xOnSide * 10) / 10,
            y: Math.round(yOnSide * 10) / 10,
            diameter: dia,
            depth,
            is_through: isThrough ? 1 : 0,
          },
        });
      };

      const mainDia = cfg.jointMethod === 'K2' ? 3 : cfg.jointMethod === 'K3' ? 8 : 5;
      const mainDepth = cfg.jointMethod === 'K2' ? baseSide.dimensions.thickness : 14;
      const isThrough = cfg.jointMethod === 'K2';

      mainOffsets.forEach((p, idx) =>
        pushAuxSideHole(`m${idx}`, p, mainDia, mainDepth, isThrough, `${cfg.jointMethod}結合孔`),
      );
      dowelOffsets.forEach((p, idx) =>
        pushAuxSideHole(`d${idx}`, p, 8, 14, false, '木榫孔'),
      );
    }

    return groups;
  };

  // 1. 左側板 & 2. 右側板
  const golaSlotY = Math.max(20, sideCoreH - (cfg.golaOffsetFromTopMm ?? 61));
  const leftGolaFeatures: PanelFeature[] = cfg.golaCutoutEnabled
    ? [
        {
          id: 'gola-left',
          feature_code: 'EDGE_NOTCH_RECT',
          target: { edge: 'left' },
          params: { offset_start: golaSlotY, slot_span: 61, depth: 19 },
          cut_banding: 'none',
        },
      ]
    : [];
  const rightGolaFeatures: PanelFeature[] = cfg.golaCutoutEnabled
    ? [
        {
          id: 'gola-right',
          feature_code: 'EDGE_NOTCH_RECT',
          target: { edge: 'right' },
          params: { offset_start: golaSlotY, slot_span: 61, depth: 19 },
          cut_banding: 'none',
        },
      ]
    : [];

  const leftSideRemarkParts: string[] = [];
  if (leftBottomExt > 0) leftSideRemarkParts.push(`下凸${leftBottomExt}`);
  if (leftRearExt > 0) leftSideRemarkParts.push(`後凸${leftRearExt}`);
  if (leftBottomExt > 0 && backMode === 'grooved_8mm') leftSideRemarkParts.push('背溝不洗破');
  if (ext.topFrontRecess) leftSideRemarkParts.push(`頂D${D - ext.topFrontRecess}`);
  if (ext.bottomFrontRecess) leftSideRemarkParts.push(`底D${D - ext.bottomFrontRecess}`);
  if (cfg.golaCutoutEnabled) leftSideRemarkParts.push('切凹直角+造型後不封');
  if (isNoShelfPinRow) leftSideRemarkParts.push('免排');

  const leftSideBase: PanelRecipe = {
    part_id: '01-L',
    part_name: '左側板',
    part_role: 'carcass',
    material_code: cfg.carcassMaterialCode,
    base_shape: 'rectangle',
    dimensions: { length: leftSideH, width: leftSideD, thickness: leftT },
    grain: 'vertical',
    groove_code:
      backMode === 'grooved_8mm' && leftBottomExt === 0 ? '8' : undefined,
    has_shaping: leftGolaFeatures.length > 0 || (leftBottomExt > 0 && backMode === 'grooved_8mm'),
    has_drilling: true,
    edge_banding: {
      top: 1,
      bottom: 1,
      left: 1,
      right: 1,
      codes: { top: 'P', bottom: 'P', left: 'P', right: 'P' },
    },
    features: leftGolaFeatures,
    remarks: { auto_remark: leftSideRemarkParts.join('/') },
  };
  leftSideBase.hardware_groups = buildSidePanelHardware(leftSideBase, false);

  nodes.push({
    label: '左側板',
    positionMm: [
      -W / 2 + leftT / 2,
      leftBottomY + leftCoreH / 2 - leftBottomExt / 2,
      -leftRearExt / 2,
    ],
    rotationRad: [0, Math.PI / 2, 0],
    recipe: mergeExistingFeatures(leftSideBase, existingOverrides),
  });

  const rightSideRemarkParts: string[] = [];
  if (rightBottomExt > 0) rightSideRemarkParts.push(`下凸${rightBottomExt}`);
  if (rightRearExt > 0) rightSideRemarkParts.push(`後凸${rightRearExt}`);
  if (rightBottomExt > 0 && backMode === 'grooved_8mm') rightSideRemarkParts.push('背溝不洗破');
  if (ext.topFrontRecess) rightSideRemarkParts.push(`頂D${D - ext.topFrontRecess}`);
  if (ext.bottomFrontRecess) rightSideRemarkParts.push(`底D${D - ext.bottomFrontRecess}`);
  if (cfg.golaCutoutEnabled && !isCorner) rightSideRemarkParts.push('切凹直角+造型後不封');
  if (isNoShelfPinRow) rightSideRemarkParts.push('免排');

  const rightSideBase: PanelRecipe = {
    part_id: '01-R',
    part_name: '右側板',
    part_role: 'carcass',
    material_code: cfg.carcassMaterialCode,
    base_shape: 'rectangle',
    dimensions: { length: rightSideH, width: rightSideD, thickness: rightT },
    grain: 'vertical',
    groove_code:
      backMode === 'grooved_8mm' && rightBottomExt === 0 ? '8' : undefined,
    has_shaping:
      (!isCorner && rightGolaFeatures.length > 0) ||
      (rightBottomExt > 0 && backMode === 'grooved_8mm'),
    has_drilling: true,
    edge_banding: {
      top: 1,
      bottom: 1,
      left: 1,
      right: 1,
      codes: { top: 'P', bottom: 'P', left: 'P', right: 'P' },
    },
    features: isCorner ? [] : rightGolaFeatures,
    remarks: { auto_remark: rightSideRemarkParts.join('/') },
  };
  rightSideBase.hardware_groups = buildSidePanelHardware(rightSideBase, true);

  nodes.push({
    label: isCorner ? '右側板 (轉角翼)' : '右側板',
    positionMm: [
      W / 2 - rightT / 2,
      rightBottomY + rightCoreH / 2 - rightBottomExt / 2,
      isCorner ? -D / 2 + armD / 2 : -rightRearExt / 2,
    ],
    rotationRad: [0, -Math.PI / 2, 0],
    recipe: mergeExistingFeatures(rightSideBase, existingOverrides),
  });

  // 3. 底板 & 4. 頂板（支援四角落個別設定 側蓋頂底 / 頂底蓋側）
  const botLeftX = -W / 2 + (blHoriz ? -(ext.bottomLeft ?? 0) : leftT);
  const botRightX = W / 2 + (brHoriz ? (ext.bottomRight ?? 0) : -rightT);
  const bottomW = Math.max(40, botRightX - botLeftX);
  const bottomCenterX = (botLeftX + botRightX) / 2;
  const bottomD =
    blHoriz || brHoriz
      ? D + (ext.bottomRear ?? 0) - (ext.bottomFrontRecess ?? 0)
      : Math.max(40, innerD - (ext.bottomFrontRecess ?? 0));
  const bottomRemarkParts: string[] = [];
  if (ext.bottomLeft) bottomRemarkParts.push(`左凸${ext.bottomLeft}`);
  if (ext.bottomRight) bottomRemarkParts.push(`右凸${ext.bottomRight}`);
  if (ext.bottomRear) bottomRemarkParts.push(`後凸${ext.bottomRear}`);

  const bottomBase: PanelRecipe = {
    part_id: '02-B',
    part_name: '底板',
    part_role: 'carcass',
    material_code: cfg.carcassMaterialCode,
    base_shape: 'rectangle',
    dimensions: { length: bottomD, width: bottomW, thickness: bottomT },
    grain: 'horizontal',
    groove_code: backMode === 'grooved_8mm' ? '8' : undefined,
    has_drilling: true,
    lamination:
      bottomT >= 25
        ? { is_laminated: true, face_thickness: 8, face_deduction: 1, cut_allowance: 20, core_source: 'offcut_fill' }
        : undefined,
    edge_banding: {
      top: 1,
      bottom: 1,
      left: blHoriz ? 1 : 0,
      right: brHoriz ? 1 : 0,
      codes: { top: 'P', bottom: 'P', left: blHoriz ? 'P' : 'none', right: brHoriz ? 'P' : 'none' },
    },
    features: cornerFeatureForHoriz(),
    remarks: { auto_remark: bottomRemarkParts.join('/') },
  };
  const makeHorizCornerJoint = (
    base: PanelRecipe,
    edge: 'left' | 'right',
    isHorizOver: boolean,
    face: 'front' | 'back',
    extMm: number,
  ): HardwarePlacementGroup => {
    if (isHorizOver) {
      const sideT = edge === 'left' ? leftT : rightT;
      const grp = applyJointHoleParams(createDefaultHardwareGroup(jointSideKind, base, edge), {
        face,
      });
      return {
        ...grp,
        params: { ...grp.params, col_x: sideT / 2 + extMm },
      };
    }
    return applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, base, edge), {
      face,
    });
  };

  const addDividerJointsOnHoriz = (
    horizBase: PanelRecipe,
    horizCenterX: number,
    horizCenterZ: number,
    horizD: number,
    horizW: number,
    zone: NonNullable<CabinetConfig['zones']>[number] | undefined,
    face: 'front' | 'back',
  ): HardwarePlacementGroup[] => {
    if (!zone || zone.type === 'drawers') return [];
    const divCount = Math.max(0, Math.min(3, Math.round(zone.verticalDividerCount ?? 0)));
    if (divCount === 0) return [];
    const bayCount = divCount + 1;
    const bayW = Math.max(40, (innerW - divCount * t) / bayCount);
    const frontEdgeZ = horizCenterZ + horizD / 2;
    const backEdgeZ = horizCenterZ - horizD / 2;
    const vFrontZ = fixedShelfZ + fixedShelfD / 2;
    const vBackZ = fixedShelfZ - fixedShelfD / 2;
    const frontOff = Math.max(15, Math.round((frontEdgeZ - vFrontZ + jFront) * 10) / 10);
    const rearOff = Math.max(15, Math.round((vBackZ - backEdgeZ + jRear) * 10) / 10);

    const out: HardwarePlacementGroup[] = [];
    for (let di = 0; di < divCount; di++) {
      const divX = -innerW / 2 + (di + 1) * bayW + di * t + t / 2;
      const grp = applyJointHoleParams(
        createDefaultHardwareGroup(jointSideKind, horizBase, 'left'),
        { face, front: frontOff, rear: rearOff },
      );
      out.push({
        ...grp,
        id: `builtin-side-div-${di + 1}-${horizBase.part_id}-${face}`,
        label: `中立板 #${di + 1} 對位 (${cfg.jointMethod})`,
        params: {
          ...grp.params,
          col_x: Math.round((divX - horizCenterX + horizW / 2) * 10) / 10,
        },
      });
    }
    return out;
  };

  const botCamFace: 'front' | 'back' = cfg.hideBottomCamDown ? 'back' : 'front';
  const bottomCenterZ = bodyCenterZ - (ext.bottomFrontRecess ?? 0) / 2;
  bottomBase.hardware_groups = [
    ...(isCorner
      ? [makeHorizCornerJoint(bottomBase, 'left', blHoriz, blHoriz ? 'front' : botCamFace, ext.bottomLeft ?? 0)]
      : [
          makeHorizCornerJoint(bottomBase, 'left', blHoriz, blHoriz ? 'front' : botCamFace, ext.bottomLeft ?? 0),
          makeHorizCornerJoint(bottomBase, 'right', brHoriz, brHoriz ? 'front' : botCamFace, ext.bottomRight ?? 0),
        ]),
    ...(hasZones
      ? addDividerJointsOnHoriz(
          bottomBase,
          bottomCenterX,
          bottomCenterZ,
          bottomD,
          bottomW,
          resolvedZones[0]?.zone,
          'front',
        )
      : []),
  ];

  nodes.push({
    label: isCorner ? `底板 (${shape === 'l_corner' ? 'L型' : '五角'})` : '底板',
    positionMm: [
      bottomCenterX,
      bodyBottomY + bottomT / 2,
      bottomCenterZ,
    ],
    rotationRad: [-Math.PI / 2, 0, 0],
    recipe: mergeExistingFeatures(bottomBase, existingOverrides),
  });

  const topLeftX = -W / 2 + (tlHoriz ? -(ext.topLeft ?? 0) : leftT);
  const topRightX = W / 2 + (trHoriz ? (ext.topRight ?? 0) : -rightT);
  const topW = Math.max(40, topRightX - topLeftX);
  const topCenterX = (topLeftX + topRightX) / 2;
  const topD =
    tlHoriz || trHoriz
      ? D + (ext.topRear ?? 0) - (ext.topFrontRecess ?? 0)
      : Math.max(40, innerD - (ext.topFrontRecess ?? 0));
  const topRemarkParts: string[] = [];
  if (ext.topLeft) topRemarkParts.push(`左凸${ext.topLeft}`);
  if (ext.topRight) topRemarkParts.push(`右凸${ext.topRight}`);
  if (ext.topRear) topRemarkParts.push(`後凸${ext.topRear}`);

  const topBase: PanelRecipe = {
    part_id: '02-T',
    part_name: '頂板',
    part_role: 'carcass',
    material_code: cfg.carcassMaterialCode,
    base_shape: 'rectangle',
    dimensions: { length: topD, width: topW, thickness: topT },
    grain: 'horizontal',
    groove_code: backMode === 'grooved_8mm' ? '8' : undefined,
    has_drilling: true,
    lamination:
      topT >= 25
        ? { is_laminated: true, face_thickness: 8, face_deduction: 1, cut_allowance: 20, core_source: 'offcut_fill' }
        : undefined,
    edge_banding: {
      top: 1,
      bottom: 1,
      left: tlHoriz ? 1 : 0,
      right: trHoriz ? 1 : 0,
      codes: { top: 'P', bottom: 'P', left: tlHoriz ? 'P' : 'none', right: trHoriz ? 'P' : 'none' },
    },
    features: cornerFeatureForHoriz(),
    remarks: { auto_remark: topRemarkParts.join('/') },
  };
  const topCenterZ = bodyCenterZ - (ext.topFrontRecess ?? 0) / 2;
  topBase.hardware_groups = [
    ...(isCorner
      ? [makeHorizCornerJoint(topBase, 'left', tlHoriz, 'back', ext.topLeft ?? 0)]
      : [
          makeHorizCornerJoint(topBase, 'left', tlHoriz, 'back', ext.topLeft ?? 0),
          makeHorizCornerJoint(topBase, 'right', trHoriz, 'back', ext.topRight ?? 0),
        ]),
    ...(hasZones
      ? addDividerJointsOnHoriz(
          topBase,
          topCenterX,
          topCenterZ,
          topD,
          topW,
          resolvedZones[resolvedZones.length - 1]?.zone,
          'back',
        )
      : []),
  ];

  nodes.push({
    label: isCorner ? `頂板 (${shape === 'l_corner' ? 'L型' : '五角'})` : '頂板',
    positionMm: [
      topCenterX,
      bodyBottomY + bodyH - topT / 2,
      topCenterZ,
    ],
    rotationRad: [-Math.PI / 2, 0, 0],
    recipe: mergeExistingFeatures(topBase, existingOverrides),
  });

  // 5. 固隔（固定隔板）與 活隔（活動層板）
  const fixedCount = cfg.fixedShelfCount ?? 0;
  for (let fi = 0; fi < fixedCount; fi++) {
    const fy = bodyBottomY + bottomT + ((fi + 1) * clearH) / (fixedCount + 1);
    const fixBase: PanelRecipe = {
      part_id: `02-FS${fi + 1}`,
      part_name: '固隔',
      part_role: 'carcass',
      material_code: cfg.carcassMaterialCode,
      base_shape: 'rectangle',
      dimensions: { length: fixedShelfD, width: innerW, thickness: t },
      grain: 'horizontal',
      has_drilling: true,
      edge_banding: { top: 1, bottom: 1, left: 0, right: 0, codes: { top: 'P', bottom: 'P', left: 'none', right: 'none' } },
      features: cornerFeatureForHoriz(),
      hardware_groups: [
        applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, bottomBase, 'left')),
        applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, bottomBase, 'right')),
      ],
    };
    nodes.push({
      label: `固隔 #${fi + 1}`,
      positionMm: [0, fy, fixedShelfZ],
      rotationRad: [-Math.PI / 2, 0, 0],
      recipe: mergeExistingFeatures(fixBase, existingOverrides),
    });
  }

  if (hasZones) {
    dividerLocalYs.forEach((divLocalY, idx) => {
      const divBase: PanelRecipe = {
        part_id: `02-M${idx + 1}`,
        part_name: `中橫固定板 #${idx + 1}`,
        part_role: 'carcass',
        material_code: cfg.carcassMaterialCode,
        base_shape: 'rectangle',
        dimensions: { length: fixedShelfD, width: innerW, thickness: t },
        grain: 'horizontal',
        has_drilling: true,
        edge_banding: { top: 0, bottom: 1, left: 0, right: 0 },
        features: [],
        remarks: { auto_remark: `分區分隔固定板；左右端 ${cfg.jointMethod} 結合孔` },
      };
      divBase.hardware_groups = [
        applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, divBase, 'left')),
        applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, divBase, 'right')),
        ...addDividerJointsOnHoriz(
          divBase,
          0,
          fixedShelfZ,
          fixedShelfD,
          innerW,
          resolvedZones[idx]?.zone,
          'back',
        ),
        ...addDividerJointsOnHoriz(
          divBase,
          0,
          fixedShelfZ,
          fixedShelfD,
          innerW,
          resolvedZones[idx + 1]?.zone,
          'front',
        ),
      ];
      nodes.push({
        label: `中橫固定板 #${idx + 1}`,
        positionMm: [innerCenterX, bodyBottomY + divLocalY, fixedShelfZ],
        rotationRad: [-Math.PI / 2, 0, 0],
        recipe: mergeExistingFeatures(divBase, existingOverrides),
      });
    });
  } else {
    const shelfD = backMode === 'none' ? Math.max(80, D - 12) : Math.max(80, D - backClearance - 12);
    const shelfZ = backMode === 'none' ? 0 : backClearance / 2;
    for (let i = 0; i < cfg.shelfCount; i++) {
      const shelfY = bodyBottomY + bottomT + ((i + 1) * clearH) / (cfg.shelfCount + 1);
      nodes.push({
        label: `活隔 #${i + 1}`,
        positionMm: [innerCenterX, shelfY, shelfZ],
        rotationRad: [-Math.PI / 2, 0, 0],
        recipe: mergeExistingFeatures(
          {
            part_id: `03-S${i + 1}`,
            part_name: '活隔',
            part_role: 'carcass',
            material_code: cfg.carcassMaterialCode,
            base_shape: 'rectangle',
            dimensions: { length: shelfD, width: Math.max(40, innerW - 1), thickness: t },
            grain: 'horizontal',
            has_drilling: false,
            edge_banding: { top: 1, bottom: 1, left: 1, right: 0, codes: { top: 'P', bottom: 'P', left: 'P', right: 'none' } },
            features: cornerFeatureForHoriz(),
            hardware_groups: [],
          },
          existingOverrides,
        ),
      });
    }
  }

  // 6. 背拉橫板（8mm 嵌溝背板櫃自動配深 100mm 橫板：H >= 1200 配 2 片，否則配 1 片）與 背板
  if (backMode === 'grooved_8mm' && !isCorner) {
    const railCount = bodyH >= 1200 ? 2 : 1;
    for (let ri = 0; ri < railCount; ri++) {
      const ry =
        railCount === 1
          ? bodyBottomY + bodyH - topT - 50
          : ri === 0
            ? bodyBottomY + bodyH - topT - 50
            : bodyBottomY + bottomT + 50;
      const railRecipe: PanelRecipe = {
        part_id: `04-RL${ri + 1}`,
        part_name: '橫板',
        part_role: 'carcass',
        material_code: cfg.carcassMaterialCode,
        base_shape: 'rectangle',
        dimensions: { length: 100, width: innerW, thickness: t },
        grain: 'horizontal',
        has_drilling: true,
        edge_banding: { top: 1, bottom: 1, left: 0, right: 0, codes: { top: 'P', bottom: 'P', left: 'none', right: 'none' } },
        features: [],
        hardware_groups: [],
      };
      nodes.push({
        label: `背拉橫板 #${ri + 1}`,
        positionMm: [0, ry, -D / 2 + Math.max(t / 2, backRearOff / 2)],
        rotationRad: [0, 0, 0],
        recipe: mergeExistingFeatures(railRecipe, existingOverrides),
      });
    }

    const backZ = -D / 2 + backRearOff + backT / 2;
    nodes.push({
      label: `背板 (${backT}mm / 離後${backRearOff}mm)`,
      positionMm: [0, bodyBottomY + bodyH / 2, backZ],
      rotationRad: [0, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: '04-BK',
          part_name: '背板',
          part_role: 'carcass',
          material_code: cfg.carcassMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: clearH + 10, width: innerW + 10, thickness: backT },
          grain: 'vertical',
          has_drilling: false,
          edge_banding: { top: 0, bottom: 0, left: 0, right: 0, codes: { top: 'none', bottom: 'none', left: 'none', right: 'none' } },
          features: [],
          hardware_groups: [],
          remarks: { auto_remark: `厚${backT}mm/離後緣${backRearOff}mm` },
        },
        existingOverrides,
      ),
    });
  } else if (backMode === 'thick_flush') {
    const backZ = -D / 2 + backRearOff + backT / 2;
    nodes.push({
      label: `${backT}MM背板 (離後${backRearOff}mm)`,
      positionMm: [0, bodyBottomY + bottomT + clearH / 2, backZ],
      rotationRad: [0, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: '04-BKT',
          part_name: `${backT}MM背板`,
          part_role: 'carcass',
          material_code: cfg.carcassMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: Math.max(60, clearH - 1), width: Math.max(60, innerW - 1), thickness: backT },
          grain: 'vertical',
          has_drilling: true,
          edge_banding: { top: 1, bottom: 1, left: 1, right: 1, codes: { top: 'P', bottom: 'P', left: 'P', right: 'P' } },
          features: [],
          hardware_groups: [],
          remarks: { auto_remark: backRearOff > 0 ? `封4P/離後緣${backRearOff}mm` : '封4P' },
        },
        existingOverrides,
      ),
    });
  }

  // 7. 踢腳板
  if (plinthH > 0 && (cfg.includePlinthInCabinet ?? true)) {
    const plinthW = isCorner ? W - cornerCutW : W;
    const plinthX = isCorner ? -cornerCutW / 2 : 0;
    nodes.push({
      label: '踢腳板',
      positionMm: [plinthX, plinthH / 2, D / 2 - 40 - t / 2],
      rotationRad: [0, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: '05-PL',
          part_name: `${t}mm封板`,
          part_role: 'filler',
          material_code: cfg.carcassMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: plinthH, width: plinthW, thickness: t },
          grain: 'horizontal',
          has_drilling: false,
          edge_banding: { top: 1, bottom: 1, left: 1, right: 1, codes: { top: 'P', bottom: 'P', left: 'P', right: 'P' } },
          features: [],
          hardware_groups: [],
          remarks: { auto_remark: '前踢腳板' },
        },
        existingOverrides,
      ),
    });
  }

  // 共用五件式木抽盒建構輔助函式
  const pushFivePieceDrawer = (opts: {
    idPrefix: string;
    labelPrefix: string;
    frontCenterY: number;
    frontH: number;
    frontW: number;
    frontZ: number;
    doorT: number;
    centerX?: number;
    bayInnerW?: number;
  }) => {
    const usableD =
      backMode === 'grooved_8mm' ? D - 29 : backMode === 'thick_flush' ? D - t : D - 10;
    const slideSpec = selectDrawerSlideSpec(usableD);
    const boxD = slideSpec.lengthMm;
    const effInnerW = opts.bayInnerW ?? innerW;
    const cx = opts.centerX ?? 0;
    const boxOuterW = Math.max(80, effInnerW - 27);
    const subHorizW = Math.max(60, effInnerW - 27 - 2 * t);
    const boxH = Math.max(60, Math.min(125, Math.round(opts.frontH - 60)));
    const bottomW = subHorizW + 10;
    const bottomD = Math.max(60, boxD - 2 * t + 10);
    const boxCenterZ = D / 2 - 10 - boxD / 2;

    const handleDeco = buildDoorHandleDecorations(
      cfg.doorHandleType,
      opts.frontW,
      opts.frontH,
    );

    // (1) 外抽頭 D抽頭
    nodes.push({
      label: `${opts.labelPrefix}抽頭`,
      positionMm: [cx, opts.frontCenterY, opts.frontZ],
      rotationRad: [0, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: `${opts.idPrefix}DF`,
          part_name: 'D抽頭',
          part_role: 'door',
          material_code: cfg.doorMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: Math.round(opts.frontH), width: Math.round(opts.frontW), thickness: opts.doorT },
          grain: 'vertical',
          is_bevel_handle: handleDeco.isBevel,
          has_shaping: handleDeco.hasShaping,
          has_drilling: false,
          edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
          features: handleDeco.features,
          hardware_groups: [],
          remarks: { auto_remark: handleDeco.remarkSuffix },
        },
        existingOverrides,
      ),
    });

    // (2) 抽牆左
    nodes.push({
      label: `${opts.labelPrefix}抽牆左`,
      positionMm: [cx - boxOuterW / 2 + t / 2, opts.frontCenterY - 8, boxCenterZ],
      rotationRad: [0, Math.PI / 2, Math.PI / 2],
      recipe: mergeExistingFeatures(
        {
          part_id: `${opts.idPrefix}DL`,
          part_name: '抽牆左',
          part_role: 'carcass',
          material_code: cfg.carcassMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: boxD, width: boxH, thickness: t },
          grain: 'vertical',
          groove_code: '108',
          has_drilling: true,
          edge_banding: { top: 1, bottom: 1, left: 1, right: 1, codes: { top: 'P', bottom: 'P', left: 'P', right: 'P' } },
          features: [],
          hardware_groups: [],
        },
        existingOverrides,
      ),
    });

    // (3) 抽牆右
    nodes.push({
      label: `${opts.labelPrefix}抽牆右`,
      positionMm: [cx + boxOuterW / 2 - t / 2, opts.frontCenterY - 8, boxCenterZ],
      rotationRad: [0, -Math.PI / 2, Math.PI / 2],
      recipe: mergeExistingFeatures(
        {
          part_id: `${opts.idPrefix}DR`,
          part_name: '抽牆右',
          part_role: 'carcass',
          material_code: cfg.carcassMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: boxD, width: boxH, thickness: t },
          grain: 'vertical',
          groove_code: '108',
          has_drilling: true,
          edge_banding: { top: 1, bottom: 1, left: 1, right: 1, codes: { top: 'P', bottom: 'P', left: 'P', right: 'P' } },
          features: [],
          hardware_groups: [],
        },
        existingOverrides,
      ),
    });

    // (4) 後抽橫
    nodes.push({
      label: `${opts.labelPrefix}後抽橫`,
      positionMm: [cx, opts.frontCenterY - 8, boxCenterZ - boxD / 2 + t / 2],
      rotationRad: [0, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: `${opts.idPrefix}DB`,
          part_name: '後抽橫',
          part_role: 'carcass',
          material_code: cfg.carcassMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: boxH, width: subHorizW, thickness: t },
          grain: 'horizontal',
          groove_code: '108',
          has_drilling: true,
          edge_banding: { top: 1, bottom: 1, left: 0, right: 0, codes: { top: 'P', bottom: 'P', left: 'none', right: 'none' } },
          features: [],
          hardware_groups: [],
        },
        existingOverrides,
      ),
    });

    // (5) 前抽橫
    nodes.push({
      label: `${opts.labelPrefix}前抽橫`,
      positionMm: [cx, opts.frontCenterY - 8, boxCenterZ + boxD / 2 - t / 2],
      rotationRad: [0, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: `${opts.idPrefix}DFR`,
          part_name: '前抽橫',
          part_role: 'carcass',
          material_code: cfg.carcassMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: boxH, width: subHorizW, thickness: t },
          grain: 'horizontal',
          groove_code: '108',
          has_drilling: true,
          edge_banding: { top: 1, bottom: 1, left: 0, right: 0, codes: { top: 'P', bottom: 'P', left: 'none', right: 'none' } },
          features: [],
          hardware_groups: [],
        },
        existingOverrides,
      ),
    });

    // (6) 8mm 抽底
    nodes.push({
      label: `${opts.labelPrefix}抽底`,
      positionMm: [cx, opts.frontCenterY - 8 - boxH / 2 + 10, boxCenterZ],
      rotationRad: [-Math.PI / 2, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: `${opts.idPrefix}DM`,
          part_name: '抽底',
          part_role: 'carcass',
          material_code: cfg.carcassMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: bottomD, width: bottomW, thickness: 8 },
          grain: 'horizontal',
          has_drilling: false,
          edge_banding: { top: 0, bottom: 0, left: 0, right: 0, codes: { top: 'none', bottom: 'none', left: 'none', right: 'none' } },
          features: [],
          hardware_groups: [],
        },
        existingOverrides,
      ),
    });
  };

  // ============================================================================
  // 8 & 9. 垂直分區堆疊生成 或 單區抽屜+門板生成
  // ============================================================================
  if (hasZones) {
    const gap = 3;
    const doorT = cfg.doorThicknessMm;
    const overlay = cfg.doorOverlay ?? 'full_overlay_6fen';
    const isInset = overlay === 'inset';
    const outerInset =
      overlay === 'full_overlay_6fen'
        ? 1.5
        : overlay === 'half_overlay_3fen'
          ? t / 2 + 1.5
          : t + 2;
    const overlayLabel =
      overlay === 'full_overlay_6fen'
        ? '6分全蓋'
        : overlay === 'half_overlay_3fen'
          ? '3分半蓋'
          : '入柱內嵌';
    const frontZ = isInset ? D / 2 - doorT / 2 - 2 : D / 2 + doorT / 2 + 2;

    resolvedZones.forEach((rz, zi) => {
      const z = rz.zone;
      const zIdx = zi + 1;

      // 各垂直分區內建中立板 / 固隔 / 活隔（支援開放格與門片區，中立板左右子格可獨立設定）
      if (z.type !== 'drawers') {
        const zDivCount = Math.max(0, Math.min(3, Math.round(z.verticalDividerCount ?? 0)));
        const bayCount = zDivCount + 1;
        const resolvedBays = Array.from({ length: bayCount }, (_, ci) => resolveZoneBay(z, ci));
        const bayW = Math.max(40, (innerW - zDivCount * t) / bayCount);
        const divD = backMode === 'none' ? innerD : Math.max(39, D - backClearance - 1);
        const shelfD =
          backMode === 'none' ? Math.max(80, D - 12) : Math.max(80, D - backClearance - 12);
        const shelfZ = backMode === 'none' ? 0 : backClearance / 2;

        // (a) 中立板（背面 back 朝 -X 左格、正面 front 朝 +X 右格）
        const vCamFace: 'front' | 'back' = z.dividerCamSide === 'left' ? 'back' : 'front';
        for (let di = 0; di < zDivCount; di++) {
          const divX = innerCenterX - innerW / 2 + (di + 1) * bayW + di * t + t / 2;
          const vBase: PanelRecipe = {
            part_id: `02-Z${zIdx}-V${di + 1}`,
            part_name:
              z.dividerCamSide === 'left'
                ? '中立板KD左'
                : z.dividerCamSide === 'right'
                  ? '中立板KD右'
                  : '中立板',
            part_role: 'carcass',
            material_code: cfg.carcassMaterialCode,
            base_shape: 'rectangle',
            dimensions: { length: rz.height, width: divD, thickness: t },
            grain: 'vertical',
            has_drilling: true,
            edge_banding: {
              top: 1,
              bottom: 1,
              left: 1,
              right: 0,
              codes: { top: 'P', bottom: 'P', left: 'P', right: 'none' },
            },
            features: [],
            remarks: {
              auto_remark: `分區${zIdx} 中立板；上下端 ${cfg.jointMethod} 結合孔 (KD朝${z.dividerCamSide === 'left' ? '左' : '右'})`,
            },
          };
          const vGroups: HardwarePlacementGroup[] = [
            applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, vBase, 'top'), {
              face: vCamFace,
            }),
            applyJointHoleParams(createDefaultHardwareGroup(jointHorizKind, vBase, 'bottom'), {
              face: vCamFace,
            }),
          ];

          const appendDividerSidePins = (bay: CabinetZoneBay, face: 'front' | 'back', faceTag: string) => {
            const bPinMode = bay.pinRowMode ?? 'per_shelf';
            if (bPinMode === 'zone_fill') {
              const bSpec = resolveZonePinSpec(bay, rz.height, jFront, jRear);
              const divRearOff =
                backMode === 'none'
                  ? bSpec.rearOffsetMm
                  : Math.max(10, Math.round((bSpec.rearOffsetMm - backClearance - 0.5) * 100) / 100);
              const divPinDepth = Math.min(10, Math.floor(t / 2));
              const baseZonePin = createDefaultHardwareGroup('shelf_pin_zone', vBase, 'left');
              vGroups.push({
                ...baseZonePin,
                id: `v-zone-pin-${face}-${zIdx}-${di}`,
                label: `分區${zIdx} 系統排孔 (${faceTag})`,
                face,
                params: {
                  ...baseZonePin.params,
                  zone_start_y: 0,
                  zone_height: rz.height,
                  top_offset: bSpec.topOffsetMm,
                  bottom_offset: bSpec.bottomOffsetMm,
                  pin_pitch: bSpec.pitchMm,
                  mid_threshold: bSpec.midThresholdMm,
                  min_pair_gap: bSpec.minPairGapMm,
                  row_count: bSpec.rowCount,
                  front_offset: bSpec.frontOffsetMm,
                  rear_offset: divRearOff,
                  single_row_end: 0,
                  pin_depth: divPinDepth,
                },
              });
            } else if (bPinMode === 'per_shelf') {
              const bShelfCount = Math.max(0, Math.min(6, Math.round(bay.shelfCount ?? 0)));
              for (let si = 0; si < bShelfCount; si++) {
                const shelfRowY = Math.max(
                  20,
                  Math.round(((si + 1) * rz.height) / (bShelfCount + 1)),
                );
                const basePin = createDefaultHardwareGroup('shelf_pin_row', vBase, 'left', {
                  rowY: shelfRowY,
                });
                vGroups.push({
                  ...basePin,
                  id:
                    face === 'back'
                      ? `v-pin-back-${zIdx}-${di}-${si}`
                      : `shelf_pin_row-${zIdx}-${di}-${si}`,
                  face,
                  params: {
                    ...basePin.params,
                    front_offset: jFront,
                    rear_offset: jRear,
                    depth: Math.min(10, Math.floor(t / 2)),
                  },
                });
              }
            }
          };

          appendDividerSidePins(resolvedBays[di], 'back', '左格');
          appendDividerSidePins(resolvedBays[di + 1], 'front', '右格');

          vBase.hardware_groups = vGroups;
          nodes.push({
            label: `分區${zIdx} 中立板 #${di + 1}`,
            positionMm: [divX, rz.bottomY + rz.height / 2, fixedShelfZ],
            rotationRad: [0, Math.PI / 2, 0],
            recipe: mergeExistingFeatures(vBase, existingOverrides),
          });
        }

        // (b) 固隔 & (c) 活隔（依各子格獨立設定）
        resolvedBays.forEach((bay, ci) => {
          const bayCenterX = innerCenterX - innerW / 2 + ci * (bayW + t) + bayW / 2;
          const bPinMode = bay.pinRowMode ?? 'per_shelf';
          const bPinSpec = resolveZonePinSpec(bay, rz.height, jFront, jRear);
          const bFixedCount = Math.max(0, Math.min(5, Math.round(bay.fixedShelfCount ?? 0)));
          const bShelfCount = Math.max(0, Math.min(6, Math.round(bay.shelfCount ?? 0)));

          const fixedYs = resolveFixedShelfWorldYs(rz, bay, bFixedCount);
          fixedYs.forEach((fy, fi) => {
            const fsBase: PanelRecipe = {
              part_id:
                bayCount > 1
                  ? `02-Z${zIdx}-FS${fi + 1}-C${ci + 1}`
                  : `02-Z${zIdx}-FS${fi + 1}`,
              part_name: '固隔',
              part_role: 'carcass',
              material_code: cfg.carcassMaterialCode,
              base_shape: 'rectangle',
              dimensions: { length: divD, width: bayW, thickness: t },
              grain: 'horizontal',
              has_drilling: true,
              edge_banding: {
                top: 1,
                bottom: 1,
                left: 0,
                right: 0,
                codes: { top: 'P', bottom: 'P', left: 'none', right: 'none' },
              },
              features: [],
              remarks: {
                auto_remark:
                  bPinMode === 'zone_fill'
                    ? `分區${zIdx} 固隔；雙端固隔器 (對位系統排孔)`
                    : `分區${zIdx} 固隔；左右端 ${cfg.jointMethod} 結合孔`,
              },
            };
            if (bPinMode === 'zone_fill') {
              const fsc = createDefaultHardwareGroup('fixed_shelf_connector', fsBase, 'left');
              const fsRearOff =
                backMode === 'none'
                  ? bPinSpec.rearOffsetMm
                  : Math.max(12, Math.round((bPinSpec.rearOffsetMm - backClearance - 0.5) * 100) / 100);
              fsBase.hardware_groups = [
                {
                  ...fsc,
                  params: {
                    ...fsc.params,
                    front_offset: bPinSpec.frontOffsetMm,
                    rear_offset: fsRearOff,
                  },
                },
              ];
            } else {
              fsBase.hardware_groups = [
                createDefaultHardwareGroup(jointHorizKind, fsBase, 'left'),
                createDefaultHardwareGroup(jointHorizKind, fsBase, 'right'),
              ];
            }
            nodes.push({
              label:
                bayCount > 1
                  ? `分區${zIdx} 固隔 #${fi + 1}-${ci + 1}`
                  : `分區${zIdx} 固隔 #${fi + 1}`,
              positionMm: [bayCenterX, fy, fixedShelfZ],
              rotationRad: [-Math.PI / 2, 0, 0],
              recipe: mergeExistingFeatures(fsBase, existingOverrides),
            });
          });

          for (let si = 0; si < bShelfCount; si++) {
            const sy = rz.bottomY + ((si + 1) * rz.height) / (bShelfCount + 1);
            nodes.push({
              label:
                bayCount > 1
                  ? `分區${zIdx} 活隔 #${si + 1}-${ci + 1}`
                  : `分區${zIdx} 活隔 #${si + 1}`,
              positionMm: [bayCenterX, sy, shelfZ],
              rotationRad: [-Math.PI / 2, 0, 0],
              recipe: mergeExistingFeatures(
                {
                  part_id:
                    bayCount > 1
                      ? `03-Z${zIdx}-S${si + 1}-C${ci + 1}`
                      : `03-Z${zIdx}-S${si + 1}`,
                  part_name: '活隔',
                  part_role: 'carcass',
                  material_code: cfg.carcassMaterialCode,
                  base_shape: 'rectangle',
                  dimensions: {
                    length: shelfD,
                    width: Math.max(40, bayW - 1),
                    thickness: t,
                  },
                  grain: 'horizontal',
                  has_drilling: false,
                  edge_banding: { top: 1, bottom: 1, left: 1, right: 0 },
                  features: [],
                  hardware_groups: [],
                },
                existingOverrides,
              ),
            });
          }
        });
      }

      const zDivCountForDoors = Math.max(0, Math.min(3, Math.round(z.verticalDividerCount ?? 0)));
      const bayCountForDoors = zDivCountForDoors + 1;
      const hasIndependentBays =
        z.type !== 'drawers' && bayCountForDoors > 1 && Array.isArray(z.bays) && z.bays.length > 0;

      if (hasIndependentBays) {
        const bayW = Math.max(40, (innerW - zDivCountForDoors * t) / bayCountForDoors);
        const doorH = isInset ? Math.max(100, rz.height - 4) : rz.height + t - 3;
        const doorCenterY = rz.bottomY + rz.height / 2;

        for (let ci = 0; ci < bayCountForDoors; ci++) {
          const bay = resolveZoneBay(z, ci);
          const bayType = bay.type ?? (z.type === 'open' ? 'open' : z.type === 'drawers' ? 'drawers' : 'doors');
          const bayLeftInnerX = innerCenterX - innerW / 2 + ci * (bayW + t);
          const bayRightInnerX = bayLeftInnerX + bayW;
          const leftOut = ci === 0 ? (isInset ? -2 : leftT - outerInset) : (isInset ? -2 : t / 2 - gap / 2);
          const rightOut =
            ci === bayCountForDoors - 1 ? (isInset ? -2 : rightT - outerInset) : (isInset ? -2 : t / 2 - gap / 2);
          const baySpanX = bayW + leftOut + rightOut;
          const baySpanCenterX = (bayLeftInnerX - leftOut + (bayRightInnerX + rightOut)) / 2;

          if (bayType === 'drawers') {
            const dc = Math.max(1, Math.min(3, bay.drawerCount ?? z.drawerCount ?? 2));
            const eachFrontH = Math.max(
              80,
              (rz.height + (isInset ? -4 : t - 3) - gap * (dc - 1)) / dc,
            );
            const frontW = Math.max(60, baySpanX);
            const bayCenterX = (bayLeftInnerX + bayRightInnerX) / 2;
            for (let di = 0; di < dc; di++) {
              const frontCenterY =
                rz.bottomY + rz.height - eachFrontH / 2 - di * (eachFrontH + gap);
              pushFivePieceDrawer({
                idPrefix: `08-Z${zIdx}-C${ci + 1}-D${di + 1}-`,
                labelPrefix: `分區${zIdx}-${ci + 1}第${di + 1}`,
                frontCenterY,
                frontH: eachFrontH,
                frontW,
                frontZ,
                doorT,
                centerX: bayCenterX,
                bayInnerW: bayW,
              });
            }
            continue;
          }

          if (bayType !== 'doors') continue;
          const bDoorStyle = bay.doorStyle ?? z.doorStyle;
          const bDoorCount = bay.doorCount ?? z.doorCount;
          const styleLabel = bDoorStyle === 'alu_glass' ? '鋁框玻璃門' : '門板';

          if (bDoorCount === 1) {
            const doorW = Math.max(60, baySpanX);
            const hingeEdge = bay.doorHingeSide === 'right' ? 'right' : 'left';
            const d1: PanelRecipe = {
              part_id: `06-Z${zIdx}-C${ci + 1}-D1`,
              part_name: `${hingeEdge === 'right' ? 'DL' : 'DR'}${styleLabel}`,
              part_role: 'door',
              door_style: bDoorStyle,
              material_code: cfg.doorMaterialCode,
              base_shape: 'rectangle',
              dimensions: { length: doorH, width: doorW, thickness: doorT },
              grain: 'vertical',
              has_drilling: false,
              edge_banding: {
                top: 2,
                bottom: 2,
                left: 2,
                right: 2,
                codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' },
              },
              features: [],
              hardware_groups: buildDoorHingeGroups(
                doorH,
                doorT,
                hingeEdge,
                cfg.doorDrillPreset,
                cfg.hingeBrand,
                cfg.hingeDowel,
                { doorWidthMm: doorW, handleType: cfg.doorHandleType, doubleTopHinge: cfg.heavyDoorDoubleTopHinge },
              ),
            };
            d1.remarks = { auto_remark: `${overlayLabel}；${formatDoorHingeRemark(d1)}` };
            nodes.push({
              label: `分區${zIdx}-${ci + 1} ${styleLabel}`,
              positionMm: [baySpanCenterX, doorCenterY, frontZ],
              rotationRad: [0, 0, 0],
              recipe: mergeExistingFeatures(d1, existingOverrides),
            });
          } else {
            const doorW = Math.max(50, (baySpanX - gap) / 2);
            const leftDoorX = baySpanCenterX - (baySpanX - doorW) / 2;
            const rightDoorX = baySpanCenterX + (baySpanX - doorW) / 2;

            const dl: PanelRecipe = {
              part_id: `06-Z${zIdx}-C${ci + 1}-DL`,
              part_name: `DL${styleLabel}`,
              part_role: 'door',
              door_style: bDoorStyle,
              material_code: cfg.doorMaterialCode,
              base_shape: 'rectangle',
              dimensions: { length: doorH, width: doorW, thickness: doorT },
              grain: 'vertical',
              has_drilling: false,
              edge_banding: {
                top: 2,
                bottom: 2,
                left: 2,
                right: 2,
                codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' },
              },
              features: [],
              hardware_groups: buildDoorHingeGroups(
                doorH,
                doorT,
                'left',
                cfg.doorDrillPreset,
                cfg.hingeBrand,
                cfg.hingeDowel,
                { doorWidthMm: doorW, handleType: cfg.doorHandleType, doubleTopHinge: cfg.heavyDoorDoubleTopHinge },
              ),
            };
            dl.remarks = { auto_remark: `${overlayLabel}；${formatDoorHingeRemark(dl)}` };

            const dr: PanelRecipe = {
              part_id: `06-Z${zIdx}-C${ci + 1}-DR`,
              part_name: `DR${styleLabel}`,
              part_role: 'door',
              door_style: bDoorStyle,
              material_code: cfg.doorMaterialCode,
              base_shape: 'rectangle',
              dimensions: { length: doorH, width: doorW, thickness: doorT },
              grain: 'vertical',
              has_drilling: false,
              edge_banding: {
                top: 2,
                bottom: 2,
                left: 2,
                right: 2,
                codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' },
              },
              features: [],
              hardware_groups: buildDoorHingeGroups(
                doorH,
                doorT,
                'right',
                cfg.doorDrillPreset,
                cfg.hingeBrand,
                cfg.hingeDowel,
                { doorWidthMm: doorW, handleType: cfg.doorHandleType, doubleTopHinge: cfg.heavyDoorDoubleTopHinge },
              ),
            };
            dr.remarks = { auto_remark: `${overlayLabel}；${formatDoorHingeRemark(dr)}` };

            nodes.push(
              {
                label: `分區${zIdx}-${ci + 1} 左${styleLabel}`,
                positionMm: [leftDoorX, doorCenterY, frontZ],
                rotationRad: [0, 0, 0],
                recipe: mergeExistingFeatures(dl, existingOverrides),
              },
              {
                label: `分區${zIdx}-${ci + 1} 右${styleLabel}`,
                positionMm: [rightDoorX, doorCenterY, frontZ],
                rotationRad: [0, 0, 0],
                recipe: mergeExistingFeatures(dr, existingOverrides),
              },
            );
          }
        }
      } else if (
        z.type === 'open' &&
        !(z.bays?.[0]?.type === 'doors')
      ) {
        // 已於上方統一生成中立板 / 固隔 / 活隔
      } else if (z.type === 'drawers') {
        const dc = Math.max(1, Math.min(3, z.drawerCount));
        const eachFrontH = Math.max(80, (rz.height + (isInset ? -4 : t - 3) - gap * (dc - 1)) / dc);
        const frontW = Math.max(80, W - outerInset * 2);

        for (let di = 0; di < dc; di++) {
          const frontCenterY =
            rz.bottomY + rz.height - eachFrontH / 2 - di * (eachFrontH + gap);
          pushFivePieceDrawer({
            idPrefix: `08-Z${zIdx}-D${di + 1}-`,
            labelPrefix: `分區${zIdx}第${di + 1}`,
            frontCenterY,
            frontH: eachFrontH,
            frontW,
            frontZ,
            doorT,
          });
        }
      } else {
        const singleBay0 = resolveZoneBay(z, 0);
        const singleDoorCount = singleBay0.doorCount ?? z.doorCount;
        const singleDoorStyle = singleBay0.doorStyle ?? z.doorStyle;
        const doorH = isInset ? Math.max(100, rz.height - 4) : rz.height + t - 3;
        const doorCenterY = rz.bottomY + rz.height / 2;
        const styleLabel = singleDoorStyle === 'alu_glass' ? '鋁框玻璃門' : '門板';

        if (singleDoorCount === 1) {
          const doorW = Math.max(80, W - outerInset * 2);
          const singleHingeEdge = singleBay0.doorHingeSide === 'right' ? 'right' : 'left';
          const d1: PanelRecipe = {
            part_id: `06-Z${zIdx}-D1`,
            part_name: `${singleHingeEdge === 'right' ? 'DL' : 'DR'}${styleLabel}`,
            part_role: 'door',
            door_style: singleDoorStyle,
            material_code: cfg.doorMaterialCode,
            base_shape: 'rectangle',
            dimensions: { length: doorH, width: doorW, thickness: doorT },
            grain: 'vertical',
            has_drilling: false,
            edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
            features: [],
            hardware_groups: buildDoorHingeGroups(
              doorH,
              doorT,
              singleHingeEdge,
              cfg.doorDrillPreset,
              cfg.hingeBrand,
              cfg.hingeDowel,
              { doorWidthMm: doorW, handleType: cfg.doorHandleType, doubleTopHinge: cfg.heavyDoorDoubleTopHinge },
            ),
          };
          d1.remarks = { auto_remark: `${overlayLabel}；${formatDoorHingeRemark(d1)}` };
          nodes.push({
            label: `分區${zIdx} ${styleLabel}`,
            positionMm: [0, doorCenterY, frontZ],
            rotationRad: [0, 0, 0],
            recipe: mergeExistingFeatures(d1, existingOverrides),
          });
        } else {
          const doorW = Math.max(80, (W - outerInset * 2 - gap) / 2);
          const leftX = -W / 2 + outerInset + doorW / 2;
          const rightX = W / 2 - outerInset - doorW / 2;

          const dl: PanelRecipe = {
            part_id: `06-Z${zIdx}-DL`,
            part_name: `DL${styleLabel}`,
            part_role: 'door',
            door_style: z.doorStyle,
            material_code: cfg.doorMaterialCode,
            base_shape: 'rectangle',
            dimensions: { length: doorH, width: doorW, thickness: doorT },
            grain: 'vertical',
            has_drilling: false,
            edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
            features: [],
            hardware_groups: buildDoorHingeGroups(
              doorH,
              doorT,
              'left',
              cfg.doorDrillPreset,
              cfg.hingeBrand,
              cfg.hingeDowel,
              { doorWidthMm: doorW, handleType: cfg.doorHandleType, doubleTopHinge: cfg.heavyDoorDoubleTopHinge },
            ),
          };
          dl.remarks = { auto_remark: `${overlayLabel}；${formatDoorHingeRemark(dl)}` };
          nodes.push({
            label: `分區${zIdx} 左${styleLabel}`,
            positionMm: [leftX, doorCenterY, frontZ],
            rotationRad: [0, 0, 0],
            recipe: mergeExistingFeatures(dl, existingOverrides),
          });

          const dr: PanelRecipe = {
            part_id: `06-Z${zIdx}-DR`,
            part_name: `DR${styleLabel}`,
            part_role: 'door',
            door_style: z.doorStyle,
            material_code: cfg.doorMaterialCode,
            base_shape: 'rectangle',
            dimensions: { length: doorH, width: doorW, thickness: doorT },
            grain: 'vertical',
            has_drilling: false,
            edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
            features: [],
            hardware_groups: buildDoorHingeGroups(
              doorH,
              doorT,
              'right',
              cfg.doorDrillPreset,
              cfg.hingeBrand,
              cfg.hingeDowel,
              { doorWidthMm: doorW, handleType: cfg.doorHandleType, doubleTopHinge: cfg.heavyDoorDoubleTopHinge },
            ),
          };
          dr.remarks = { auto_remark: `${overlayLabel}；${formatDoorHingeRemark(dr)}` };
          nodes.push({
            label: `分區${zIdx} 右${styleLabel}`,
            positionMm: [rightX, doorCenterY, frontZ],
            rotationRad: [0, 0, 0],
            recipe: mergeExistingFeatures(dr, existingOverrides),
          });
        }
      }
    });
  } else {
    // 單區五件式木抽組
    const drawerCount = Math.max(0, Math.min(3, cfg.drawerCount || 0));
    let drawerZoneH = 0;
    if (drawerCount > 0 && !isCorner) {
      drawerZoneH =
        cfg.doorCount > 0 ? Math.min(bodyH * 0.55, drawerCount * 170) : bodyH;
      const drawerGap = 3;
      const eachFrontH = Math.max(
        90,
        (drawerZoneH - drawerGap * (drawerCount + 1)) / drawerCount,
      );
      const doorT = cfg.doorThicknessMm;
      const overlay = cfg.doorOverlay ?? 'full_overlay_6fen';
      const isInset = overlay === 'inset';
      const outerInset =
        overlay === 'full_overlay_6fen'
          ? 1.5
          : overlay === 'half_overlay_3fen'
            ? t / 2 + 1.5
            : t + 2;
      const frontW = Math.max(80, W - outerInset * 2);
      const frontZ = isInset ? D / 2 - doorT / 2 - 2 : D / 2 + doorT / 2 + 2;

      for (let i = 0; i < drawerCount; i++) {
        const frontCenterY =
          bodyBottomY + bodyH - drawerGap - eachFrontH / 2 - i * (eachFrontH + drawerGap);
        pushFivePieceDrawer({
          idPrefix: `08-D${i + 1}-`,
          labelPrefix: `#${i + 1} `,
          frontCenterY,
          frontH: eachFrontH,
          frontW,
          frontZ,
          doorT,
        });
      }
    }

    // 單區門板
    if (cfg.doorCount > 0) {
      const gap = 3;
      const doorT = cfg.doorThicknessMm;
      const doorStyle = cfg.doorStyle ?? 'solid';
      const overlay = cfg.doorOverlay ?? 'full_overlay_6fen';
      const isInset = overlay === 'inset';
      const outerInset =
        overlay === 'full_overlay_6fen'
          ? 1.5
          : overlay === 'half_overlay_3fen'
            ? t / 2 + 1.5
            : t + 2;

      const bottomExt = ext.doorBottomExtend ?? 0;
      const availableDoorZoneH = Math.max(120, bodyH - drawerZoneH);
      const doorH =
        (isInset ? Math.max(100, availableDoorZoneH - 2 * t - 4) : availableDoorZoneH - 4) +
        bottomExt;
      const doorCenterY = bodyBottomY + availableDoorZoneH / 2 - bottomExt / 2;
      const doorZ = isInset ? D / 2 - doorT / 2 - 2 : D / 2 + doorT / 2 + 2;
      const styleLabel = doorStyle === 'alu_glass' ? '鋁框玻璃門' : '門板';

      if (shape === 'diagonal_corner') {
        const diagLen = Math.max(120, Math.round(Math.hypot(cornerCutW, cornerCutD)) - 4);
        const diagAngle = -Math.atan2(cornerCutD, cornerCutW);
        const midX = W / 2 - t - cornerCutW / 2;
        const midZ = D / 2 - cornerCutD / 2;
        const offsetNormalZ = (doorT / 2 + 2) * Math.cos(diagAngle);
        const offsetNormalX = -(doorT / 2 + 2) * Math.sin(diagAngle);

        const diagDoor: PanelRecipe = {
          part_id: '06-DIAG',
          part_name: `斜角${styleLabel}`,
          part_role: 'door',
          door_style: doorStyle,
          material_code: cfg.doorMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: doorH, width: diagLen, thickness: doorT },
          grain: 'vertical',
          has_drilling: false,
          edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
          features: [],
          hardware_groups: buildDoorHingeGroups(
            doorH,
            doorT,
            'left',
            cfg.doorDrillPreset,
            cfg.hingeBrand,
            cfg.hingeDowel,
          ),
        };
        diagDoor.remarks = { auto_remark: formatDoorHingeRemark(diagDoor) };

        nodes.push({
          label: `斜角${styleLabel}`,
          positionMm: [midX + offsetNormalX, doorCenterY, midZ + offsetNormalZ],
          rotationRad: [0, diagAngle, 0],
          recipe: mergeExistingFeatures(diagDoor, existingOverrides),
        });
      } else if (shape === 'l_corner') {
        const frontDoorW = Math.max(80, W - cornerCutW - outerInset - 2);
        const sideDoorW = Math.max(80, D - armD - outerInset - 2);

        const frontDoor: PanelRecipe = {
          part_id: '06-DL',
          part_name: `L型前${styleLabel}`,
          part_role: 'door',
          door_style: doorStyle,
          material_code: cfg.doorMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: doorH, width: frontDoorW, thickness: doorT },
          grain: 'vertical',
          has_drilling: false,
          edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
          features: [],
          hardware_groups: buildDoorHingeGroups(
            doorH,
            doorT,
            'left',
            cfg.doorDrillPreset,
            cfg.hingeBrand,
            cfg.hingeDowel,
          ),
        };
        frontDoor.remarks = { auto_remark: formatDoorHingeRemark(frontDoor) };

        nodes.push({
          label: `L型前${styleLabel}`,
          positionMm: [-W / 2 + outerInset + frontDoorW / 2, doorCenterY, doorZ],
          rotationRad: [0, 0, 0],
          recipe: mergeExistingFeatures(frontDoor, existingOverrides),
        });

        const rightWingDoor: PanelRecipe = {
          part_id: '06-DR',
          part_name: `L型側${styleLabel}`,
          part_role: 'door',
          door_style: doorStyle,
          material_code: cfg.doorMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: doorH, width: sideDoorW, thickness: doorT },
          grain: 'vertical',
          has_drilling: false,
          edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
          features: [],
          hardware_groups: [],
          remarks: { auto_remark: 'L型轉角連動副門' },
        };

        nodes.push({
          label: `L型側${styleLabel}`,
          positionMm: [W / 2 - t - cornerCutW - doorT / 2 - 2, doorCenterY, D / 2 - sideDoorW / 2 - 2],
          rotationRad: [0, Math.PI / 2, 0],
          recipe: mergeExistingFeatures(rightWingDoor, existingOverrides),
        });
      } else if (cfg.doorCount === 1) {
        const doorW = Math.max(80, W - outerInset * 2);
        const deco = buildDoorHandleDecorations(cfg.doorHandleType, doorW, doorH);
        const singleDoor: PanelRecipe = {
          part_id: '06-D1',
          part_name: `DL${styleLabel}`,
          part_role: 'door',
          door_style: doorStyle,
          material_code: cfg.doorMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: doorH, width: doorW, thickness: doorT },
          grain: 'vertical',
          is_bevel_handle: deco.isBevel,
          has_shaping: deco.hasShaping,
          has_drilling: false,
          edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
          features: deco.features,
          hardware_groups: buildDoorHingeGroups(
            doorH,
            doorT,
            'left',
            cfg.doorDrillPreset,
            cfg.hingeBrand,
            cfg.hingeDowel,
            {
              doorWidthMm: doorW,
              handleType: cfg.doorHandleType,
              bottomExtendMm: bottomExt,
              doubleTopHinge: cfg.heavyDoorDoubleTopHinge,
            },
          ),
        };
        singleDoor.remarks = {
          auto_remark: [formatDoorHingeRemark(singleDoor), deco.remarkSuffix]
            .filter(Boolean)
            .join(' '),
        };

        nodes.push({
          label: `單開${styleLabel}`,
          positionMm: [0, doorCenterY, doorZ],
          rotationRad: [0, 0, 0],
          recipe: mergeExistingFeatures(singleDoor, existingOverrides),
        });
      } else {
        const doorW = Math.max(80, (W - outerInset * 2 - gap) / 2);
        const leftX = -W / 2 + outerInset + doorW / 2;
        const rightX = W / 2 - outerInset - doorW / 2;
        const deco = buildDoorHandleDecorations(cfg.doorHandleType, doorW, doorH);

        const leftDoor: PanelRecipe = {
          part_id: '06-DL',
          part_name: `DL${styleLabel}`,
          part_role: 'door',
          door_style: doorStyle,
          material_code: cfg.doorMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: doorH, width: doorW, thickness: doorT },
          grain: 'vertical',
          is_bevel_handle: deco.isBevel,
          has_shaping: deco.hasShaping,
          has_drilling: false,
          pattern_match: cfg.patternMatchDoors
            ? { enabled: true, group_id: 'PM-DOOR-01', sequence: 1 }
            : { enabled: false },
          edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
          features: deco.features,
          hardware_groups: buildDoorHingeGroups(
            doorH,
            doorT,
            'left',
            cfg.doorDrillPreset,
            cfg.hingeBrand,
            cfg.hingeDowel,
            {
              doorWidthMm: doorW,
              handleType: cfg.doorHandleType,
              bottomExtendMm: bottomExt,
              doubleTopHinge: cfg.heavyDoorDoubleTopHinge,
            },
          ),
        };
        leftDoor.remarks = {
          auto_remark: [
            formatDoorHingeRemark(leftDoor),
            deco.remarkSuffix,
            cfg.patternMatchDoors ? '對花群組 PM-DOOR-01 #1' : '',
          ]
            .filter(Boolean)
            .join(' '),
        };

        nodes.push({
          label: `左${styleLabel}`,
          positionMm: [leftX, doorCenterY, doorZ],
          rotationRad: [0, 0, 0],
          recipe: mergeExistingFeatures(leftDoor, existingOverrides),
        });

        const rightDoor: PanelRecipe = {
          part_id: '06-DR',
          part_name: `DR${styleLabel}`,
          part_role: 'door',
          door_style: doorStyle,
          material_code: cfg.doorMaterialCode,
          base_shape: 'rectangle',
          dimensions: { length: doorH, width: doorW, thickness: doorT },
          grain: 'vertical',
          is_bevel_handle: deco.isBevel,
          has_shaping: deco.hasShaping,
          has_drilling: false,
          pattern_match: cfg.patternMatchDoors
            ? { enabled: true, group_id: 'PM-DOOR-01', sequence: 2 }
            : { enabled: false },
          edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
          features: deco.features.map((f) => ({ ...f, id: `${f.id}-r` })),
          hardware_groups: buildDoorHingeGroups(
            doorH,
            doorT,
            'right',
            cfg.doorDrillPreset,
            cfg.hingeBrand,
            cfg.hingeDowel,
            {
              doorWidthMm: doorW,
              handleType: cfg.doorHandleType,
              bottomExtendMm: bottomExt,
              doubleTopHinge: cfg.heavyDoorDoubleTopHinge,
            },
          ),
        };
        rightDoor.remarks = {
          auto_remark: [
            formatDoorHingeRemark(rightDoor),
            deco.remarkSuffix,
            cfg.patternMatchDoors ? '對花群組 PM-DOOR-01 #2' : '',
          ]
            .filter(Boolean)
            .join(' '),
        };

        nodes.push({
          label: `右${styleLabel}`,
          positionMm: [rightX, doorCenterY, doorZ],
          rotationRad: [0, 0, 0],
          recipe: mergeExistingFeatures(rightDoor, existingOverrides),
        });
      }
    }
  }

  // 10. 檯面（part_role 恆為 'countertop' 確保進入《檯面單》，板厚 >= 25mm 同步標記 lamination 進入《貼合單》）
  if (cfg.hasCountertop) {
    const over = cfg.countertopOverhangMm;
    const ctW = W + over * 2;
    const ctD = D + over + (cfg.doorCount > 0 ? cfg.doorThicknessMm : 0);
    const isLaminated = cfg.countertopThicknessMm >= 25;
    nodes.push({
      label: isLaminated ? `${cfg.countertopThicknessMm}mm 貼合檯面` : '檯面',
      positionMm: [0, bodyBottomY + bodyH + ctT / 2, over / 2],
      rotationRad: [-Math.PI / 2, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: '07-CT',
          part_name: `${cfg.countertopThicknessMm}MM檯面`,
          part_role: 'countertop',
          material_code: cfg.doorMaterialCode,
          base_shape: 'rectangle',
          dimensions: {
            length: ctD,
            width: ctW,
            thickness: cfg.countertopThicknessMm,
          },
          grain: 'horizontal',
          has_drilling: false,
          edge_banding: { top: 2, bottom: 2, left: 2, right: 2, codes: { top: 'A', bottom: 'A', left: 'A', right: 'A' } },
          lamination: isLaminated
            ? {
                is_laminated: true,
                face_thickness: 8,
                face_deduction: 1,
                cut_allowance: 20,
                core_source: 'offcut_fill',
              }
            : {
                is_laminated: false,
                face_thickness: 8,
                face_deduction: 1,
                cut_allowance: 20,
                core_source: 'offcut_fill',
              },
          features: cornerFeatureForHoriz(),
          hardware_groups: [],
        },
        existingOverrides,
      ),
    });
  }

  // 11. 外購附掛件：圓弧收邊壁板
  if (cfg.hasCurvedWallPanel) {
    const cwH = bodyH;
    nodes.push({
      label: '圓弧壁板 (外購)',
      positionMm: [-W / 2 - 75, bodyBottomY + cwH / 2, D / 2 - 150],
      rotationRad: [0, 0, 0],
      recipe: mergeExistingFeatures(
        {
          part_id: '09-CW1',
          part_name: '圓弧壁板',
          part_role: 'outsourced',
          material_code: cfg.doorMaterialCode,
          base_shape: 'curved_wall',
          dimensions: { length: cwH, width: 150, thickness: 18 },
          grain: 'vertical',
          edge_banding: { top: 1, bottom: 1, left: 1, right: 1 },
          curved_wall_spec: {
            wing_a: 150,
            wing_b: 306,
            outer_radius: 100,
          },
          features: [],
          hardware_groups: [],
          remarks: {
            auto_remark: '外購訂製品(新弘)：外弧R100/內弧R82',
          },
        },
        existingOverrides,
      ),
    });
  }

  // 12. 使用者新增之參數化附加板件
  for (const aux of builtAuxEntries) {
    nodes.push(aux.node);
  }

  const finalNodes =
    excludedSet.size > 0
      ? nodes.filter((n) => !excludedSet.has(n.recipe.part_id))
      : nodes;

  const scopedNodes = finalNodes.map((node) => {
    const scope = cfg.produceScope ?? 'all';
    const off = node.recipe.position_offset_mm;
    const positionMm: [number, number, number] = off
      ? [
          node.positionMm[0] + off[0],
          node.positionMm[1] + off[1],
          node.positionMm[2] + off[2],
        ]
      : node.positionMm;
    if (scope === 'all' || scope === 'custom') {
      return {
        ...node,
        positionMm,
        recipe: { ...node.recipe, is_produce: node.recipe.is_produce ?? true },
      };
    }
    const isDoorOrFront =
      node.recipe.part_role === 'door' || node.recipe.part_role === 'outsourced';
    const shouldProduce = scope === 'doors_drawers_only' ? isDoorOrFront : !isDoorOrFront;
    return {
      ...node,
      positionMm,
      recipe: { ...node.recipe, is_produce: shouldProduce },
    };
  });

  return scopedNodes;
}

const HORIZ_JOINT_KINDS = new Set([
  'joint_k1_horiz',
  'joint_k2_horiz',
  'joint_k3_horiz',
  'joint_k4_horiz',
]);

const SIDE_JOINT_KINDS = new Set([
  'joint_k1_side',
  'joint_k2_side',
  'joint_k3_side',
  'joint_k4_side',
]);

const SIDE_TO_HORIZ_KIND: Record<string, HardwarePlacementGroup['kind']> = {
  joint_k1_side: 'joint_k1_horiz',
  joint_k2_side: 'joint_k2_horiz',
  joint_k3_side: 'joint_k3_horiz',
  joint_k4_side: 'joint_k4_horiz',
};

const EDGE_LOCAL_NORMALS: Record<'left' | 'right' | 'top' | 'bottom', [number, number, number]> = {
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
};

/**
 * 雙向 3D 幾何關聯五金同步：
 * 1. 當編輯端面結合孔 (`joint_k*_horiz`) 時，依 3D 世界座標自動同步或清除相接觸板面的對位孔（含孔距、孔徑、孔深與 K1~K4 切換）。
 * 2. 當編輯側面結合排 (`joint_k*_side`) 時，自動反向同步相接板件對應邊緣的 `joint_k*_horiz` 參數（前/後緣距、間距、木榫孔徑等）。
 */
export function syncMatingHardwareForCabinet(
  editedPartId: string,
  allNodes: CabinetPanelNode[],
  prevEditedGroups?: HardwarePlacementGroup[],
): Record<string, HardwarePlacementGroup[]> {
  const editedNode = allNodes.find((n) => n.recipe.part_id === editedPartId);
  if (!editedNode) return {};

  const updates: Record<string, HardwarePlacementGroup[]> = {};
  const edW = editedNode.recipe.dimensions.width;
  const edL = editedNode.recipe.dimensions.length;
  const edT = editedNode.recipe.dimensions.thickness;
  const edEuler = new THREE.Euler(...editedNode.rotationRad);
  const edPos = new THREE.Vector3(...editedNode.positionMm);
  const edFrontNormal = new THREE.Vector3(0, 0, 1).applyEuler(edEuler).normalize();

  // --------------------------------------------------------------------------
  // Direction 3: editedNode 的對位單孔 (mate-*) 被直接修改或刪除 -> 反向同步來源板件並刷新
  // --------------------------------------------------------------------------
  if (prevEditedGroups) {
    const curGroups = editedNode.recipe.hardware_groups ?? [];
    const curById = new Map(curGroups.map((g) => [g.id, g]));
    const changedMate =
      curGroups.find((g) => {
        if (!g.id.startsWith('mate-')) return false;
        const prev = prevEditedGroups.find((p) => p.id === g.id);
        return prev && JSON.stringify(prev) !== JSON.stringify(g);
      }) ?? null;
    const removedMate = !changedMate
      ? prevEditedGroups.find((p) => p.id.startsWith('mate-') && !curById.has(p.id)) ?? null
      : null;
    const targetMate = changedMate ?? removedMate;

    if (targetMate) {
      const sourceNode = allNodes.find(
        (n) =>
          n.recipe.part_id !== editedPartId &&
          targetMate.id.startsWith(`mate-${n.recipe.part_id}-`),
      );
      if (sourceNode) {
        const restAfterPart = targetMate.id.slice(`mate-${sourceNode.recipe.part_id}-`.length);
        const sourceEdge = (['left', 'right', 'top', 'bottom'] as const).find((e) =>
          restAfterPart.startsWith(`${e}-`),
        );
        const srcGroups = sourceNode.recipe.hardware_groups ?? [];
        const restAfterEdge = sourceEdge ? restAfterPart.slice(sourceEdge.length + 1) : '';
        const sourceGrp = srcGroups.find((sg) => restAfterEdge.startsWith(`${sg.id}-`));

        if (sourceEdge && sourceGrp) {
          const isDowel = targetMate.label.includes('木榫');
          let nextSrcGroups: HardwarePlacementGroup[];

          if (removedMate) {
            const nextParams: Record<string, number> = {
              ...sourceGrp.params,
              ...(isDowel ? { enable_dowel: 0 } : { enable_main: 0 }),
            };
            const bothOff =
              (nextParams.enable_main ?? 1) === 0 && (nextParams.enable_dowel ?? 1) === 0;
            nextSrcGroups = bothOff
              ? srcGroups.filter((sg) => sg.id !== sourceGrp.id)
              : srcGroups.map((sg) =>
                  sg.id === sourceGrp.id ? { ...sg, params: nextParams } : sg,
                );
          } else {
            const srcW = sourceNode.recipe.dimensions.width;
            const srcL = sourceNode.recipe.dimensions.length;
            const srcT = sourceNode.recipe.dimensions.thickness;
            const srcPos = new THREE.Vector3(...sourceNode.positionMm);
            const srcEuler = new THREE.Euler(...sourceNode.rotationRad);
            const invSrcQuat = new THREE.Quaternion().setFromEuler(srcEuler).invert();

            const worldPt = new THREE.Vector3(
              (targetMate.params.x ?? 0) - edW / 2,
              (targetMate.params.y ?? 0) - edL / 2,
              0,
            )
              .applyEuler(edEuler)
              .add(edPos);
            const lp = worldPt.sub(srcPos).applyQuaternion(invSrcQuat);

            const isSrcLeftOrRight = sourceEdge === 'left' || sourceEdge === 'right';
            const srcSpan = isSrcLeftOrRight ? srcL : srcW;
            const coordAlongEdge = isSrcLeftOrRight ? lp.y + srcL / 2 : lp.x + srcW / 2;
            const zFromFace =
              Math.round(
                ((sourceGrp.face === 'back' ? srcT / 2 + lp.z : srcT / 2 - lp.z) * 10),
              ) / 10;

            const curFront = sourceGrp.params.front_offset ?? 37;
            const curRear = sourceGrp.params.rear_offset ?? 37;
            const nextParams: Record<string, number> = {
              ...sourceGrp.params,
              z_from_face: Math.max(2, Math.min(srcT - 2, zFromFace)),
            };

            if (isDowel) {
              if (targetMate.params.diameter !== undefined) {
                nextParams.dowel_dia = targetMate.params.diameter;
              }
              if (targetMate.params.depth !== undefined) {
                nextParams.dowel_face_depth = targetMate.params.depth;
              }
              const rearMain = srcSpan - curRear;
              const nearestMain =
                Math.abs(coordAlongEdge - curFront) <= Math.abs(coordAlongEdge - rearMain)
                  ? curFront
                  : rearMain;
              nextParams.dowel_spacing = Math.max(
                20,
                Math.round(Math.abs(coordAlongEdge - nearestMain) * 10) / 10,
              );
            } else {
              if (targetMate.params.diameter !== undefined) {
                nextParams.side_main_dia = targetMate.params.diameter;
              }
              if (targetMate.params.depth !== undefined) {
                nextParams.side_main_depth = targetMate.params.depth;
              }
              if (coordAlongEdge < srcSpan / 2) {
                nextParams.front_offset = Math.max(15, Math.round(coordAlongEdge * 10) / 10);
              } else {
                nextParams.rear_offset = Math.max(
                  15,
                  Math.round((srcSpan - coordAlongEdge) * 10) / 10,
                );
              }
            }

            nextSrcGroups = srcGroups.map((sg) =>
              sg.id === sourceGrp.id ? { ...sg, params: nextParams } : sg,
            );
          }

          const updatedNodes = allNodes.map((n) =>
            n.recipe.part_id === sourceNode.recipe.part_id
              ? { ...n, recipe: { ...n.recipe, hardware_groups: nextSrcGroups } }
              : n,
          );
          const forwardUpdates = syncMatingHardwareForCabinet(
            sourceNode.recipe.part_id,
            updatedNodes,
          );
          return {
            ...forwardUpdates,
            [sourceNode.recipe.part_id]: nextSrcGroups,
          };
        }
      }
    }
  }

  const workingGroups = new Map<string, HardwarePlacementGroup[]>();
  const getGroups = (pid: string): HardwarePlacementGroup[] => {
    const existing = workingGroups.get(pid);
    if (existing) return existing;
    const node = allNodes.find((n) => n.recipe.part_id === pid);
    const copy = [...(node?.recipe.hardware_groups ?? [])];
    workingGroups.set(pid, copy);
    return copy;
  };
  const setGroups = (pid: string, next: HardwarePlacementGroup[]) => {
    workingGroups.set(pid, next);
    updates[pid] = next;
  };

  // --------------------------------------------------------------------------
  // Direction 1: editedNode 的端面結合孔 (joint_k*_horiz) -> 相接板面 (front/back)
  // --------------------------------------------------------------------------
  const editedHorizGroups = (editedNode.recipe.hardware_groups ?? []).filter((g) =>
    HORIZ_JOINT_KINDS.has(g.kind),
  );
  const hasAnyHorizInEdited = editedHorizGroups.length > 0;

  // 先清除其他板件上原本由 editedPartId 產生的舊對位群組
  const divMatch = editedPartId.match(/^02-Z\d+-V(\d+)$/);
  const divTagPrefix = divMatch ? `builtin-side-div-${divMatch[1]}-` : null;

  for (const other of allNodes) {
    const otherId = other.recipe.part_id;
    if (otherId === editedPartId) continue;

    const prevOther = getGroups(otherId);
    const cleaned = prevOther.filter(
      (g) =>
        !g.id.startsWith(`builtin-side-${editedPartId}-`) &&
        !g.id.startsWith(`mate-${editedPartId}-`) &&
        !(divTagPrefix && g.id.startsWith(divTagPrefix)),
    );
    if (cleaned.length !== prevOther.length) {
      setGroups(otherId, cleaned);
    }
  }

  if (hasAnyHorizInEdited) {
    for (const grp of editedHorizGroups) {
      const edge = grp.edge;
      const outNormalWorld = new THREE.Vector3(...EDGE_LOCAL_NORMALS[edge])
        .applyEuler(edEuler)
        .normalize();

      const expanded = expandHardwareHoles({
        ...editedNode.recipe,
        hardware_groups: [grp],
      }).filter((h) => h.surface === edge);

      for (const other of allNodes) {
        const otherId = other.recipe.part_id;
        if (otherId === editedPartId) continue;

        const otherEuler = new THREE.Euler(...other.rotationRad);
        const otherFrontNormal = new THREE.Vector3(0, 0, 1).applyEuler(otherEuler).normalize();
        const normalDot = otherFrontNormal.dot(outNormalWorld);
        if (Math.abs(normalDot) < 0.9) continue;

        const targetFace: 'front' | 'back' = normalDot < 0 ? 'front' : 'back';
        const otherW = other.recipe.dimensions.width;
        const otherL = other.recipe.dimensions.length;
        const otherT = other.recipe.dimensions.thickness;
        const otherPos = new THREE.Vector3(...other.positionMm);
        const invOtherQuat = new THREE.Quaternion().setFromEuler(otherEuler).invert();

        const added: HardwarePlacementGroup[] = [];
        expanded.forEach((h, idx) => {
          const worldPt = new THREE.Vector3(h.x - edW / 2, h.y - edL / 2, h.zOffset)
            .applyEuler(edEuler)
            .add(edPos);
          const localOnOther = worldPt.sub(otherPos).applyQuaternion(invOtherQuat);

          if (Math.abs(localOnOther.z) > otherT / 2 + 2.5) return;
          const mateDx = grp.params.mate_offset_x ?? 0;
          const mateDy = grp.params.mate_offset_y ?? 0;
          const xOnOther = Math.round((localOnOther.x + otherW / 2 + mateDx) * 100) / 100;
          const yOnOther = Math.round((localOnOther.y + otherL / 2 + mateDy) * 100) / 100;
          if (
            xOnOther < 3 ||
            xOnOther > otherW - 3 ||
            yOnOther < 3 ||
            yOnOther > otherL - 3
          ) {
            return;
          }

          const isDowel = h.roleLabel.includes('木榫');
          const isK1 = grp.kind === 'joint_k1_horiz';
          const isK2 = grp.kind === 'joint_k2_horiz';

          const dia = isDowel
            ? (grp.params.dowel_dia ?? h.diameter ?? 8)
            : (grp.params.side_main_dia ?? (isK1 ? 5 : isK2 ? 3 : 8));
          const isThrough = !isDowel && isK2;
          const depth = isDowel
            ? (grp.params.dowel_face_depth ?? 14)
            : isThrough
              ? otherT
              : (grp.params.side_main_depth ?? 14);
          const roleShort = isDowel
            ? '木榫孔'
            : isK1
              ? 'K1連桿孔'
              : isK2
                ? 'K2穿透孔'
                : 'K3快結孔';

          added.push({
            id: `mate-${editedPartId}-${edge}-${grp.id}-${idx}`,
            kind: 'custom_hole',
            label: `${editedNode.recipe.part_name} ${roleShort}`,
            edge: 'bottom',
            face: targetFace,
            params: {
              x: xOnOther,
              y: yOnOther,
              diameter: dia,
              depth,
              is_through: isThrough ? 1 : 0,
            },
          });
        });

        if (added.length > 0) {
          // 若目標板件尚有同位置的舊 joint_*_side 群組，先清除以免孔位重複疊加
          const curOther = getGroups(otherId).filter((og) => {
            if (!SIDE_JOINT_KINDS.has(og.kind)) return true;
            const ogHoles = expandHardwareHoles({
              ...other.recipe,
              hardware_groups: [og],
            });
            const overlapsAdded = ogHoles.some((oh) =>
              added.some(
                (ag) =>
                  Math.hypot(
                    oh.x - (ag.params.x ?? -999),
                    oh.y - (ag.params.y ?? -999),
                  ) < 2.5,
              ),
            );
            return !overlapsAdded;
          });
          setGroups(otherId, [...curOther, ...added]);
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // Direction 2: editedNode 的側面結合排 (joint_k*_side) -> 反向同步相接板件端面
  // --------------------------------------------------------------------------
  const editedSideGroups = (editedNode.recipe.hardware_groups ?? []).filter((g) =>
    SIDE_JOINT_KINDS.has(g.kind),
  );
  if (editedSideGroups.length > 0) {
    for (const sg of editedSideGroups) {
      const sgHoles = expandHardwareHoles({
        ...editedNode.recipe,
        hardware_groups: [sg],
      });
      if (sgHoles.length === 0) continue;

      const sgWorldPts = sgHoles.map((h) =>
        new THREE.Vector3(h.x - edW / 2, h.y - edL / 2, 0)
          .applyEuler(edEuler)
          .add(edPos),
      );
      const avgWorldPt = sgWorldPts
        .reduce((acc, p) => acc.add(p), new THREE.Vector3())
        .divideScalar(sgWorldPts.length);

      for (const other of allNodes) {
        const otherId = other.recipe.part_id;
        if (otherId === editedPartId) continue;

        const otherEuler = new THREE.Euler(...other.rotationRad);
        const otherFrontNormal = new THREE.Vector3(0, 0, 1).applyEuler(otherEuler).normalize();
        // 相垂直之兩板件
        if (Math.abs(otherFrontNormal.dot(edFrontNormal)) > 0.15) continue;

        const otherW = other.recipe.dimensions.width;
        const otherL = other.recipe.dimensions.length;
        const otherT = other.recipe.dimensions.thickness;
        const otherPos = new THREE.Vector3(...other.positionMm);
        const invOtherQuat = new THREE.Quaternion().setFromEuler(otherEuler).invert();

        const avgLocalOnOther = avgWorldPt.clone().sub(otherPos).applyQuaternion(invOtherQuat);
        if (Math.abs(avgLocalOnOther.z) > otherT / 2 + edT / 2 + 2.5) continue;

        const xOnOther = avgLocalOnOther.x + otherW / 2;
        const yOnOther = avgLocalOnOther.y + otherL / 2;

        let matchedEdge: 'left' | 'right' | 'top' | 'bottom' | null = null;
        if (Math.abs(xOnOther) <= edT / 2 + 3 && yOnOther >= 0 && yOnOther <= otherL) {
          matchedEdge = 'left';
        } else if (
          Math.abs(xOnOther - otherW) <= edT / 2 + 3 &&
          yOnOther >= 0 &&
          yOnOther <= otherL
        ) {
          matchedEdge = 'right';
        } else if (Math.abs(yOnOther) <= edT / 2 + 3 && xOnOther >= 0 && xOnOther <= otherW) {
          matchedEdge = 'bottom';
        } else if (
          Math.abs(yOnOther - otherL) <= edT / 2 + 3 &&
          xOnOther >= 0 &&
          xOnOther <= otherW
        ) {
          matchedEdge = 'top';
        }
        if (!matchedEdge) continue;

        const isLeftOrRight = matchedEdge === 'left' || matchedEdge === 'right';
        const span = isLeftOrRight ? otherL : otherW;
        const localCoords = sgWorldPts.map((wp) => {
          const lp = wp.clone().sub(otherPos).applyQuaternion(invOtherQuat);
          return isLeftOrRight ? lp.y + otherL / 2 : lp.x + otherW / 2;
        });

        const minCoord = Math.min(...localCoords);
        const maxCoord = Math.max(...localCoords);
        const nextHorizKind = SIDE_TO_HORIZ_KIND[sg.kind] ?? 'joint_k1_horiz';

        const sgMainPts = sgHoles
          .filter((h) => !h.roleLabel.includes('木榫'))
          .map((h) => {
            const wp = new THREE.Vector3(h.x - edW / 2, h.y - edL / 2, 0)
              .applyEuler(edEuler)
              .add(edPos);
            const lp = wp.sub(otherPos).applyQuaternion(invOtherQuat);
            return isLeftOrRight ? lp.y + otherL / 2 : lp.x + otherW / 2;
          });

        const nextFrontOff =
          sgMainPts.length > 0
            ? Math.round(Math.min(...sgMainPts) * 10) / 10
            : Math.round(minCoord * 10) / 10;
        const nextRearOff =
          sgMainPts.length > 1
            ? Math.round((span - Math.max(...sgMainPts)) * 10) / 10
            : sg.kind === 'joint_k4_side'
              ? Math.round((span - maxCoord) * 10) / 10
              : (sg.params.rear_offset ?? 37);

        const curOther = getGroups(otherId);
        const existingIdx = curOther.findIndex(
          (g) => HORIZ_JOINT_KINDS.has(g.kind) && g.edge === matchedEdge,
        );
        const baseHoriz =
          existingIdx >= 0
            ? curOther[existingIdx]
            : createDefaultHardwareGroup(nextHorizKind, other.recipe, matchedEdge);
        const syncedZFromFace =
          Math.abs(avgLocalOnOther.z) <= otherT / 2 - 2
            ? Math.round(
                ((baseHoriz.face === 'back'
                  ? otherT / 2 + avgLocalOnOther.z
                  : otherT / 2 - avgLocalOnOther.z) * 10),
              ) / 10
            : baseHoriz.params.z_from_face;
        const syncedFrontOff =
          sgMainPts.length > 0 || sg.kind === 'joint_k4_side'
            ? Math.max(15, nextFrontOff)
            : (sg.params.front_offset ?? baseHoriz.params.front_offset ?? 37);
        const syncedRearOff =
          sgMainPts.length > 1 || sg.kind === 'joint_k4_side'
            ? Math.max(15, nextRearOff)
            : (sg.params.rear_offset ?? baseHoriz.params.rear_offset ?? 37);
        const syncedHoriz: HardwarePlacementGroup = {
          ...baseHoriz,
          kind: nextHorizKind,
          params: {
            ...baseHoriz.params,
            front_offset: syncedFrontOff,
            rear_offset: syncedRearOff,
            dowel_spacing: sg.params.dowel_spacing ?? baseHoriz.params.dowel_spacing ?? 32,
            eq_count: sg.params.eq_count ?? baseHoriz.params.eq_count ?? 3,
            dowel_dia: sg.params.dowel_dia ?? baseHoriz.params.dowel_dia ?? 8,
            side_main_dia: sg.params.side_main_dia ?? baseHoriz.params.side_main_dia,
            side_main_depth: sg.params.side_main_depth ?? baseHoriz.params.side_main_depth,
            dowel_face_depth: sg.params.dowel_face_depth ?? baseHoriz.params.dowel_face_depth,
            ...(syncedZFromFace !== undefined ? { z_from_face: syncedZFromFace } : {}),
            enable_main: sg.params.enable_main ?? baseHoriz.params.enable_main ?? 1,
            enable_dowel: sg.params.enable_dowel ?? baseHoriz.params.enable_dowel ?? 1,
          },
        };

        const nextOther =
          existingIdx >= 0
            ? curOther.map((g, i) => (i === existingIdx ? syncedHoriz : g))
            : [...curOther, syncedHoriz];
        setGroups(otherId, nextOther);
      }
    }
  }

  return updates;
}

/**
 * 相容舊介面的輔助函式：回傳左右側板 (`01-L` / `01-R`) 同步後的結合五金群組。
 */
export function syncMatingSideHardwareForPanel(
  panelNode: CabinetPanelNode,
  leftSideNode: CabinetPanelNode | undefined,
  rightSideNode: CabinetPanelNode | undefined,
): {
  leftGroups?: HardwarePlacementGroup[];
  rightGroups?: HardwarePlacementGroup[];
} {
  const all = [panelNode, leftSideNode, rightSideNode].filter(
    (n): n is CabinetPanelNode => Boolean(n),
  );
  const updates = syncMatingHardwareForCabinet(panelNode.recipe.part_id, all);
  return {
    leftGroups: leftSideNode ? (updates['01-L'] ?? leftSideNode.recipe.hardware_groups) : undefined,
    rightGroups: rightSideNode ? (updates['01-R'] ?? rightSideNode.recipe.hardware_groups) : undefined,
  };
}

const AUTO_BACK_GROOVE_ID = 'auto-back-groove';
const AUTO_GROOVE_EXCLUDED_ROLES = new Set([
  'door',
  'outsourced',
  'drawer_front',
  'drawer_part',
]);

/**
 * 依櫃內薄背板 (`04-BK`) 與各板件的實際 3D 空間接觸關係自動計算背溝：
 * - 僅當背板嵌入板件單側表面 (`+Z` 或 `-Z`) >= 2mm 且重疊長度 >= 20mm 時觸發（頂在背板前緣的固隔/活隔不誤開）。
 * - 符合標準 8mm 通槽（離邊 18mm、寬 8mm、兩端貫穿）時維持 `groove_code: '8'`；
 * - 若背板位移、側板下凸停刀（單/雙端留邊）、或輔助板接觸時，自動產生/更新 `auto-back-groove` (`FACE_GROOVE_LINEAR`)。
 */
export function syncBackPanelGroovesForCabinet(
  nodes: CabinetPanelNode[],
  cfg?: CabinetConfig,
): CabinetPanelNode[] {
  const backNode = nodes.find(
    (n) =>
      n.recipe.part_id === '04-BK' &&
      n.recipe.dimensions.thickness < 12,
  );
  const backModeDisabled =
    cfg &&
    (cfg.backPanelMode === 'none' ||
      cfg.backPanelMode === 'thick_flush' ||
      (!cfg.backPanelMode && !cfg.hasBackPanel));

  const clearAutoGroove = (recipe: PanelRecipe): PanelRecipe => {
    const hadAutoFeat = recipe.features.some((f) => f.id === AUTO_BACK_GROOVE_ID);
    const hadAutoCode = recipe.groove_code === '8' && recipe.part_id !== '04-BK';
    if (!hadAutoFeat && !hadAutoCode) return recipe;
    return {
      ...recipe,
      groove_code: hadAutoCode ? undefined : recipe.groove_code,
      features: hadAutoFeat
        ? recipe.features.filter((f) => f.id !== AUTO_BACK_GROOVE_ID)
        : recipe.features,
    };
  };

  if (!backNode || backModeDisabled) {
    return nodes.map((n) => ({
      ...n,
      recipe: clearAutoGroove(n.recipe),
    }));
  }

  const bW = backNode.recipe.dimensions.width;
  const bL = backNode.recipe.dimensions.length;
  const bT = backNode.recipe.dimensions.thickness;
  const bPos = new THREE.Vector3(...backNode.positionMm);
  const bEuler = new THREE.Euler(...backNode.rotationRad, 'XYZ');

  const backWorldCorners: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        backWorldCorners.push(
          new THREE.Vector3((sx * bW) / 2, (sy * bL) / 2, (sz * bT) / 2)
            .applyEuler(bEuler)
            .add(bPos),
        );
      }
    }
  }

  return nodes.map((node) => {
    const r = node.recipe;
    if (
      node === backNode ||
      r.part_id === '04-BK' ||
      r.part_id === '04-BKT' ||
      r.part_id === '05-PL' ||
      AUTO_GROOVE_EXCLUDED_ROLES.has(r.part_role) ||
      r.base_shape !== 'rectangle'
    ) {
      return node;
    }

    if (r.disable_auto_groove) {
      return { ...node, recipe: clearAutoGroove(r) };
    }

    const W = r.dimensions.width;
    const L = r.dimensions.length;
    const T = r.dimensions.thickness;
    const nPos = new THREE.Vector3(...node.positionMm);
    const invQuat = new THREE.Quaternion()
      .setFromEuler(new THREE.Euler(...node.rotationRad, 'XYZ'))
      .invert();

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const wc of backWorldCorners) {
      const lc = wc.clone().sub(nPos).applyQuaternion(invQuat);
      if (lc.x < minX) minX = lc.x;
      if (lc.x > maxX) maxX = lc.x;
      if (lc.y < minY) minY = lc.y;
      if (lc.y > maxY) maxY = lc.y;
      if (lc.z < minZ) minZ = lc.z;
      if (lc.z > maxZ) maxZ = lc.z;
    }

    const ox0 = Math.max(-W / 2, minX);
    const ox1 = Math.min(W / 2, maxX);
    const overlapX = ox1 - ox0;
    const oy0 = Math.max(-L / 2, minY);
    const oy1 = Math.min(L / 2, maxY);
    const overlapY = oy1 - oy0;

    if (overlapX < 3 || overlapY < 3 || Math.max(overlapX, overlapY) < 20) {
      return { ...node, recipe: clearAutoGroove(r) };
    }

    // Must enter from ONE face (+Z front or -Z back) and terminate inside panel thickness
    let face: 'front' | 'back' | null = null;
    let gd = 0;
    if (minZ > -T / 2 + 0.5 && maxZ >= T / 2 - 0.5 && T / 2 - minZ >= 2) {
      face = 'front';
      gd = Math.max(2, Math.min(T - 4, Math.round((T / 2 - minZ) * 10) / 10));
    } else if (maxZ < T / 2 - 0.5 && minZ <= -T / 2 + 0.5 && maxZ - -T / 2 >= 2) {
      face = 'back';
      gd = Math.max(2, Math.min(T - 4, Math.round((maxZ - -T / 2) * 10) / 10));
    }

    if (!face || gd < 2) {
      return { ...node, recipe: clearAutoGroove(r) };
    }

    let edge: 'top' | 'bottom' | 'left' | 'right';
    let off = 0;
    let gw = 8;
    let mStart = 0;
    let mEnd = 0;

    if (overlapY > overlapX) {
      const offLeft = ox0 - -W / 2;
      const offRight = W / 2 - ox1;
      edge = offLeft <= offRight ? 'left' : 'right';
      off = Math.max(0, Math.round((edge === 'left' ? offLeft : offRight) * 10) / 10);
      gw = Math.max(3, Math.min(40, Math.round(overlapX * 10) / 10));
      mStart = Math.max(0, Math.round((oy0 - -L / 2) * 10) / 10);
      mEnd = Math.max(0, Math.round((L / 2 - oy1) * 10) / 10);
    } else {
      const offBottom = oy0 - -L / 2;
      const offTop = L / 2 - oy1;
      edge = offBottom <= offTop ? 'bottom' : 'top';
      off = Math.max(0, Math.round((edge === 'bottom' ? offBottom : offTop) * 10) / 10);
      gw = Math.max(3, Math.min(40, Math.round(overlapY * 10) / 10));
      mStart = Math.max(0, Math.round((ox0 - -W / 2) * 10) / 10);
      mEnd = Math.max(0, Math.round((W / 2 - ox1) * 10) / 10);
    }

    const isSidePanel = r.part_id === '01-L' || r.part_id === '01-R';
    // Side panels naturally have 04-BK terminate inside top/bottom thickness (<= T + 1); treat as standard through-groove
    const throughSnap = isSidePanel ? T + 1 : 1.5;
    if (mStart <= throughSnap) mStart = 0;
    if (mEnd <= throughSnap) mEnd = 0;

    const expectedStdEdge =
      r.part_id === '01-L' ? 'right' : r.part_id === '01-R' ? 'left' : 'top';
    const expectedStdFace = r.part_id === '02-T' ? 'back' : 'front';
    const isStandard8mmThrough =
      (r.part_id === '01-L' ||
        r.part_id === '01-R' ||
        r.part_id === '02-B' ||
        r.part_id === '02-T') &&
      Math.abs(off - 18) <= 0.5 &&
      Math.abs(gw - 8) <= 0.5 &&
      mStart === 0 &&
      mEnd === 0 &&
      edge === expectedStdEdge &&
      face === expectedStdFace;

    const otherFeatures = r.features.filter((f) => f.id !== AUTO_BACK_GROOVE_ID);

    if (isStandard8mmThrough) {
      return {
        ...node,
        recipe: {
          ...r,
          groove_code: '8',
          features: otherFeatures,
        },
      };
    }

    const autoFeat: PanelFeature = {
      id: AUTO_BACK_GROOVE_ID,
      feature_code: 'FACE_GROOVE_LINEAR',
      target: { edge, face },
      cut_banding: 'none',
      params: {
        offset_from_edge: Math.max(5, off),
        groove_width: gw,
        groove_depth: gd,
        margin_ends: mStart === mEnd ? mStart : 0,
        margin_start: mStart,
        margin_end: mEnd,
      },
    };

    return {
      ...node,
      recipe: {
        ...r,
        groove_code: r.groove_code === '8' ? undefined : r.groove_code,
        has_shaping: mStart > 0 || mEnd > 0 ? true : r.has_shaping,
        features: [...otherFeatures, autoFeat],
      },
    };
  });
}
