export type PanelRole = 'carcass' | 'door' | 'countertop' | 'filler' | 'outsourced' | 'laminated';
export type BaseShape = 'rectangle' | 'circle' | 'arch' | 'curved_wall';
export type EdgeBandCode = 'none' | 'P' | 'A';
export type GrainDirection = 'vertical' | 'horizontal' | 'none';
export type EdgeSide = 'top' | 'bottom' | 'left' | 'right';
export type CornerPos = 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';
export type FaceSide = 'front' | 'back';
export type DrillSurface = 'front' | 'back' | 'top' | 'bottom' | 'left' | 'right';
export type BoardThicknessMm = 8 | 12 | 18 | 19 | 25 | 30 | 40 | 50;

/**
 * 桶身結合方式（出自 桶身結合方式.pdf K1~K4）
 * K1: KD + 木榫
 * K2: 螺絲 + 木榫
 * K3: 快速結合螺絲 + 木榫
 * K4: 純木榫 (EQ 等分)
 */
export type CarcassJointMethod = 'K1' | 'K2' | 'K3' | 'K4';

/**
 * 鉸鍊品牌孔距與有束/無束規格（出自 鉸鍊概述.pdf）
 */
export type HingeBrandSystem = 'BLUM_45' | 'GRASS_52';
export type HingeDowelOption = 'doweled_10' | 'screw_3' | 'cup_only_35';
export type DoorOverlayType = 'full_overlay_6fen' | 'half_overlay_3fen' | 'inset';
export type DoorStyle = 'solid' | 'alu_glass';
export type DoorHandleType = 'none' | 'bevel_top_zd' | 'bevel_bottom_zd' | 'j_handle_zd';
export type CarcassAssemblyMode = 'side_bound' | 'top_bottom_overlay';
export type CornerJointMode = 'side_over' | 'horiz_over';

export interface CabinetCornerJoints {
  topLeft: CornerJointMode;
  topRight: CornerJointMode;
  bottomLeft: CornerJointMode;
  bottomRight: CornerJointMode;
}
export type BackPanelMode = 'grooved_8mm' | 'thick_flush' | 'none';
export type CabinetShape = 'standard' | 'l_corner' | 'diagonal_corner';
export type CabinetZoneType = 'doors' | 'drawers' | 'open';
export type ZonePinRowMode = 'per_shelf' | 'zone_fill' | 'none';
export type ProduceScope = 'all' | 'doors_drawers_only' | 'carcass_only' | 'custom';
export type ProductionLineCode =
  | 'W8_E4Nesting01'
  | 'W8_E4電子鋸01'
  | 'E3電子鋸02'
  | '手工電子鋸02'
  | '貼合電子鋸03';

export interface CabinetZoneBay {
  id: string;
  /** 子格型態：門片區 | 抽屜 | 開放格 */
  type?: CabinetZoneType;
  doorCount?: 1 | 2;
  doorStyle?: DoorStyle;
  /** 單門開門方向（鉸鍊位置：'left' 左開 | 'right' 右開） */
  doorHingeSide?: 'left' | 'right';
  drawerCount?: 1 | 2 | 3;
  /** 活動層板（活隔）數量 */
  shelfCount: number;
  /** 固定隔板（固隔）數量 */
  fixedShelfCount?: number;
  /** 分區排孔模式：依活隔三聯孔 ('per_shelf') | 分區通排孔 ('zone_fill') | 不開排孔 ('none') */
  pinRowMode?: ZonePinRowMode;
  pinTopOffsetMm?: number;
  pinBottomOffsetMm?: number;
  pinPitchMm?: number;
  pinMidThresholdMm?: number;
  pinMinPairGapMm?: number;
  pinRowCount?: number;
  pinFrontOffsetMm?: number;
  pinRearOffsetMm?: number;
}

