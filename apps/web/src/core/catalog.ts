import seedCatalog from '../../../../schemas/machining-catalog.seed.json';
import type { MachiningCatalog, MachiningFeatureDef, MaterialSpec } from './types';

export const MACHINING_CATALOG: MachiningCatalog = seedCatalog as MachiningCatalog;

export function getFeatureDef(featureCode: string): MachiningFeatureDef | undefined {
  return MACHINING_CATALOG.features.find((f) => f.feature_code === featureCode);
}

export const MATERIAL_PALETTE: Record<string, MaterialSpec> = {
  ER708: {
    code: 'ER708',
    name: 'ER708 淺灰橡木 (ST9)',
    textureCode: 'ST9',
    defaultThicknessMm: 18,
    colorHex: '#d7b892',
    grainColorHex: '#b99368',
    hasGrain: true,
  },
  AR1386: {
    code: 'AR1386',
    name: 'AR1386 卡塞拉棕橡 (ST40·19T)',
    textureCode: 'ST40',
    defaultThicknessMm: 19,
    colorHex: '#8d735b',
    grainColorHex: '#6c543f',
    hasGrain: true,
  },
  ER417: {
    code: 'ER417',
    name: 'ER417 灰色布紋 (ST10)',
    textureCode: 'ST10',
    defaultThicknessMm: 18,
    colorHex: '#c8c5be',
    grainColorHex: '#b3afa7',
    hasGrain: true,
  },
  ER928: {
    code: 'ER928',
    name: 'ER928 優質白 (素色)',
    textureCode: 'SM',
    defaultThicknessMm: 18,
    colorHex: '#f1f0ec',
    grainColorHex: '#e4e2dc',
    hasGrain: false,
  },
  ER642: {
    code: 'ER642',
    name: 'ER642 銅鏽清水模 (ST16)',
    textureCode: 'ST16',
    defaultThicknessMm: 18,
    colorHex: '#7b7873',
    grainColorHex: '#625f5b',
    hasGrain: false,
  },
  ER3730: {
    code: 'ER3730',
    name: 'ER3730 自然山核桃 (ST10)',
    textureCode: 'ST10',
    defaultThicknessMm: 18,
    colorHex: '#9c7853',
    grainColorHex: '#735334',
    hasGrain: true,
  },
  ER3331: {
    code: 'ER3331',
    name: 'ER3331 內布拉斯橡木 (ST10)',
    textureCode: 'ST10',
    defaultThicknessMm: 18,
    colorHex: '#c6a47e',
    grainColorHex: '#a3805a',
    hasGrain: true,
  },
  ER115: {
    code: 'ER115',
    name: 'ER115 克拉米色 (ST9)',
    textureCode: 'ST9',
    defaultThicknessMm: 18,
    colorHex: '#ded5c5',
    grainColorHex: '#cec3b0',
    hasGrain: false,
  },
  ER637: {
    code: 'ER637',
    name: 'ER637 水洗清水模 (ST16)',
    textureCode: 'ST16',
    defaultThicknessMm: 18,
    colorHex: '#9e9c97',
    grainColorHex: '#84827d',
    hasGrain: false,
  },
};

export const THICKNESS_OPTIONS = [8, 12, 18, 19, 25, 30, 40, 50] as const;

export interface OutsourcedCatalogPreset {
  code: string;
  nameTemplate: string;
  vendor: string;
  unitLabel: string;
}

export const OUTSOURCED_VENDOR_PRESETS: OutsourcedCatalogPreset[] = [
  {
    code: 'H42RW_order001',
    nameTemplate: '圓弧壁板/AR1386ST40/R100/W150*D306*H180',
    vendor: '新弘',
    unitLabel: '片',
  },
  {
    code: 'H42RW_order002',
    nameTemplate: 'H01RW_HHA-35_1 入柱短臂緩衝鉸鍊(1組2顆)',
    vendor: '笠玠',
    unitLabel: '顆',
  },
  {
    code: 'H42RW_order003',
    nameTemplate: '715方型單吸',
    vendor: '中祺',
    unitLabel: '顆',
  },
  {
    code: 'H42RW_order004',
    nameTemplate: 'L16D 推拉式掛衣架12-5珠/黑色',
    vendor: '億諠',
    unitLabel: '組',
  },
  {
    code: 'H42RW_order005',
    nameTemplate: 'A629-1BK-400*80/鋁透氣孔公+母/黑色',
    vendor: '笠玠',
    unitLabel: '組',
  },
  {
    code: 'H42RW_order006',
    nameTemplate: 'A629-1BK-300*80/鋁透氣孔公+母/黑色',
    vendor: '笠玠',
    unitLabel: '組',
  },
  {
    code: 'H42RW_order007',
    nameTemplate: '125度內建緩衝鉸鍊/BLUM/有束/有膠底座',
    vendor: '金華陞',
    unitLabel: '顆',
  },
];
