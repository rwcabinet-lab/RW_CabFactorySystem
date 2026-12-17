import seedCatalog from '../../../../schemas/machining-catalog.seed.json';
import type { MachiningCatalog, MachiningFeatureDef } from './types';

export interface MaterialConfigItem {
  code: string;
  name: string;
  textureCode?: string;
  defaultThicknessMm: 18 | 19;
  supportedThicknesses: number[];
  sheetLengthMm: number;
  sheetWidthMm: number;
  unitPricePerCai: number;
  weightPerCaiKg: number;
  colorHex: string;
  grainColorHex: string;
  hasGrain: boolean;
  imageUrl?: string;
  active: boolean;
}

export interface EdgeBandingRule {
  code: string;
  label: string;
  materialPrefix: string;
  thicknessMm: number;
  deductionMm: number;
  trimWastePerEdgeMm: number;
  rollLengthM: number;
  pricePerMeter: number;
}

export interface EdgeBandingConfig {
  rules: EdgeBandingRule[];
  postMillingWastePerEdgeMm: number;
  includeCutFeatureBanding: boolean;
}

export interface HardwareAccessoryRule {
  code: string;
  name: string;
  category: 'joint' | 'hinge' | 'slide' | 'fastener' | 'consumable';
  unit: string;
  spareRate: number;
  packSize: number;
  unitPrice: number;
  remark?: string;
}

export interface HardwareDrillingDefaults {
  jointFrontOffsetMm: number;
  jointRearOffsetMm: number;
  jointDowelSpacingMm: number;
  kdBacksetMm: number;
  kdCamDiaMm: number;
  kdCamDepthMm: number;
  kdBoltDiaMm: number;
  kdBoltDepthMm: number;
  dowelDiaMm: number;
  dowelSideDepthMm: number;
  dowelFaceDepthMm: number;
  hingeEdgeMarginMm: number;
  hingeCupDiaMm: number;
  hingeCupDepthMm: number;
  hingeSmallDepthMm: number;
  zonePinTopOffsetMm: number;
  zonePinBottomOffsetMm: number;
  zonePinPitchMm: number;
  zonePinFrontOffsetMm: number;
  zonePinRearOffsetMm: number;
  zonePinDiaMm: number;
  zonePinDepthMm: number;
}

export interface OutsourcedPresetConfig {
  code: string;
  nameTemplate: string;
  vendor: string;
  unitLabel: string;
  unitPrice: number;
}

export interface HardwareConfig {
  accessories: HardwareAccessoryRule[];
  drillingDefaults: HardwareDrillingDefaults;
  outsourcedPresets: OutsourcedPresetConfig[];
}

export interface OversizeRuleParams {
  jHandleAddMm: number;
  shapedMinLongMm: number;
  shapedMinShortMm: number;
  nonShapedThresholdMm: number;
  nonShapedEnlargeToMm: number;
  dividerHeightAddMm: number;
  slantedThresholdMm: number;
  slantedEnlargeToMm: number;
  laminationFaceThicknessMm: number;
  laminationFaceDeductionMm: number;
  laminationCutAllowanceMm: number;
}

export interface SawOptimizationParams {
  defaultTrimMm: number;
  defaultKerfMm: number;
  estimatedUtilizationRate: number;
  minUsableRemnantLengthMm: number;
  minUsableRemnantWidthMm: number;
}

export interface MachiningConfig {
  catalogVersion: string;
  features: MachiningFeatureDef[];
  oversizeRules: OversizeRuleParams;
  sawOptimization: SawOptimizationParams;
}

export interface FactoryConfig {
  version: number;
  updatedAt: string;
  materials: MaterialConfigItem[];
  edgeBanding: EdgeBandingConfig;
  hardware: HardwareConfig;
  machining: MachiningConfig;
}

export interface ConfigAuditLogEntry {
  id: number;
  section: string;
  summary: string;
  updatedAt: string;
}