export interface CabinetZone {
  id: string;
  type: CabinetZoneType;
  /** 分區淨高 (mm)，設為 'auto' 時自動填滿剩餘空間 */
  heightMm: number | 'auto';
  doorCount: 1 | 2;
  doorStyle: DoorStyle;
  drawerCount: 1 | 2 | 3;
  /** 活動層板（活隔）數量 */
  shelfCount: number;
  /** 固定隔板（固隔）數量 */
  fixedShelfCount?: number;
  /** 垂直中立板數量（將該分區水平切分為 N+1 格） */
  verticalDividerCount?: number;
  /** 中立板 KD 偏心輪朝向（預設 'right' 對應「中立板KD右」） */
  dividerCamSide?: 'left' | 'right';
  /** 中立板切分之各左右子格獨立設定（門片/開放、活隔、固隔、排孔規則） */
  bays?: CabinetZoneBay[];
  /** 分區排孔模式：依活隔三聯孔 ('per_shelf') | 分區通排孔 ('zone_fill') | 不開排孔 ('none') */
  pinRowMode?: ZonePinRowMode;
  /** 分區通排孔：上方第一孔距空間上緣 (mm，預設 64) */
  pinTopOffsetMm?: number;
  /** 分區通排孔：下方第一孔距空間下緣 (mm，預設 64) */
  pinBottomOffsetMm?: number;
  /** 分區通排孔：往中心方向步進間距 (mm，預設 32) */
  pinPitchMm?: number;
  /** 分區通排孔：最中間兩孔間距不足此值時取中心加開一孔 (mm，預設 64) */
  pinMidThresholdMm?: number;
  /** 分區通排孔：新增兩孔距離小於此值時取消該兩孔改於中心開一孔 (mm，預設 32) */
  pinMinPairGapMm?: number;
  /** 分區通排孔：排數（>=1，預設 2；3 排以上於前後排之間等分） */
  pinRowCount?: number;
  /** 分區通排孔：前排距前緣 (mm，預設 37) */
  pinFrontOffsetMm?: number;
  /** 分區通排孔：後排距後緣 (mm，預設 37) */
  pinRearOffsetMm?: number;
}

export type DoorDrillPreset =
  | 'platform_78_78'   // a. 平台門板: 上78 / 下78
  | 'sink_238_78'      // b. 水槽櫃門板: 上238 / 下78
  | 'wall_78_78'       // c. 吊(上)櫃門板: 上78 / 下78
  | 'hood_78_150';     // d. 吊(上)櫃門板-油機: 上78 / 下150

export type HardwareGroupKind =
  | 'joint_k1_horiz'      // K1 橫板端 (KD Ø15立鑽+Ø8側鑽 + 木榫Ø8側鑽)
  | 'joint_k1_side'       // K1 側板面 (KD Ø5立鑽 + 木榫Ø8立鑽)
  | 'joint_k2_horiz'      // K2 橫板端 (螺絲Ø3側鑽 + 木榫Ø8側鑽)
  | 'joint_k2_side'       // K2 側板面 (螺絲Ø3穿透 + 木榫Ø8立鑽)
  | 'joint_k3_horiz'      // K3 橫板端 (快結Ø8×D32側鑽 + 木榫Ø8側鑽)
  | 'joint_k3_side'       // K3 側板面 (快結Ø8×D14立鑽 + 木榫Ø8立鑽)
  | 'joint_k4_horiz'      // K4 橫板端 (純木榫Ø8×D20側鑽 EQ)
  | 'joint_k4_side'       // K4 側板面 (純木榫Ø8×D14立鑽 EQ)
  | 'hinge_cup'           // 門板 35mm 鉸鍊孔組 (Ø35杯孔 + 兩側小孔)
  | 'shelf_pin_row'       // 側板活動層板隔板粒排孔 (Ø5×D12, 32mm間距)
  | 'shelf_pin_zone'      // 分區通排孔 (Ø5×D12, 上下首孔64mm, 32mm步進, 中間補孔)
  | 'fixed_shelf_connector' // 固隔器 (Ø20×D13.5, 端距 9.7mm, 前後 36mm)
  | 'custom_hole';        // 自由單孔 (任一六面自訂位置與孔徑/孔深)

