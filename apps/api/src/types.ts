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

export interface MachiningUiParamSpec {
  key: string;
  label: string;
  default: number;
  min?: number;
  max?: number;
}

export interface MachiningConstraintSpec {
  rule: string;
  message: string;
}

export type MachiningPricingSpec =
  | {
      mode: 'per_cai';
      unit_price: number;
      min_cai: number;
    }
  | {
      mode: 'per_unit';
      unit_price: number;
      min_cai?: number;
    }
  | {
      mode: 'matrix_lookup';
      tiers: Array<{
        min_size: number;
        max_size: number;
        prices_by_thickness: Record<string, number>;
      }>;
    };

export interface MachiningFeatureConfig {
  feature_code: string;
  name: string;
  category: 'edge_profile_3d' | 'contour_2d' | 'cutout_2d' | 'base_shape';
  supported_thickness: number[];
  geometry_spec?: {
    mode: 'full_edge' | 'offset_from_start';
    profile_points_mm: number[][];
  };
  ui_params?: MachiningUiParamSpec[];
  constraints: MachiningConstraintSpec[];
  pricing: MachiningPricingSpec;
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
  features: MachiningFeatureConfig[];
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
