import {
  getFactoryConfig,
  subscribeFactoryConfig,
  type FactoryConfig,
} from './factoryConfig';
import type { MachiningCatalog, MachiningFeatureDef, MaterialSpec } from './types';

export interface OutsourcedCatalogPreset {
  code: string;
  nameTemplate: string;
  vendor: string;
  unitLabel: string;
}

export const MATERIAL_PALETTE: Record<string, MaterialSpec> = {};

export const MACHINING_CATALOG: MachiningCatalog = {
  catalog_version: '2026.12',
  description: '加工造型規則與計價目錄（涵蓋 3D 把手銑型、全斜角、洗燈溝、2D 缺角/凹槽/順R變徑與內孔）',
  features: [],
};

export const OUTSOURCED_VENDOR_PRESETS: OutsourcedCatalogPreset[] = [];

function syncCatalogFromConfig(cfg: FactoryConfig): void {
  // 1. Sync MATERIAL_PALETTE in place (preserve object reference for existing callers)
  for (const key of Object.keys(MATERIAL_PALETTE)) {
    delete MATERIAL_PALETTE[key];
  }
  for (const m of cfg.materials) {
    if (!m.active) continue;
    MATERIAL_PALETTE[m.code] = {
      code: m.code,
      name: m.name,
      textureCode: m.textureCode,
      defaultThicknessMm: m.defaultThicknessMm,
      colorHex: m.colorHex,
      grainColorHex: m.grainColorHex,
      hasGrain: m.hasGrain,
      imageUrl: m.imageUrl,
      supportedThicknesses: m.supportedThicknesses,
    };
  }

  // 2. Sync MACHINING_CATALOG in place
  MACHINING_CATALOG.catalog_version = cfg.machining.catalogVersion;
  MACHINING_CATALOG.features.splice(0, MACHINING_CATALOG.features.length, ...cfg.machining.features);

  // 3. Sync OUTSOURCED_VENDOR_PRESETS in place
  OUTSOURCED_VENDOR_PRESETS.splice(
    0,
    OUTSOURCED_VENDOR_PRESETS.length,
    ...cfg.hardware.outsourcedPresets.map((o) => ({
      code: o.code,
      nameTemplate: o.nameTemplate,
      vendor: o.vendor,
      unitLabel: o.unitLabel,
    })),
  );
}

syncCatalogFromConfig(getFactoryConfig());
subscribeFactoryConfig(syncCatalogFromConfig);

export function getFeatureDef(featureCode: string): MachiningFeatureDef | undefined {
  return MACHINING_CATALOG.features.find((f) => f.feature_code === featureCode);
}

export const THICKNESS_OPTIONS = [8, 12, 18, 19, 25, 30, 40, 50] as const;