export interface HardwarePlacementGroup {
  id: string;
  kind: HardwareGroupKind;
  label: string;
  /** 關聯邊緣或基準邊 ('top' | 'bottom' | 'left' | 'right') */
  edge: EdgeSide;
  /** 操作面 ('front' | 'back') */
  face: FaceSide;
  params: Record<string, number>;
}

/**
 * 展開後的單一六面鑽 CNC 實體鑽孔指令
 */
export interface ExpandedDrillHole {
  id: string;
  groupId: string;
  groupLabel: string;
  roleLabel: string;
  surface: DrillSurface;
  x: number;
  y: number;
  zOffset: number;
  diameter: number;
  depth: number;
  isThrough: boolean;
  colorHex: string;
}

export interface PanelFeatureTarget {
  edge?: EdgeSide;
  corner?: CornerPos;
  face?: FaceSide;
}

export interface PanelFeature {
  id: string;
  feature_code: string;
  target: PanelFeatureTarget;
  params: Record<string, number>;
  /** 切口處封邊規格：不封 ('none') | 封P ('P') | 封A ('A') */
  cut_banding?: EdgeBandCode;
  /** 是否要求內轉角修清直角（如 P.1 活隔 L 切角標註「直角」） */
  sharp_inner_corner?: boolean;
}

export interface CutDimensionsSpec {
  /** 順紋方向開料下刀尺寸 (mm) */
  grain_length: number;
  /** 逆紋方向開料下刀尺寸 (mm) */
  cross_width: number;
  /** 是否觸發《提出加大方案》最小加工尺寸加大（觸發時備註自動加註 ▆剖再封） */
  is_oversized: boolean;
  /** 加大原因說明（供開料 CSV 匯出檢視） */
  oversize_reason?: string;
}