export const DEFAULT_MATERIALS: MaterialConfigItem[] = [
  {
    code: 'ER708',
    name: 'ER708 淺灰橡木 (ST9)',
    textureCode: 'ST9',
    defaultThicknessMm: 18,
    supportedThicknesses: [8, 18, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 85,
    weightPerCaiKg: 1.2,
    colorHex: '#d7b892',
    grainColorHex: '#b99368',
    hasGrain: true,
    active: true,
  },
  {
    code: 'AR1386',
    name: 'AR1386 卡塞拉棕橡 (ST40·19T)',
    textureCode: 'ST40',
    defaultThicknessMm: 19,
    supportedThicknesses: [8, 19, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 105,
    weightPerCaiKg: 1.2,
    colorHex: '#8d735b',
    grainColorHex: '#6c543f',
    hasGrain: true,
    active: true,
  },
  {
    code: 'ER417',
    name: 'ER417 灰色布紋 (ST10)',
    textureCode: 'ST10',
    defaultThicknessMm: 18,
    supportedThicknesses: [8, 18, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 88,
    weightPerCaiKg: 1.2,
    colorHex: '#c8c5be',
    grainColorHex: '#b3afa7',
    hasGrain: true,
    active: true,
  },
  {
    code: 'ER928',
    name: 'ER928 優質白 (素色)',
    textureCode: 'SM',
    defaultThicknessMm: 18,
    supportedThicknesses: [8, 18, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 72,
    weightPerCaiKg: 1.2,
    colorHex: '#f1f0ec',
    grainColorHex: '#e4e2dc',
    hasGrain: false,
    active: true,
  },
  {
    code: 'ER642',
    name: 'ER642 銅鏽清水模 (ST16)',
    textureCode: 'ST16',
    defaultThicknessMm: 18,
    supportedThicknesses: [8, 18, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 95,
    weightPerCaiKg: 1.2,
    colorHex: '#7b7873',
    grainColorHex: '#625f5b',
    hasGrain: false,
    active: true,
  },
  {
    code: 'ER3730',
    name: 'ER3730 自然山核桃 (ST10)',
    textureCode: 'ST10',
    defaultThicknessMm: 18,
    supportedThicknesses: [8, 18, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 92,
    weightPerCaiKg: 1.2,
    colorHex: '#9c7853',
    grainColorHex: '#735334',
    hasGrain: true,
    active: true,
  },
  {
    code: 'ER3331',
    name: 'ER3331 內布拉斯橡木 (ST10)',
    textureCode: 'ST10',
    defaultThicknessMm: 18,
    supportedThicknesses: [8, 18, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 90,
    weightPerCaiKg: 1.2,
    colorHex: '#c6a47e',
    grainColorHex: '#a3805a',
    hasGrain: true,
    active: true,
  },
  {
    code: 'ER115',
    name: 'ER115 克拉米色 (ST9)',
    textureCode: 'ST9',
    defaultThicknessMm: 18,
    supportedThicknesses: [8, 18, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 78,
    weightPerCaiKg: 1.2,
    colorHex: '#ded5c5',
    grainColorHex: '#cec3b0',
    hasGrain: false,
    active: true,
  },
  {
    code: 'ER637',
    name: 'ER637 水洗清水模 (ST16)',
    textureCode: 'ST16',
    defaultThicknessMm: 18,
    supportedThicknesses: [8, 18, 25, 30, 40],
    sheetLengthMm: 2800,
    sheetWidthMm: 2070,
    unitPricePerCai: 95,
    weightPerCaiKg: 1.2,
    colorHex: '#9e9c97',
    grainColorHex: '#84827d',
    hasGrain: false,
    active: true,
  },
];

export const DEFAULT_EDGE_BANDING: EdgeBandingConfig = {
  rules: [
    {
      code: 'P',
      label: 'P 封邊（薄封邊 0.5mm / P23）',
      materialPrefix: 'P23',
      thicknessMm: 0.5,
      deductionMm: 0.5,
      trimWastePerEdgeMm: 40,
      rollLengthM: 150,
      pricePerMeter: 12,
    },
    {
      code: 'A',
      label: 'A 封邊（厚 ABS 1.0mm / A23）',
      materialPrefix: 'A23',
      thicknessMm: 1.0,
      deductionMm: 0.5,
      trimWastePerEdgeMm: 40,
      rollLengthM: 100,
      pricePerMeter: 22,
    },
    {
      code: 'A29',
      label: '斜把手寬封邊（A29）',
      materialPrefix: 'A29',
      thicknessMm: 1.0,
      deductionMm: 0.5,
      trimWastePerEdgeMm: 50,
      rollLengthM: 100,
      pricePerMeter: 28,
    },
    {
      code: 'P55',
      label: 'J型把手寬封邊（P55）',
      materialPrefix: 'P55',
      thicknessMm: 0.5,
      deductionMm: 0.5,
      trimWastePerEdgeMm: 50,
      rollLengthM: 100,
      pricePerMeter: 26,
    },
  ],
  postMillingWastePerEdgeMm: 60,
  includeCutFeatureBanding: true,
};

export const DEFAULT_HARDWARE: HardwareConfig = {
  accessories: [
    {
      code: 'H42RW_DJ001S',
      name: '隔板粒',
      category: 'joint',
      unit: '顆',
      spareRate: 0.1,
      packSize: 1,
      unitPrice: 3,
    },
    {
      code: 'H42RW_FH002S',
      name: '固隔器_金屬',
      category: 'joint',
      unit: '顆',
      spareRate: 0.1,
      packSize: 1,
      unitPrice: 12,
    },
    {
      code: 'H42RW_KD001S',
      name: 'KD',
      category: 'joint',
      unit: '組',
      spareRate: 0.1,
      packSize: 1,
      unitPrice: 15,
    },
    {
      code: 'H42RW_7014332',
      name: '平頭螺絲4.3x32',
      category: 'fastener',
      unit: '支',
      spareRate: 0.1,
      packSize: 1,
      unitPrice: 2,
      remark: '結櫃螺絲',
    },
    {
      code: 'H42RW_QK008S',
      name: '快速結合螺絲組',
      category: 'joint',
      unit: '組',
      spareRate: 0.1,
      packSize: 1,
      unitPrice: 14,
    },
    {
      code: 'H42RW_SC001W',
      name: '木榫',
      category: 'joint',
      unit: '支',
      spareRate: 0.1,
      packSize: 1,
      unitPrice: 1.5,
    },
    {
      code: 'H42RW_7014016',
      name: '平頭螺絲4x16',
      category: 'fastener',
      unit: '支',
      spareRate: 0,
      packSize: 1,
      unitPrice: 1.5,
    },
    {
      code: 'H02RW_B903608',
      name: 'BLUM_6分_有束_內建緩衝鉸鍊',
      category: 'hinge',
      unit: '顆',
      spareRate: 0,
      packSize: 1,
      unitPrice: 165,
    },
    {
      code: 'H02RW_B903608_3',
      name: 'BLUM_3分_有束_內建緩衝鉸鍊',
      category: 'hinge',
      unit: '顆',
      spareRate: 0,
      packSize: 1,
      unitPrice: 165,
    },
    {
      code: 'H02RW_B903608_IN',
      name: 'BLUM_入柱_有束_內建緩衝鉸鍊',
      category: 'hinge',
      unit: '顆',
      spareRate: 0,
      packSize: 1,
      unitPrice: 175,
    },
    {
      code: 'H02RW_G903608',
      name: 'GRASS_有束_內建緩衝鉸鍊',
      category: 'hinge',
      unit: '顆',
      spareRate: 0,
      packSize: 1,
      unitPrice: 155,
    },
    {
      code: 'H08RW_H9025',
      name: '25CM湖林緩衝三節式滑軌',
      category: 'slide',
      unit: '組',
      spareRate: 0,
      packSize: 1,
      unitPrice: 240,
    },
    {
      code: 'H08RW_H9030',
      name: '30CM川湖三節式緩衝滑軌',
      category: 'slide',
      unit: '組',
      spareRate: 0,
      packSize: 1,
      unitPrice: 280,
    },
    {
      code: 'H08RW_H9035',
      name: '35CM川湖三節式緩衝滑軌',
      category: 'slide',
      unit: '組',
      spareRate: 0,
      packSize: 1,
      unitPrice: 310,
    },
    {
      code: 'H08RW_H9040',
      name: '40CM川湖三節式緩衝滑軌',
      category: 'slide',
      unit: '組',
      spareRate: 0,
      packSize: 1,
      unitPrice: 340,
    },
    {
      code: 'H08RW_H9045',
      name: '45CM川湖三節式緩衝滑軌',
      category: 'slide',
      unit: '組',
      spareRate: 0,
      packSize: 1,
      unitPrice: 370,
    },
    {
      code: 'H08RW_H9050',
      name: '50CM川湖三節式緩衝滑軌',
      category: 'slide',
      unit: '組',
      spareRate: 0,
      packSize: 1,
      unitPrice: 400,
    },
    {
      code: 'H42RW_2803',
      name: '六角螺絲',
      category: 'fastener',
      unit: '支',
      spareRate: 0,
      packSize: 1,
      unitPrice: 8,
      remark: '梅花釘',
    },
    {
      code: 'H42RW_2808_G',
      name: '六角螺絲_灰',
      category: 'consumable',
      unit: '顆',
      spareRate: 0,
      packSize: 1,
      unitPrice: 5,
      remark: '梅花釘飾蓋',
    },
    {
      code: 'H42RW_702105',
      name: '隱藏式層板-螺絲',
      category: 'fastener',
      unit: '支',
      spareRate: 0,
      packSize: 1,
      unitPrice: 45,
    },
    {
      code: 'H42RW_PLINTH_CLIP',
      name: '調整腳(含踢腳夾扣)',
      category: 'fastener',
      unit: '組',
      spareRate: 0,
      packSize: 1,
      unitPrice: 35,
    },
    {
      code: 'H42RW_81000010_DEFAULT',
      name: '同色補土筆（依花色帶出）',
      category: 'consumable',
      unit: '支',
      spareRate: 0,
      packSize: 1,
      unitPrice: 120,
    },
    {
      code: 'H42RW_KDA_DEFAULT',
      name: 'KD孔蓋_散裝（10片單位進位）',
      category: 'consumable',
      unit: '片',
      spareRate: 0,
      packSize: 10,
      unitPrice: 2,
    },
    {
      code: 'H42RW_KDB_DEFAULT',
      name: 'KD孔蓋_袋裝（>=20轉30片袋）',
      category: 'consumable',
      unit: '袋',
      spareRate: 0,
      packSize: 30,
      unitPrice: 45,
    },
  ],
  drillingDefaults: {
    jointFrontOffsetMm: 37,
    jointRearOffsetMm: 37,
    jointDowelSpacingMm: 32,
    kdBacksetMm: 32,
    kdCamDiaMm: 15,
    kdCamDepthMm: 14,
    kdBoltDiaMm: 8,
    kdBoltDepthMm: 24,
    dowelDiaMm: 8,
    dowelSideDepthMm: 20,
    dowelFaceDepthMm: 14,
    hingeEdgeMarginMm: 5.5,
    hingeCupDiaMm: 35,
    hingeCupDepthMm: 13.1,
    hingeSmallDepthMm: 12.1,
    zonePinTopOffsetMm: 64,
    zonePinBottomOffsetMm: 64,
    zonePinPitchMm: 32,
    zonePinFrontOffsetMm: 37,
    zonePinRearOffsetMm: 37,
    zonePinDiaMm: 5,
    zonePinDepthMm: 12,
  },
  outsourcedPresets: [
    {
      code: 'H42RW_order001',
      nameTemplate: '圓弧壁板/AR1386ST40/R100/W150*D306*H180',
      vendor: '新弘',
      unitLabel: '片',
      unitPrice: 3800,
    },
    {
      code: 'H42RW_order002',
      nameTemplate: 'H01RW_HHA-35_1 入柱短臂緩衝鉸鍊(1組2顆)',
      vendor: '笠玠',
      unitLabel: '顆',
      unitPrice: 180,
    },
    {
      code: 'H42RW_order003',
      nameTemplate: '715方型單吸',
      vendor: '中祺',
      unitLabel: '顆',
      unitPrice: 45,
    },
    {
      code: 'H42RW_order004',
      nameTemplate: 'L16D 推拉式掛衣架12-5珠/黑色',
      vendor: '億諠',
      unitLabel: '組',
      unitPrice: 650,
    },
    {
      code: 'H42RW_order005',
      nameTemplate: 'A629-1BK-400*80/鋁透氣孔公+母/黑色',
      vendor: '笠玠',
      unitLabel: '組',
      unitPrice: 220,
    },
    {
      code: 'H42RW_order006',
      nameTemplate: 'A629-1BK-300*80/鋁透氣孔公+母/黑色',
      vendor: '笠玠',
      unitLabel: '組',
      unitPrice: 190,
    },
    {
      code: 'H42RW_order007',
      nameTemplate: '125度內建緩衝鉸鍊/BLUM/有束/有膠底座',
      vendor: '金華陞',
      unitLabel: '顆',
      unitPrice: 260,
    },
  ],
};

export function createDefaultMachiningConfig(): MachiningConfig {
  const catalog = seedCatalog as MachiningCatalog;
  return {
    catalogVersion: catalog.catalog_version ?? '2026.12',
    features: structuredClone(catalog.features),
    oversizeRules: {
      jHandleAddMm: 30,
      shapedMinLongMm: 350,
      shapedMinShortMm: 150,
      nonShapedThresholdMm: 60,
      nonShapedEnlargeToMm: 120,
      dividerHeightAddMm: 70,
      slantedThresholdMm: 100,
      slantedEnlargeToMm: 120,
      laminationFaceThicknessMm: 8,
      laminationFaceDeductionMm: 1,
      laminationCutAllowanceMm: 20,
    },
    sawOptimization: {
      defaultTrimMm: 15,
      defaultKerfMm: 4.4,
      estimatedUtilizationRate: 0.78,
      minUsableRemnantLengthMm: 500,
      minUsableRemnantWidthMm: 200,
    },
  };
}

export function createDefaultFactoryConfig(): FactoryConfig {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    materials: structuredClone(DEFAULT_MATERIALS),
    edgeBanding: structuredClone(DEFAULT_EDGE_BANDING),
    hardware: structuredClone(DEFAULT_HARDWARE),
    machining: createDefaultMachiningConfig(),
  };
}

const LOCAL_CONFIG_CACHE_KEY = 'rw_cab_factory_config_cache_v1';

let activeFactoryConfig: FactoryConfig = (() => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LOCAL_CONFIG_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FactoryConfig>;
        if (
          parsed &&
          Array.isArray(parsed.materials) &&
          parsed.edgeBanding &&
          parsed.hardware &&
          parsed.machining
        ) {
          return parsed as FactoryConfig;
        }
      }
    }
  } catch {
    // ignore invalid cache
  }
  return createDefaultFactoryConfig();
})();

type ConfigListener = (config: FactoryConfig) => void;
const listeners = new Set<ConfigListener>();

export function getFactoryConfig(): FactoryConfig {
  return activeFactoryConfig;
}

export function setFactoryConfig(next: FactoryConfig): FactoryConfig {
  activeFactoryConfig = next;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCAL_CONFIG_CACHE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  for (const listener of listeners) {
    listener(activeFactoryConfig);
  }
  return activeFactoryConfig;
}

export function subscribeFactoryConfig(listener: ConfigListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMaterialConfig(code: string): MaterialConfigItem | undefined {
  return activeFactoryConfig.materials.find((m) => m.code === code);
}

export function getEdgeBandRule(codeOrPrefix: string): EdgeBandingRule | undefined {
  return activeFactoryConfig.edgeBanding.rules.find(
    (r) => r.code === codeOrPrefix || r.materialPrefix === codeOrPrefix,
  );
}

export function getAccessoryRule(code: string): HardwareAccessoryRule | undefined {
  const exact = activeFactoryConfig.hardware.accessories.find((a) => a.code === code);
  if (exact) return exact;
  if (code.startsWith('H42RW_81000010_')) {
    return activeFactoryConfig.hardware.accessories.find((a) => a.code === 'H42RW_81000010_DEFAULT');
  }
  if (code.startsWith('H42RW_KDB_')) {
    return activeFactoryConfig.hardware.accessories.find((a) => a.code === 'H42RW_KDB_DEFAULT');
  }
  if (code.startsWith('H42RW_KDA_')) {
    return activeFactoryConfig.hardware.accessories.find((a) => a.code === 'H42RW_KDA_DEFAULT');
  }
  return undefined;
}

// ============================================================================
// REST API Client (connects to apps/api SQLite backend via /api proxy)
// ============================================================================

let materialTextureMap: Record<string, string> = {};

export function getMaterialTextureUrl(code: string): string | undefined {
  if (!code) return undefined;
  if (materialTextureMap[code]) return materialTextureMap[code];
  const upper = code.toUpperCase();
  if (materialTextureMap[upper]) return materialTextureMap[upper];
  if (materialTextureMap[`RW_${code}`]) return materialTextureMap[`RW_${code}`];
  if (materialTextureMap[`RW_${upper}`]) return materialTextureMap[`RW_${upper}`];
  const stripped = upper.startsWith('RW_') ? upper.slice(3) : upper;
  for (const [k, v] of Object.entries(materialTextureMap)) {
    const ku = k.toUpperCase();
    if (ku === upper || ku === stripped || ku === `RW_${stripped}`) {
      return v;
    }
  }
  return undefined;
}

export async function fetchMaterialTexturesFromApi(): Promise<Record<string, string>> {
  const res = await fetch('/api/material-textures');
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as { textures?: Record<string, string> };
  materialTextureMap = data.textures ?? {};
  for (const listener of listeners) {
    listener(activeFactoryConfig);
  }
  return materialTextureMap;
}

export async function fetchFactoryConfigFromApi(): Promise<FactoryConfig> {
  const res = await fetch('/api/config');
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as FactoryConfig;
  return setFactoryConfig(data);
}

export async function saveConfigSectionToApi(
  section: 'materials' | 'edgeBanding' | 'hardware' | 'machining',
  payload: FactoryConfig,
): Promise<FactoryConfig> {
  const endpointMap = {
    materials: { url: '/api/config/materials', body: { materials: payload.materials } },
    edgeBanding: { url: '/api/config/edge-banding', body: { edgeBanding: payload.edgeBanding } },
    hardware: { url: '/api/config/hardware', body: { hardware: payload.hardware } },
    machining: { url: '/api/config/machining', body: { machining: payload.machining } },
  };
  const target = endpointMap[section];
  const res = await fetch(target.url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(target.body),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `HTTP ${res.status}`);
  }
  const updated = (await res.json()) as FactoryConfig;
  return setFactoryConfig(updated);
}

export async function resetFactoryConfigApi(
  section: 'all' | 'materials' | 'edgeBanding' | 'hardware' | 'machining' = 'all',
): Promise<FactoryConfig> {
  const res = await fetch('/api/config/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ section }),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const updated = (await res.json()) as FactoryConfig;
  return setFactoryConfig(updated);
}

export async function fetchConfigAuditLogsApi(limit = 30): Promise<ConfigAuditLogEntry[]> {
  const res = await fetch(`/api/config/audit-logs?limit=${limit}`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as { logs: ConfigAuditLogEntry[] };
  return data.logs ?? [];
}