export interface PanelRecipe {
  part_id: string;
  part_name: string;
  part_role: PanelRole;
  /** 是否實際投產開料（false = 幽靈參照件：僅在 3D 畫面半透明線框顯示，不進明細/材數/開料/CNC） */
  is_produce?: boolean;
  /** 同規格板件數量（預設 1） */
  quantity?: number;
  material_code: string;
  base_shape: BaseShape;
  dimensions: {
    length: number; // 成品高/長 (mm) — local Y axis in 2D panel plane
    width: number;  // 成品寬/深 (mm) — local X axis in 2D panel plane
    thickness: number; // 成品厚度 (mm) — local Z axis
  };
  /** 後端開料實際下刀尺寸（含封邊扣尺與加大方案） */
  cut_dimensions?: CutDimensionsSpec;
  /** 門片樣式：一般系統板 / 鋁框玻璃門 */
  door_style?: DoorStyle;
  /** 是否具斜型把手（表單板料名方框右下角顯示實心黑三角 ◣） */
  is_bevel_handle?: boolean;
  /** 是否為有造型門板/構件（決定門板分流至《造型門板單》與表單「造型=是」欄） */
  has_shaping?: boolean;
  /** 覆寫表單「鉸鍊」欄顯示 */
  has_hinge?: boolean;
  /** 覆寫表單「鑽孔」欄顯示 */
  has_drilling?: boolean;
  /** 表單「洗溝」欄代碼（如 '8' 代表 8mm 背板槽、'108' 代表抽底槽、'' 為無） */
  groove_code?: string;
  /** 背溝 / 抽底槽自訂幾何參數（未設定時依板件預設） */
  groove_spec?: {
    edge?: EdgeSide;
    face?: 'front' | 'back';
    offset_from_edge?: number;
    groove_width?: number;
    groove_depth?: number;
  };
  /** 使用者手動移除自動背溝後不再自動補回，直到重設背板模式 */
  disable_auto_groove?: boolean;
  /** 是否為櫃內垂直分隔板（觸發加大方案：分隔板高+70） */
  is_divider?: boolean;
  /** 是否為斜背收口加工件（觸發加大方案：另一向<100加大到120） */
  is_slanted_apron?: boolean;
  /** 特殊條料/免觸發剖再封標記（如委外格柵細條） */
  skip_oversize_mark?: boolean;
  /** 綁定之施工附圖編號（如 '如圖1' ~ '如圖6'） */
  drawing_ref?: string;
  /** 是否在《櫃體明細》以外排除進入門板單（例如格柵門附屬細料/條料僅留在明細或隨主門走） */
  exclude_from_door_sheet?: boolean;
  /** 是否由單板模式手動拖曳或輸入覆寫了單板尺寸 */
  custom_dimensions?: boolean;
  custom_thickness?: boolean;
  /** 是否由單板模式個別覆寫了板材花色（true = 不隨全櫃/全案批次設色連動） */
  custom_material?: boolean;
  /** 單板於 3D 世界座標的手動微調位置偏移量 [dx, dy, dz] (mm，隨專案檔同步保存) */
  position_offset_mm?: [number, number, number];
  grain: GrainDirection;
  pattern_match?: {
    enabled: boolean;
    group_id?: string;
    sequence?: number;
  };
  edge_banding: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    codes?: Record<EdgeSide, EdgeBandCode>;
    post_milling_banding?: boolean;
  };
  /** 圓弧壁板（外購木作彎曲件，如 P.5 R100/R82）專屬規格 */
  curved_wall_spec?: {
    wing_a: number;      // A 邊寬 (如 150mm)
    wing_b: number;      // B 邊深 (如 306mm)
    outer_radius: number; // 外弧 R (如 100mm)
  };
  /** 是否在施工圖加註「▲ 請全包，謝謝。」 */
  full_wrap_notice?: boolean;
  lamination?: {
    is_laminated: boolean;
    face_thickness: number;
    face_deduction: number;
    cut_allowance?: number;
    core_source: 'offcut_fill' | 'cut_sheet';
  };
  features: PanelFeature[];
  /** 板件上的結合五金與鑽孔群組（可由使用者新增、移動位置與修改加工孔徑/深度） */
  hardware_groups?: HardwarePlacementGroup[];
  remarks?: {
    auto_remark?: string;
    manual_override_remark?: string;
  };
}

export interface UiParamSpec {
  key: string;
  label: string;
  default: number;
  min?: number;
  max?: number;
}

export interface ConstraintSpec {
  rule: string;
  message: string;
}

export type PricingSpec =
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

export interface MachiningFeatureDef {
  feature_code: string;
  name: string;
  category: 'edge_profile_3d' | 'contour_2d' | 'cutout_2d' | 'base_shape';
  supported_thickness: number[];
  geometry_spec?: {
    mode: 'full_edge' | 'offset_from_start';
    profile_points_mm: number[][];
  };
  ui_params?: UiParamSpec[];
  constraints: ConstraintSpec[];
  pricing: PricingSpec;
}

export interface MachiningCatalog {
  catalog_version: string;
  description: string;
  features: MachiningFeatureDef[];
}

export interface DrcViolation {
  featureId?: string;
  featureCode: string;
  severity: 'error' | 'warning';
  message: string;
  field?: string;
}

export interface PricingLineItem {
  label: string;
  mode: string;
  formula: string;
  amount: number;
}

export interface PricingBreakdown {
  cai: number;
  items: PricingLineItem[];
  totalMachiningPrice: number;
}

export type CabinetPreset =
  | 'base_double_door'
  | 'tall_wardrobe'
  | 'tall_multi_zone'
  | 'open_shelf'
  | 'countertop_island'
  | 'l_corner_cabinet'
  | 'diagonal_corner_cabinet';

export interface CabinetExtensions {
  leftSideBottom?: number;
  rightSideBottom?: number;
  leftSideRear?: number;
  rightSideRear?: number;
  topLeft?: number;
  topRight?: number;
  topRear?: number;
  bottomLeft?: number;
  bottomRight?: number;
  bottomRear?: number;
  topFrontRecess?: number;
  bottomFrontRecess?: number;
  doorBottomExtend?: number;
}

export type AuxiliaryPanelPreset =
  | 'front_apron_vertical'
  | 'front_rail_flat'
  | 'rear_rail'
  | 'plinth_front'
  | 'filler_front'
  | 'custom';

export type AuxiliaryPanelOrientation = 'front_vertical' | 'horizontal' | 'side_vertical';
export type AuxiliarySizeMode = 'inner_w' | 'full_w' | 'fixed';
export type AuxiliaryYRef = 'below_top' | 'above_bottom' | 'floor' | 'center';
export type AuxiliaryZRef = 'flush_front' | 'door_front' | 'recess_40' | 'flush_back';

export interface AuxiliaryPanelSpec {
  id: string;
  preset: AuxiliaryPanelPreset;
  partName: string;
  partRole: PanelRole;
  orientation: AuxiliaryPanelOrientation;
  widthMode: AuxiliarySizeMode;
  widthMm: number;
  lengthMm: number;
  thicknessMm?: BoardThicknessMm;
  materialSource?: 'carcass' | 'door';
  edgeBandingMode?: '2P' | '4P' | '4A' | 'none';
  yRef: AuxiliaryYRef;
  zRef: AuxiliaryZRef;
  offsetMm?: [number, number, number];
  /** 若設為 true 且寬度為 inner_w，自動於兩端加 K1~K4 結合孔並於左右側板補上對位孔 */
  joinToSides?: boolean;
  /** 結合 KD 偏心輪朝向（預設 'inner' 朝櫃內隱藏 / 'outer' 朝外） */
  camFace?: 'inner' | 'outer';
}

export interface JointHoleSpec {
  /** 前緣首孔距邊 (mm，預設 37) */
  frontOffsetMm?: number;
  /** 後緣對稱距邊 (mm，預設 37) */
  rearOffsetMm?: number;
  /** KD 與木榫間距 (mm，預設 32) */
  dowelSpacingMm?: number;
  /** KD Ø15 偏心輪中心距端面 (mm，預設 32) */
  camBacksetMm?: number;
}

export interface CabinetConfig {
  preset: CabinetPreset;
  /** 櫃體幾何型態：標準直櫃 / L型轉角櫃 / 五角斜角櫃 */
  cabinetShape: CabinetShape;
  /** 桶身組裝結構：側蓋頂底 ('side_bound') | 頂底蓋側 ('top_bottom_overlay') */
  assemblyMode?: CarcassAssemblyMode;
  /** 四角落個別蓋法設定（左上/右上/左下/右下，若設定則優先於 assemblyMode） */
  cornerJoints?: CabinetCornerJoints;
  /** 是否為壁掛吊櫃（自動配梅花釘+飾蓋×2，預設無踢腳） */
  isWallHung?: boolean;
  /** 背板模式：8mm嵌溝背板 | 18/19T厚背板(背後不留) | 無背板 */
  backPanelMode?: BackPanelMode;
  /** 頂板獨立板厚覆寫（例如 19mm 櫃身搭配 40mm 貼合上蓋頂板） */
  topThicknessOverrideMm?: BoardThicknessMm;
  /** 固定隔板（固隔）數量 */
  fixedShelfCount?: number;
  /** 單板延伸凸出與前後退縮設定 (mm) */
  extensions?: CabinetExtensions;
  /** 門板/抽頭造型把手型式（決定是否加 ◣、自動避讓鉸鍊並分流至《造型門板單》） */
  doorHandleType?: DoorHandleType;
  /** 櫃體投產範圍遮罩（取代 RW_Virtual001：可僅投產門片與抽頭，桶身維持幽靈線框供對圖與算尺寸） */
  produceScope?: ProduceScope;
  /** 超寬高重門頂部雙鉸鍊補強 */
  heavyDoorDoubleTopHinge?: boolean;
  /** 垂直分區堆疊（由下到上；若有設定則取代單一門/抽配置） */
  zones?: CabinetZone[];
  /** 轉角櫃翼深 (mm) */
  armDepthMm: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  carcassThicknessMm: 18 | 19 | 25;
  doorThicknessMm: 18 | 19 | 25 | 30 | 40 | 50;
  doorCount: 0 | 1 | 2;
  /** 抽屜組數 (0 ~ 3) */
  drawerCount: number;
  /** 門片樣式：一般系統板 / 鋁框玻璃門 */
  doorStyle: DoorStyle;
  shelfCount: number;
  hasBackPanel: boolean;
  /** 背板厚度 (mm)：預設嵌溝 8mm、厚背板依櫃身厚 (可自訂 8 / 12 / 18 / 19) */
  backPanelThicknessMm?: 8 | 12 | 18 | 19;
  /** 背板離櫃體後緣距離 (mm)：嵌溝預設 18mm、齊後厚背板預設 0mm */
  backPanelRearOffsetMm?: number;
  hasCountertop: boolean;
  countertopThicknessMm: 18 | 19 | 25 | 30 | 40 | 50;
  countertopOverhangMm: number;
  plinthHeightMm: number;
  /** 是否將前踢腳板直接包含在此櫃拆單內（實單常獨立歸入各式板料，預設單櫃開啟、訂單可關） */
  includePlinthInCabinet?: boolean;
  carcassMaterialCode: string;
  doorMaterialCode: string;
  patternMatchDoors: boolean;
  /** 桶身結合工法 K1 ~ K4 */
  jointMethod: CarcassJointMethod;
  /** 整櫃結合孔距標準（前/後緣距、KD木榫間距、偏心輪距端，預設 37/37/32/32） */
  jointHoleSpec?: JointHoleSpec;
  /** 側蓋底時底板 KD 偏心輪朝下隱藏（開門不外露大孔） */
  hideBottomCamDown?: boolean;
  /** 鉸鍊品牌系統 (BLUM 45mm / GRASS 52mm) */
  hingeBrand: HingeBrandSystem;
  /** 鉸鍊兩側小孔規格 (有束 Ø10 / 無束 Ø3 / 35單孔) */
  hingeDowel: HingeDowelOption;
  /** 門板離緣型態：6分(全蓋) / 3分(半蓋) / 入柱(內嵌) */
  doorOverlay: DoorOverlayType;
  /** 門板鑽孔位置預設模板 (a/b/c/d) */
  doorDrillPreset: DoorDrillPreset;
  /** 整櫃連動：前緣免把手橫貫凹槽 (19×61mm，自動於左右側板切槽) */
  golaCutoutEnabled?: boolean;
  /** 免把手橫槽距櫃身頂高度 (mm) */
  golaOffsetFromTopMm?: number;
  /** 外購附掛件：是否在櫃側加掛 L 型圓弧收邊壁板 (如圖5 R100/R82) */
  hasCurvedWallPanel?: boolean;
  /** 從預設拆單清單排除之板件 ID（如 '05-PL' 前踢腳板、'04-RL1' 背拉橫板等） */
  excludedPartIds?: string[];
  /** 使用者新增之參數化附加板件（支援寬度連動、位置錨點與 3D 拖曳微調） */
  auxiliaryPanels?: AuxiliaryPanelSpec[];
}

export interface CabinetPanelNode {
  unitId?: string;
  unitTitle?: string;
  recipe: PanelRecipe;
  label: string;
  /** Center position of the panel in cabinet world space (mm), Y-up */
  positionMm: [number, number, number];
  /** Euler XYZ rotation in radians to orient panel local (width=X, length=Y, thickness=Z) into cabinet space */
  rotationRad: [number, number, number];
}

export interface MaterialSpec {
  code: string;
  name: string;
  /** 表面壓紋代號（如 ST9, ST10, ST40，供補土筆與 KD 孔蓋料號串接） */
  textureCode?: string;
  /** 此花色標準單板實厚（如 AR1386ST40 為 19mm，一般為 18mm） */
  defaultThicknessMm: 18 | 19;
  colorHex: string;
  grainColorHex: string;
  hasGrain: boolean;
  imageUrl?: string;
  supportedThicknesses?: number[];
}

export interface AccessoryBomLine {
  code: string;
  name: string;
  baseQty: number;
  spareQty: number;
  totalQty: number;
  displayFormula: string;
  remark?: string;
}

export interface OutsourcedBomLine {
  code: string;
  name: string;
  qty: number;
  vendor: string;
  remark: string;
  drawingRef?: string;
}

// ============================================================================
// 多櫃工作單（WorkOrder）與虛擬容器模型
// ============================================================================

export type OrderUnitKind =
  | 'parametric_cabinet' // 3D 參數化標準櫃（基本櫃 / 高櫃 / 吊櫃）
  | 'loose_panels'       // 各式板料（W888 x D888 x H888）
  | 'design_assembly'    // 設計櫃體（電視牆美背 / 骨料 / 燈板 / 開放厚層板）
  | 'door_assembly'      // 門板組件（單出門片）
  | 'hardware_bundle'    // 五金配件（19_五金配件 W888 x D888 x H100）
  | 'outsourced_bundle'; // 訂購單項目（20_訂購單項目 W888 x D888 x H100）

export interface WorkOrderHeader {
  orderId: string;
  projectName: string;
  contactPhone: string;
  splitterStaff: string;
  customerName: string;
  orderType: string;
  defaultDoorMaterial: string;
  /** 全案預設門板/檯面花色代號（Tier 1 繼承來源） */
  doorMaterialCode?: string;
  dueDate: string;
  defaultCarcassMaterial: string;
  /** 全案預設桶身花色代號（Tier 1 繼承來源） */
  carcassMaterialCode?: string;
  shipmentStage: string;
  defaultJointMethod: CarcassJointMethod;
  deliveryAddress: string;
  deliveryContact: string;
  deliveryPhone: string;
  orderRemark: string;
}

export interface OrderUnit {
  id: string;
  /** 2碼櫃號，如 '01', '02', ..., '20' */
  unitIndex: string;
  /** 櫃體標題名稱，如 '基本櫃', '各式板料', '高櫃', '吊櫃', '設計櫃體' */
  title: string;
  kind: OrderUnitKind;
  /** 組立單顯示之外觀尺寸 W × D × H 與台數 */
  widthMm: number;
  depthMm: number;
  heightMm: number;
  unitQty: number;
  unitRemark?: string;
  /** Tier 2 全櫃是否已個別調整過板色（供全案批次套用選擇保留已調櫃體） */
  customMaterial?: boolean;
  /** 非標準容器之全櫃預設桶身/門板花色 */
  carcassMaterialCode?: string;
  doorMaterialCode?: string;
  /** 若 kind === 'parametric_cabinet'，儲存其 3D 櫃體參數與單板覆寫 */
  cabinetConfig?: CabinetConfig;
  panelOverrides?: Record<string, PanelRecipe>;
  /**
   * 若為非標準容器（各式板料 / 設計櫃體 / 門板組件），或審單鎖定之精確拆單板件清單，
   * 直接持有 PanelRecipe[]（仍可單片點入 3D / 2D 施工圖編輯加工特徵）
   */
  directPanels?: PanelRecipe[];
  /** 掛載於此櫃或 19_五金配件 容器之手動增減五金項目 */
  extraAccessories?: AccessoryBomLine[];
  /** 掛載於此櫃或 20_訂購單項目 容器之外購訂製品 */
  outsourcedItems?: OutsourcedBomLine[];
}

export interface WorkOrder {
  header: WorkOrderHeader;
  units: OrderUnit[];
  /** 若提供覆寫之零配件總表（審單員於 19_五金配件 微調後），優先以此為準，否則自動推算合併 */
  accessoriesOverride?: AccessoryBomLine[];
}
