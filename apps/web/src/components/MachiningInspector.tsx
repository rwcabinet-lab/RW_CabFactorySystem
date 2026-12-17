import React, { useState } from 'react';
import {
  Code2,
  Copy,
  DollarSign,
  Drill,
  Plus,
  Settings2,
  Trash2,
  Wrench,
} from 'lucide-react';
import { MACHINING_CATALOG, THICKNESS_OPTIONS, getFeatureDef } from '../core/catalog';
import { resolvePanelGrooveSpec } from '../geometry/panelGeometry';
import {
  computeStepTangentRadiusMm,
  resolveRectHoleBounds,
} from '../core/drc';
import {
  HARDWARE_KIND_META,
  type HardwareQuickPresetId,
  applyHardwareQuickPreset,
  createDefaultHardwareGroup,
  expandHardwareHoles,
  formatDoorHingeRemark,
} from '../core/hardware';
import { calculatePanelPricing } from '../core/pricing';
import type {
  BaseShape,
  CornerPos,
  EdgeBandCode,
  EdgeSide,
  FaceSide,
  HardwareGroupKind,
  HardwarePlacementGroup,
  PanelFeature,
  PanelRecipe,
} from '../core/types';
import { MaterialPicker } from './MaterialPicker';
import type { HotspotSelection, MachiningHighlightTarget } from './Viewport3D';
import { EnterCommitInput } from './EnterCommitInput';

interface MachiningInspectorProps {
  recipe: PanelRecipe;
  hotspot: HotspotSelection;
  onSelectHotspot: (hs: HotspotSelection) => void;
  onUpdateRecipe: (next: PanelRecipe) => void;
  cabinetDefaultMaterialCode?: string;
  highlightTarget?: MachiningHighlightTarget;
  onSelectHighlight?: (target: MachiningHighlightTarget) => void;
  isAuxiliary?: boolean;
  hasAuxiliaryOffset?: boolean;
  isRemovable?: boolean;
  onResetAuxiliaryOffset?: () => void;
  onDuplicateAuxiliary?: () => void;
  onRemoveFromCabinet?: () => void;
}

const EDGE_LABELS: Record<EdgeSide, string> = {
  top: '上邊 (Top)',
  bottom: '下邊 (Bottom)',
  left: '左邊 (Left)',
  right: '右邊 (Right)',
};

const CORNER_LABELS: Record<CornerPos, string> = {
  top_left: '左上角',
  top_right: '右上角',
  bottom_left: '左下角',
  bottom_right: '右下角',
};

type InspectorTab = 'hardware' | 'machining' | 'drilling_table';

const SAVED_DEFAULTS_KEY = 'rw_machining_feature_defaults_v1';

function loadSavedFeatureDefaults(): Record<string, Record<string, number>> {
  try {
    const raw = window.localStorage.getItem(SAVED_DEFAULTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Record<string, number>>) : {};
  } catch {
    return {};
  }
}

function classifyCatalogGroup(featureCode: string, name: string): 'handle' | 'groove' | 'shape' {
  if (name.includes('把手') || featureCode.includes('HANDLE') || featureCode.includes('BEVEL')) {
    return 'handle';
  }
  if (featureCode === 'FACE_GROOVE_LINEAR' || featureCode === 'EDGE_NOTCH_RECT' || name.includes('溝') || name.includes('槽')) {
    return 'groove';
  }
  return 'shape';
}

export const MachiningInspector: React.FC<MachiningInspectorProps> = ({
  recipe,
  hotspot,
  onSelectHotspot,
  onUpdateRecipe,
  cabinetDefaultMaterialCode,
  highlightTarget = null,
  onSelectHighlight,
  isAuxiliary = false,
  hasAuxiliaryOffset = false,
  isRemovable = false,
  onResetAuxiliaryOffset,
  onDuplicateAuxiliary,
  onRemoveFromCabinet,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('machining');
  const [allowSizingEdit, setAllowSizingEdit] = useState<boolean>(true);
  const [addKind, setAddKind] = useState<HardwareGroupKind>(
    recipe.part_role === 'door' ? 'hinge_cup' : 'joint_k1_horiz',
  );
  const [savedDefaults, setSavedDefaults] = useState<Record<string, Record<string, number>>>(() =>
    loadSavedFeatureDefaults(),
  );
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);
  const [selectedCatalogCode, setSelectedCatalogCode] = useState<string>('FACE_GROOVE_LINEAR');
  const [draggingFeatureId, setDraggingFeatureId] = useState<string | null>(null);
  const [dragOverFeatureId, setDragOverFeatureId] = useState<string | null>(null);
  const [draggingHardwareId, setDraggingHardwareId] = useState<string | null>(null);
  const [dragOverHardwareId, setDragOverHardwareId] = useState<string | null>(null);
  const [collapsedHardwareIds, setCollapsedHardwareIds] = useState<Record<string, boolean>>({});
  const [collapsedFeatureIds, setCollapsedFeatureIds] = useState<Record<string, boolean>>({});

  const toggleHardwareCollapse = (id: string) =>
    setCollapsedHardwareIds((prev) => ({ ...prev, [id]: !prev[id] }));
  const toggleFeatureCollapse = (id: string) =>
    setCollapsedFeatureIds((prev) => ({ ...prev, [id]: !prev[id] }));

  const reorderHardwareGroups = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const base = [
      ...hardwareGroups.filter((g) => !g.id.startsWith('mate-')),
      ...hardwareGroups.filter((g) => g.id.startsWith('mate-')),
    ];
    const fromIdx = base.findIndex((g) => g.id === fromId);
    const toIdx = base.findIndex((g) => g.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...base];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    commitRecipeWithAutoRemark({ ...recipe, hardware_groups: next });
  };

  const reorderFeatures = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const fromIdx = recipe.features.findIndex((f) => f.id === fromId);
    const toIdx = recipe.features.findIndex((f) => f.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...recipe.features];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    commitRecipeWithAutoRemark({ ...recipe, features: next });
  };

  const saveDefaultParams = (key: string, params: Record<string, number>, noticeId: string) => {
    const next = { ...savedDefaults, [key]: { ...params } };
    setSavedDefaults(next);
    try {
      window.localStorage.setItem(SAVED_DEFAULTS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota/sandbox errors
    }
    setSavedNoticeId(noticeId);
    window.setTimeout(() => {
      setSavedNoticeId((cur) => (cur === noticeId ? null : cur));
    }, 1500);
  };

  const pricing = calculatePanelPricing(recipe);
  const hardwareGroups = recipe.hardware_groups ?? [];
  const expandedHoles = expandHardwareHoles(recipe);

  const commitRecipeWithAutoRemark = (next: PanelRecipe) => {
    if (next.part_role === 'door') {
      next = {
        ...next,
        remarks: {
          ...next.remarks,
          auto_remark: `${formatDoorHingeRemark(next)}${
            next.pattern_match?.enabled
              ? `；對花群組 ${next.pattern_match.group_id} #${next.pattern_match.sequence}`
              : ''
          }`,
        },
      };
    }
    onUpdateRecipe(next);
  };

  const handleAddHardwareGroup = (kind: HardwareGroupKind) => {
    const targetEdge = hotspot.edge ?? 'left';
    const baseGrp = createDefaultHardwareGroup(kind, recipe, targetEdge);
    const savedHw = savedDefaults[`HW_${kind}`];
    const newGrp = savedHw
      ? { ...baseGrp, params: { ...baseGrp.params, ...savedHw } }
      : baseGrp;
    commitRecipeWithAutoRemark({
      ...recipe,
      hardware_groups: [...hardwareGroups, newGrp],
    });
  };

  const handleUpdateHardwareGroup = (
    groupId: string,
    patch: Partial<HardwarePlacementGroup>,
  ) => {
    const nextGroups = hardwareGroups.map((g) => {
      if (g.id !== groupId) return g;
      const merged = { ...g, ...patch };
      if (merged.kind === 'hinge_cup') {
        const anchor = (merged.params.hinge_anchor ?? 1) === 1 ? '↓' : '↑';
        const off = merged.params.hinge_offset_from_end ?? 78;
        merged.label = `${anchor}${off}mm 鉸鍊`;
      }
      return merged;
    });
    commitRecipeWithAutoRemark({
      ...recipe,
      hardware_groups: nextGroups,
    });
  };

  const handleUpdateHardwareParam = (groupId: string, key: string, value: number) => {
    const grp = hardwareGroups.find((g) => g.id === groupId);
    if (!grp) return;
    handleUpdateHardwareGroup(groupId, {
      params: { ...grp.params, [key]: value },
    });
  };

  const handleRemoveHardwareGroup = (groupId: string) => {
    commitRecipeWithAutoRemark({
      ...recipe,
      hardware_groups: hardwareGroups.filter((g) => g.id !== groupId),
    });
  };

  const addFeature = (featureCode: string) => {
    const def = getFeatureDef(featureCode);
    if (!def) return;

    const saved = savedDefaults[featureCode];
    const defaultParams: Record<string, number> = {};
    for (const p of def.ui_params ?? []) {
      if (saved && saved[p.key] !== undefined) {
        defaultParams[p.key] = saved[p.key];
      } else if (p.key === 'cx') {
        defaultParams.cx = Math.round(recipe.dimensions.width / 2);
      } else if (p.key === 'cy') {
        defaultParams.cy = Math.round(recipe.dimensions.length / 2);
      } else {
        defaultParams[p.key] = p.default;
      }
    }

    const target =
      featureCode === 'FACE_GROOVE_LINEAR'
        ? { edge: hotspot.edge ?? 'bottom', face: hotspot.face ?? ('front' as const) }
        : def.category === 'edge_profile_3d'
          ? { edge: hotspot.edge ?? 'right' }
          : def.category === 'contour_2d'
            ? { corner: hotspot.corner ?? 'top_right' }
            : { face: 'front' as const };

    const defaultCutBand: EdgeBandCode =
      featureCode === 'EDGE_NOTCH_RECT'
        ? 'none'
        : featureCode === 'EDGE_STEP_TANGENT_R'
          ? 'A'
          : 'P';

    const newFeature: PanelFeature = {
      id: `${featureCode}-${Date.now().toString(36)}`,
      feature_code: featureCode,
      target,
      params: defaultParams,
      cut_banding: defaultCutBand,
      sharp_inner_corner: featureCode === 'CORNER_NOTCH_RECT' ? true : undefined,
    };

    const autoPostBanding =
      recipe.dimensions.thickness >= 30 &&
      (featureCode === 'CORNER_RADIUS' ||
        featureCode === 'CORNER_NOTCH_RECT' ||
        featureCode === 'EDGE_STEP_TANGENT_R')
        ? true
        : recipe.edge_banding.post_milling_banding;

    onUpdateRecipe({
      ...recipe,
      edge_banding: {
        ...recipe.edge_banding,
        post_milling_banding: autoPostBanding,
      },
      features: [...recipe.features, newFeature],
    });
  };

  const updateFeaturePatch = (featureId: string, patch: Partial<PanelFeature>) => {
    onUpdateRecipe({
      ...recipe,
      features: recipe.features.map((f) => (f.id === featureId ? { ...f, ...patch } : f)),
    });
  };

  const duplicateSlotOnSameEdge = (feat: PanelFeature) => {
    const step = (feat.params.slot_span ?? 61) + 128;
    const copy: PanelFeature = {
      ...feat,
      id: `${feat.feature_code}-${Date.now().toString(36)}`,
      params: {
        ...feat.params,
        offset_start: Math.min(
          recipe.dimensions.length - (feat.params.slot_span ?? 61),
          (feat.params.offset_start ?? 168) + step,
        ),
      },
    };
    onUpdateRecipe({
      ...recipe,
      features: [...recipe.features, copy],
    });
  };

  const updateFeatureParam = (featureId: string, key: string, value: number) => {
    onUpdateRecipe({
      ...recipe,
      features: recipe.features.map((f) => {
        if (f.id !== featureId) return f;
        const nextParams = { ...f.params, [key]: value };
        if (key === 'margin_ends') {
          delete nextParams.margin_start;
          delete nextParams.margin_end;
        }
        return { ...f, params: nextParams };
      }),
    });
  };

  const removeFeature = (featureId: string) => {
    onUpdateRecipe({
      ...recipe,
      features: recipe.features.filter((f) => f.id !== featureId),
    });
  };

  const changeBaseShape = (shape: BaseShape) => {
    const nextDims =
      shape === 'circle'
        ? {
            ...recipe.dimensions,
            length: Math.min(1200, Math.max(150, recipe.dimensions.width)),
            width: Math.min(1200, Math.max(150, recipe.dimensions.width)),
          }
        : shape === 'curved_wall'
          ? { length: recipe.dimensions.length, width: 150, thickness: 18 }
          : recipe.dimensions;
    onUpdateRecipe({
      ...recipe,
      base_shape: shape,
      part_role: shape === 'curved_wall' ? 'outsourced' : recipe.part_role,
      curved_wall_spec:
        shape === 'curved_wall'
          ? recipe.curved_wall_spec ?? { wing_a: 150, wing_b: 306, outer_radius: 100 }
          : recipe.curved_wall_spec,
      dimensions: nextDims,
    });
  };

  const grooveSpec = resolvePanelGrooveSpec(recipe);
  const updateGrooveSpec = (patch: Partial<NonNullable<PanelRecipe['groove_spec']>>) => {
    commitRecipeWithAutoRemark({
      ...recipe,
      groove_spec: {
        ...grooveSpec,
        ...patch,
      },
    });
  };

  const grooveCodeCard = recipe.groove_code ? (
    <div className="p-2.5 rounded-lg border bg-teal-950/30 border-teal-500/40 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-300 font-medium">
            溝槽加工
          </span>
          <span className="font-semibold text-slate-100">
            {recipe.groove_code === '8'
              ? '8mm 背溝'
              : recipe.groove_code === '108'
                ? '108 抽底槽'
                : `溝槽 (${recipe.groove_code})`}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="將目前數值儲存為預設值"
            onClick={() =>
              saveDefaultParams(
                `GROOVE_${recipe.groove_code}`,
                {
                  offset_from_edge: grooveSpec.offset_from_edge,
                  groove_width: grooveSpec.groove_width,
                  groove_depth: grooveSpec.groove_depth,
                },
                'groove-code',
              )
            }
            className="px-1.5 py-0.5 rounded text-[10px] border border-teal-500/40 bg-teal-500/10 text-teal-200 hover:bg-teal-500/25"
          >
            {savedNoticeId === 'groove-code' ? '已存預設' : '設為預設'}
          </button>
          <button
            type="button"
            title="移除溝槽加工"
            onClick={() =>
              commitRecipeWithAutoRemark({
                ...recipe,
                groove_code: undefined,
                groove_spec: undefined,
              })
            }
            className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-700"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-0.5">
          <span className="text-[10px] text-slate-400 block">基準邊</span>
          <select
            value={grooveSpec.edge}
            onChange={(e) => updateGrooveSpec({ edge: e.target.value as EdgeSide })}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
          >
            <option value="top">上邊 (top)</option>
            <option value="bottom">下邊 (bottom)</option>
            <option value="left">左邊 (left)</option>
            <option value="right">右邊 (right)</option>
          </select>
        </label>
        <label className="space-y-0.5">
          <span className="text-[10px] text-slate-400 block">開溝面</span>
          <select
            value={grooveSpec.face}
            onChange={(e) => updateGrooveSpec({ face: e.target.value as 'front' | 'back' })}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
          >
            <option value="front">正面 (+Z)</option>
            <option value="back">背面 (-Z)</option>
          </select>
        </label>
        <label className="space-y-0.5">
          <span className="text-[10px] text-slate-400 block">距邊距離 (mm)</span>
          <EnterCommitInput
            type="number"
            min={0}
            max={500}
            value={grooveSpec.offset_from_edge}
            onChange={(e) => updateGrooveSpec({ offset_from_edge: Math.max(0, Number(e.target.value)) })}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
          />
        </label>
        <label className="space-y-0.5">
          <span className="text-[10px] text-slate-400 block">槽寬 W (mm)</span>
          <EnterCommitInput
            type="number"
            min={3}
            max={40}
            value={grooveSpec.groove_width}
            onChange={(e) => updateGrooveSpec({ groove_width: Math.max(3, Number(e.target.value)) })}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
          />
        </label>
        <label className="space-y-0.5 col-span-2">
          <span className="text-[10px] text-slate-400 block">槽深 D (mm)</span>
          <EnterCommitInput
            type="number"
            min={1}
            max={Math.max(1, recipe.dimensions.thickness - 1)}
            step={0.5}
            value={grooveSpec.groove_depth}
            onChange={(e) => updateGrooveSpec({ groove_depth: Math.max(1, Number(e.target.value)) })}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
          />
        </label>
      </div>
    </div>
  ) : null;

  return (
    <aside className="w-[420px] shrink-0 bg-slate-900 border-l border-slate-800 flex flex-col h-full overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Wrench className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100">
              單板造型加工、五金與 DRC
            </h2>
            <p className="text-[11px] text-slate-400 font-mono truncate">
              {recipe.part_id} · {recipe.part_name} ({recipe.dimensions.length}×{recipe.dimensions.width}×{recipe.dimensions.thickness}mm)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          {(recipe.position_offset_mm || recipe.custom_dimensions || hasAuxiliaryOffset) && (
            <button
              type="button"
              onClick={() => {
                if (isAuxiliary && onResetAuxiliaryOffset) {
                  onResetAuxiliaryOffset();
                } else {
                  onUpdateRecipe({
                    ...recipe,
                    custom_dimensions: false,
                    position_offset_mm: undefined,
                  });
                }
              }}
              title="將此板件的手動位置移動與單板尺寸覆寫歸零，回復櫃體自動對位"
              className="px-2 py-1 rounded text-[11px] font-medium border bg-amber-500/15 border-amber-500/50 text-amber-200 hover:bg-amber-500/25 transition"
            >
              位置歸零
            </button>
          )}
          {isAuxiliary && onDuplicateAuxiliary && (
            <button
              type="button"
              onClick={onDuplicateAuxiliary}
              title="複製此附加板件"
              className="p-1.5 rounded text-[11px] border bg-slate-800 border-slate-700 text-slate-200 hover:border-sky-500 hover:text-sky-300 transition"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}
          {isRemovable && onRemoveFromCabinet && (
            <button
              type="button"
              onClick={onRemoveFromCabinet}
              title={isAuxiliary ? '刪除此附加板件' : '從此櫃移除此板件'}
              className="p-1.5 rounded text-[11px] border bg-rose-500/15 border-rose-500/40 text-rose-200 hover:bg-rose-500/25 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onUpdateRecipe({
                ...recipe,
                is_produce: recipe.is_produce === false ? true : false,
              })
            }
            title="切換此板件是否投入生產（非投產件顯示為 3D 幽靈參照，不進表格與 CNC 檔）"
            className={`px-2 py-1 rounded text-[11px] font-medium border shrink-0 transition ${
              recipe.is_produce === false
                ? 'bg-slate-800 border-slate-600 text-slate-300 hover:border-sky-500'
                : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/30'
            }`}
          >
            {recipe.is_produce === false ? '幽靈參照' : '投產'}
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-950/60 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab('machining')}
          className={`py-2.5 px-2 font-medium border-b-2 transition flex items-center justify-center gap-1 ${
            activeTab === 'machining'
              ? 'border-amber-400 text-amber-300 bg-amber-500/10'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          造型與溝槽 ({recipe.features.length + (recipe.groove_code ? 1 : 0)})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('hardware')}
          className={`py-2.5 px-2 font-medium border-b-2 transition flex items-center justify-center gap-1 ${
            activeTab === 'hardware'
              ? 'border-sky-400 text-sky-300 bg-sky-500/10'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Drill className="w-3.5 h-3.5" />
          結合五金 ({hardwareGroups.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('drilling_table')}
          className={`py-2.5 px-2 font-medium border-b-2 transition flex items-center justify-center gap-1 ${
            activeTab === 'drilling_table'
              ? 'border-emerald-400 text-emerald-300 bg-emerald-500/10'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          鑽孔表 ({expandedHoles.length})
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">

        {/* ==================================================================== */}
        {/* TAB 1: 結合五金與鑽孔編輯器                                           */}
        {/* ==================================================================== */}
        {activeTab === 'hardware' && (
          <div className="space-y-4">
            <section className="p-3 rounded-lg bg-slate-800/50 border border-slate-700/70 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-sky-300">
                  新增結合五金至板件
                </span>
                <label className="flex items-center gap-1.5 text-[11px] text-amber-300 cursor-pointer">
                  <EnterCommitInput
                    type="checkbox"
                    checked={allowSizingEdit}
                    onChange={(e) => setAllowSizingEdit(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <Settings2 className="w-3 h-3" />
                  <span>開放修改加工孔徑/深度</span>
                </label>
              </div>

              <div className="flex gap-1.5">
                <select
                  value={addKind}
                  onChange={(e) => setAddKind(e.target.value as HardwareGroupKind)}
                  className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-200 text-xs"
                >
                  {(Object.keys(HARDWARE_KIND_META) as HardwareGroupKind[]).map((k) => (
                    <option key={k} value={k}>
                      {HARDWARE_KIND_META[k].name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleAddHardwareGroup(addKind)}
                  className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1 shrink-0 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  加上五金
                </button>
              </div>

              <div className="pt-2 border-t border-slate-700/60 space-y-1.5">
                <div className="text-[10px] text-slate-400 flex items-center justify-between">
                  <span>單板快速五金模板（免建虛擬桶身/虛擬側板）</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['k1_both_ends', '左右K1孔'],
                      ['k1_left_end', '左端K1'],
                      ['k1_right_end', '右端K1'],
                      ['back_groove_8mm', '8mm背溝'],
                      ['shelf_pins_center', '雙排隔板粒'],
                      ['clear_hardware', '清除五金'],
                    ] as Array<[HardwareQuickPresetId, string]>
                  ).map(([presetId, title]) => (
                    <button
                      key={presetId}
                      type="button"
                      onClick={() => commitRecipeWithAutoRemark(applyHardwareQuickPreset(recipe, presetId))}
                      className={`px-2 py-1 rounded text-[10px] font-medium border transition ${
                        presetId === 'clear_hardware'
                          ? 'bg-rose-950/50 border-rose-800/60 text-rose-300 hover:bg-rose-900/60'
                          : 'bg-slate-900 border-slate-700 text-sky-200 hover:border-sky-500 hover:bg-sky-500/15'
                      }`}
                    >
                      {title}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {grooveCodeCard}

            {hardwareGroups.length === 0 ? (
              <div className="text-slate-500 text-center py-6 border border-dashed border-slate-800 rounded-lg">
                此板件目前無結合五金，可由上方選單加上五金
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next: Record<string, boolean> = {};
                      hardwareGroups.forEach((g) => {
                        next[g.id] = true;
                      });
                      setCollapsedHardwareIds(next);
                    }}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300"
                  >
                    全部摺疊
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollapsedHardwareIds({})}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300"
                  >
                    全部展開
                  </button>
                </div>
                {[
                  ...hardwareGroups.filter((g) => !g.id.startsWith('mate-')),
                  ...hardwareGroups.filter((g) => g.id.startsWith('mate-')),
                ].map((grp) => {
                  const meta = HARDWARE_KIND_META[grp.kind];
                  const posFields = meta.fields.filter((f) => !f.isSizing);
                  const sizeFields = meta.fields.filter((f) => f.isSizing);

                  const isHighlighted =
                    highlightTarget?.kind === 'hardware' && highlightTarget.groupId === grp.id;
                  const isMatingHole = grp.id.startsWith('mate-');
                  const isPosLocked = isMatingHole || grp.kind.endsWith('_side');
                  const isCollapsed = Boolean(collapsedHardwareIds[grp.id]);

  return (
                    <div
                      key={grp.id}
                      onDragOver={(e) => {
                        if (!draggingHardwareId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverHardwareId !== grp.id) {
                          setDragOverHardwareId(grp.id);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromId = draggingHardwareId || e.dataTransfer.getData('text/plain');
                        if (fromId) {
                          reorderHardwareGroups(fromId, grp.id);
                        }
                        setDraggingHardwareId(null);
                        setDragOverHardwareId(null);
                      }}
                      onClick={(e) => {
                        const tag = (e.target as HTMLElement)?.tagName;
                        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'BUTTON') return;
                        onSelectHighlight?.(
                          isHighlighted ? null : { kind: 'hardware', groupId: grp.id },
                        );
                      }}
                      className={`p-3 rounded-lg border space-y-2.5 cursor-pointer transition ${
                        dragOverHardwareId === grp.id && draggingHardwareId !== grp.id
                          ? 'bg-sky-950/50 border-sky-400 ring-1 ring-sky-400/50'
                          : isHighlighted
                            ? 'bg-sky-950/40 border-cyan-400 ring-1 ring-cyan-400/50'
                            : isMatingHole
                              ? 'bg-slate-950/75 border-slate-800/80 hover:border-slate-700 opacity-75'
                              : 'bg-slate-800/70 border-slate-700 hover:border-slate-500'
                      } ${draggingHardwareId === grp.id ? 'opacity-50' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              draggable
                              onDragStart={(e) => {
                                e.stopPropagation();
                                setDraggingHardwareId(grp.id);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', grp.id);
                              }}
                              onDragEnd={() => {
                                setDraggingHardwareId(null);
                                setDragOverHardwareId(null);
                              }}
                              title="拖曳調整五金順序"
                              className="cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-300 select-none font-mono text-[11px]"
                            >
                              ⋮⋮
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                                isMatingHole
                                  ? 'bg-slate-800 text-slate-400'
                                  : 'bg-sky-500/20 text-sky-300'
                              }`}
                            >
                              {meta.badge}
                            </span>
                            <span
                              className={`font-semibold ${
                                isMatingHole ? 'text-slate-300' : 'text-slate-100'
                              }`}
                            >
                              {grp.label}
                            </span>
                            {isMatingHole && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/80 font-mono text-[10px]">
                                關聯唯讀
                              </span>
                            )}
                            {isHighlighted && (
                              <span className="px-1.5 py-0.5 rounded bg-cyan-500/25 text-cyan-200 font-mono text-[10px]">
                                3D高亮中
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-[10px] mt-0.5 ${
                              isMatingHole ? 'text-slate-500' : 'text-slate-400'
                            }`}
                          >
                            {isMatingHole
                              ? '由來源板件結合五金自動連動（唯讀，請至來源板件修改）'
                              : meta.description}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title={isCollapsed ? '展開圖卡' : '摺疊圖卡'}
                            onClick={() => toggleHardwareCollapse(grp.id)}
                            className="px-1.5 py-0.5 rounded bg-slate-900/80 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300 font-mono"
                          >
                            {isCollapsed ? '▸' : '▾'}
                          </button>
                          {!isMatingHole && (
                            <>
                              <button
                                type="button"
                                title="將目前五金參數儲存為預設值"
                                onClick={() =>
                                  saveDefaultParams(`HW_${grp.kind}`, grp.params, grp.id)
                                }
                                className="px-1.5 py-0.5 rounded text-[10px] border border-sky-500/40 bg-sky-500/10 text-sky-200 hover:bg-sky-500/25"
                              >
                                {savedNoticeId === grp.id ? '已存預設' : '設為預設'}
                              </button>
                              <button
                                type="button"
                                title="刪除此五金"
                                onClick={() => handleRemoveHardwareGroup(grp.id)}
                                className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-700"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {!isCollapsed && (
                        <>
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400 block">基準邊</span>
                          <select
                            value={grp.edge}
                            disabled={isMatingHole}
                            onChange={(e) =>
                              handleUpdateHardwareGroup(grp.id, {
                                edge: e.target.value as EdgeSide,
                              })
                            }
                            className={`w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200 ${
                              isMatingHole ? 'opacity-60 cursor-not-allowed' : ''
                            }`}
                          >
                            <option value="left">左邊 (Left)</option>
                            <option value="right">右邊 (Right)</option>
                            <option value="top">上邊 (Top)</option>
                            <option value="bottom">下邊 (Bottom)</option>
                          </select>
                        </label>

                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400 block">鑽孔面</span>
                          <select
                            value={grp.face}
                            disabled={isMatingHole}
                            onChange={(e) =>
                              handleUpdateHardwareGroup(grp.id, {
                                face: e.target.value as FaceSide,
                              })
                            }
                            className={`w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200 ${
                              isMatingHole ? 'opacity-60 cursor-not-allowed' : ''
                            }`}
                          >
                            <option value="front">正面 (Front)</option>
                            <option value="back">背面 (Back)</option>
                          </select>
                        </label>

                        {grp.kind === 'hinge_cup' && (
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-slate-400 block">起算方向</span>
                            <select
                              value={grp.params.hinge_anchor ?? 1}
                              onChange={(e) =>
                                handleUpdateHardwareParam(
                                  grp.id,
                                  'hinge_anchor',
                                  Number(e.target.value),
                                )
                              }
                              className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                            >
                              <option value={1}>↓ 距頂起算</option>
                              <option value={0}>↑ 距底起算</option>
                            </select>
                          </label>
                        )}
                      </div>

                      {(grp.kind === 'joint_k1_horiz' ||
                        grp.kind === 'joint_k2_horiz' ||
                        grp.kind === 'joint_k3_horiz' ||
                        grp.kind === 'joint_k1_side' ||
                        grp.kind === 'joint_k2_side' ||
                        grp.kind === 'joint_k3_side') && (
                        <div className="flex items-center gap-4 pt-1 border-t border-slate-700/50 text-[11px] text-slate-200">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <EnterCommitInput
                              type="checkbox"
                              checked={(grp.params.enable_main ?? 1) !== 0}
                              onChange={(e) =>
                                handleUpdateHardwareParam(
                                  grp.id,
                                  'enable_main',
                                  e.target.checked ? 1 : 0,
                                )
                              }
                              className="accent-sky-500"
                            />
                            <span>{grp.kind.includes('k1') ? 'KD 孔' : '主螺絲孔'}</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <EnterCommitInput
                              type="checkbox"
                              checked={(grp.params.enable_dowel ?? 1) !== 0}
                              onChange={(e) =>
                                handleUpdateHardwareParam(
                                  grp.id,
                                  'enable_dowel',
                                  e.target.checked ? 1 : 0,
                                )
                              }
                              className="accent-amber-500"
                            />
                            <span>木榫孔</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <EnterCommitInput
                              type="checkbox"
                              checked={(grp.params.swap_dowel ?? 0) !== 0}
                              onChange={(e) =>
                                handleUpdateHardwareParam(
                                  grp.id,
                                  'swap_dowel',
                                  e.target.checked ? 1 : 0,
                                )
                              }
                              className="accent-emerald-500"
                            />
                            <span>KD/木榫對調</span>
                          </label>
                        </div>
                      )}

                      {posFields.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-slate-700/60">
                          <div className="text-[10px] font-medium text-sky-300">
                            五金位置調整
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            {posFields.map((f) => {
                              const val = grp.params[f.key] ?? 0;

  return (
                                <div key={f.key} className="space-y-0.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] text-slate-300">{f.label}</span>
                                    {(f.key === 'row_y' ||
                                      f.key === 'hinge_offset_from_end' ||
                                      f.key === 'front_offset') && (
                                      <div className="flex gap-0.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleUpdateHardwareParam(
                                              grp.id,
                                              f.key,
                                              Math.max(f.min, val - 32),
                                            )
                                          }
                                          className="px-1 rounded bg-slate-700 hover:bg-slate-600 text-[9px] font-mono text-slate-200"
                                        >
                                          -32
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleUpdateHardwareParam(
                                              grp.id,
                                              f.key,
                                              Math.min(f.max, val + 32),
                                            )
                                          }
                                          className="px-1 rounded bg-slate-700 hover:bg-slate-600 text-[9px] font-mono text-slate-200"
                                        >
                                          +32
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                  <EnterCommitInput
                                    type="number"
                                    step={f.step ?? 1}
                                    min={f.min}
                                    max={f.max}
                                    disabled={isPosLocked}
                                    readOnly={isPosLocked}
                                    value={
                                      f.key === 'z_from_face'
                                        ? (grp.params.z_from_face ?? recipe.dimensions.thickness / 2)
                                        : val
                                    }
                                    onFocus={() =>
                                      onSelectHighlight?.({
                                        kind: 'hardware',
                                        groupId: grp.id,
                                        paramKey: f.key,
                                      })
                                    }
                                    onClick={() =>
                                      onSelectHighlight?.({
                                        kind: 'hardware',
                                        groupId: grp.id,
                                        paramKey: f.key,
                                      })
                                    }
                                    onChange={(e) =>
                                      handleUpdateHardwareParam(
                                        grp.id,
                                        f.key,
                                        Number(e.target.value),
                                      )
                                    }
                                    className={`w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100 ${
                                      isPosLocked ? 'opacity-60 cursor-not-allowed' : ''
                                    }`}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {allowSizingEdit && sizeFields.length > 0 && (
                        <div className="space-y-1.5 pt-1.5 border-t border-slate-700/60">
                          <div className="text-[10px] font-medium text-amber-300">
                            加工尺寸設定（孔徑 Ø / 深度 D / 邊距）
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            {sizeFields.map((f) => (
                              <label key={f.key} className="space-y-0.5">
                                <span className="text-[10px] text-slate-400 block">
                                  {f.label}
                                </span>
                                <EnterCommitInput
                                  type="number"
                                  step={f.step ?? 0.5}
                                  min={f.min}
                                  max={f.max}
                                  disabled={isMatingHole}
                                  readOnly={isMatingHole}
                                  value={
                                    f.key === 'z_from_face'
                                      ? (grp.params.z_from_face ?? recipe.dimensions.thickness / 2)
                                      : f.key === 'side_main_dia'
                                        ? (grp.params.side_main_dia ??
                                          (grp.kind.includes('k1')
                                            ? 5
                                            : grp.kind.includes('k2')
                                              ? 3
                                              : 8))
                                        : (grp.params[f.key] ?? 0)
                                  }
                                  onFocus={() =>
                                    onSelectHighlight?.({
                                      kind: 'hardware',
                                      groupId: grp.id,
                                      paramKey: f.key,
                                    })
                                  }
                                  onClick={() =>
                                    onSelectHighlight?.({
                                      kind: 'hardware',
                                      groupId: grp.id,
                                      paramKey: f.key,
                                    })
                                  }
                                  onChange={(e) =>
                                    handleUpdateHardwareParam(
                                      grp.id,
                                      f.key,
                                      Number(e.target.value),
                                    )
                                  }
                                  className={`w-full bg-slate-950 border border-amber-500/40 rounded px-2 py-1 font-mono text-amber-200 ${
                                    isMatingHole ? 'opacity-60 cursor-not-allowed' : ''
                                  }`}
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================================================================== */}
        {/* TAB 2: 造型銑型、凹槽、順R、燈溝與封邊                                 */}
        {/* ==================================================================== */}
        {activeTab === 'machining' && (
          <div className="space-y-4">
            <section className="space-y-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                基礎板胚、封邊與板厚
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'rectangle', label: '矩形板' },
                    { id: 'circle', label: '圓形板' },
                    { id: 'arch', label: '拱形板' },
                    { id: 'curved_wall', label: '圓弧壁板' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => changeBaseShape(s.id)}
                    className={`py-1.5 rounded border text-center transition ${
                      recipe.base_shape === s.id
                        ? 'bg-sky-500/20 border-sky-500 text-sky-200 font-medium'
                        : 'bg-slate-800/60 border-slate-700 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {recipe.base_shape === 'curved_wall' && (
                <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                  <div className="text-[11px] font-medium text-emerald-300">
                    外購圓弧壁板規格（如圖5 · 自動歸入《外購品》）
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 block">A 寬 (mm)</span>
                      <EnterCommitInput
                        type="number"
                        value={recipe.curved_wall_spec?.wing_a ?? 150}
                        onChange={(e) =>
                          onUpdateRecipe({
                            ...recipe,
                            curved_wall_spec: {
                              wing_a: Number(e.target.value),
                              wing_b: recipe.curved_wall_spec?.wing_b ?? 306,
                              outer_radius: recipe.curved_wall_spec?.outer_radius ?? 100,
                            },
                          })
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 block">B 深 (mm)</span>
                      <EnterCommitInput
                        type="number"
                        value={recipe.curved_wall_spec?.wing_b ?? 306}
                        onChange={(e) =>
                          onUpdateRecipe({
                            ...recipe,
                            curved_wall_spec: {
                              wing_a: recipe.curved_wall_spec?.wing_a ?? 150,
                              wing_b: Number(e.target.value),
                              outer_radius: recipe.curved_wall_spec?.outer_radius ?? 100,
                            },
                          })
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 block">外弧 R (mm)</span>
                      <EnterCommitInput
                        type="number"
                        value={recipe.curved_wall_spec?.outer_radius ?? 100}
                        onChange={(e) =>
                          onUpdateRecipe({
                            ...recipe,
                            curved_wall_spec: {
                              wing_a: recipe.curved_wall_spec?.wing_a ?? 150,
                              wing_b: recipe.curved_wall_spec?.wing_b ?? 306,
                              outer_radius: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-slate-400 block">長/高 (mm)</span>
                  <EnterCommitInput
                    type="number"
                    min={100}
                    max={2500}
                    value={recipe.dimensions.length}
                    onChange={(e) =>
                      onUpdateRecipe({
                        ...recipe,
                        dimensions: { ...recipe.dimensions, length: Number(e.target.value) },
                        custom_dimensions: true,
                      })
                    }
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">寬/深 (mm)</span>
                  <EnterCommitInput
                    type="number"
                    min={100}
                    max={2500}
                    value={recipe.dimensions.width}
                    onChange={(e) =>
                      onUpdateRecipe({
                        ...recipe,
                        dimensions: { ...recipe.dimensions, width: Number(e.target.value) },
                        custom_dimensions: true,
                      })
                    }
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 flex items-center justify-between">
                    <span>板厚 (mm)</span>
                    {recipe.custom_thickness && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateRecipe({
                            ...recipe,
                            custom_thickness: false,
                          })
                        }
                        className="text-[9px] text-sky-400 hover:underline"
                      >
                        恢復預設
                      </button>
                    )}
                  </span>
                  <select
                    value={recipe.dimensions.thickness}
                    onChange={(e) =>
                      onUpdateRecipe({
                        ...recipe,
                        custom_thickness: true,
                        dimensions: {
                          ...recipe.dimensions,
                          thickness: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                  >
                    {THICKNESS_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t} mm
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Tier 3: 各板個別板材花色覆寫 */}
              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">
                    板材花色 (Tier 3 各板)
                  </span>
                  {recipe.custom_material ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300">
                        已單板覆寫
                      </span>
                      {cabinetDefaultMaterialCode && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateRecipe({
                              ...recipe,
                              material_code: cabinetDefaultMaterialCode,
                              custom_material: false,
                            })
                          }
                          className="text-[9px] text-sky-400 hover:underline"
                        >
                          恢復全櫃預設 ({cabinetDefaultMaterialCode})
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-[9px] text-slate-500">繼承全櫃設定</span>
                  )}
                </div>
                <MaterialPicker
                  value={recipe.material_code}
                  requiredThicknessMm={recipe.dimensions.thickness}
                  title={`選擇單板 [${recipe.part_name}] 花色 (Tier 3)`}
                  onChange={(code) =>
                    onUpdateRecipe({
                      ...recipe,
                      material_code: code,
                      custom_material: true,
                    })
                  }
                />
              </div>

              {/* Four-Edge Banding Codes (封P / 封A / 不封) + Post-Milling + Full Wrap */}
              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {(['top', 'bottom', 'left', 'right'] as EdgeSide[]).map((side) => {
                  const curCode: EdgeBandCode =
                    recipe.edge_banding.codes?.[side] ??
                    (recipe.edge_banding[side] >= 2
                      ? 'A'
                      : recipe.edge_banding[side] > 0
                        ? 'P'
                        : 'none');

  return (
                    <label key={side} className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 block">
                        {EDGE_LABELS[side].split(' ')[0]}封邊
                      </span>
                      <select
                        value={curCode}
                        onChange={(e) => {
                          const nextCode = e.target.value as EdgeBandCode;
                          const nextVal = nextCode === 'A' ? 2 : nextCode === 'P' ? 1 : 0;
                          onUpdateRecipe({
                            ...recipe,
                            edge_banding: {
                              ...recipe.edge_banding,
                              [side]: nextVal,
                              codes: {
                                top:
                                  recipe.edge_banding.codes?.top ??
                                  (recipe.edge_banding.top >= 2
                                    ? 'A'
                                    : recipe.edge_banding.top > 0
                                      ? 'P'
                                      : 'none'),
                                bottom:
                                  recipe.edge_banding.codes?.bottom ??
                                  (recipe.edge_banding.bottom >= 2
                                    ? 'A'
                                    : recipe.edge_banding.bottom > 0
                                      ? 'P'
                                      : 'none'),
                                left:
                                  recipe.edge_banding.codes?.left ??
                                  (recipe.edge_banding.left >= 2
                                    ? 'A'
                                    : recipe.edge_banding.left > 0
                                      ? 'P'
                                      : 'none'),
                                right:
                                  recipe.edge_banding.codes?.right ??
                                  (recipe.edge_banding.right >= 2
                                    ? 'A'
                                    : recipe.edge_banding.right > 0
                                      ? 'P'
                                      : 'none'),
                                [side]: nextCode,
                              },
                            },
                          });
                        }}
                        className="w-full bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                      >
                        <option value="P">封P</option>
                        <option value="A">封A</option>
                        <option value="none">不封</option>
                      </select>
                    </label>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                  <EnterCommitInput
                    type="checkbox"
                    checked={Boolean(recipe.edge_banding.post_milling_banding)}
                    onChange={(e) =>
                      onUpdateRecipe({
                        ...recipe,
                        edge_banding: {
                          ...recipe.edge_banding,
                          post_milling_banding: e.target.checked,
                        },
                      })
                    }
                    className="accent-amber-500"
                  />
                  <span>造型後封P</span>
                </label>
                <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                  <EnterCommitInput
                    type="checkbox"
                    checked={Boolean(recipe.full_wrap_notice)}
                    onChange={(e) =>
                      onUpdateRecipe({
                        ...recipe,
                        full_wrap_notice: e.target.checked,
                      })
                    }
                    className="accent-sky-500"
                  />
                  <span>▲ 請全包</span>
                </label>
              </div>
            </section>

            {/* Feature & Groove Stack */}
            <section className="space-y-2 border-t border-slate-800 pt-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-medium uppercase tracking-wider text-amber-400">
                  已套用加工與溝槽 ({recipe.features.length + (recipe.groove_code ? 1 : 0)})
                </div>
                <div className="flex items-center gap-1">
                  {recipe.features.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const next: Record<string, boolean> = {};
                          recipe.features.forEach((f) => {
                            next[f.id] = true;
                          });
                          setCollapsedFeatureIds(next);
                        }}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300"
                      >
                        全部摺疊
                      </button>
                      <button
                        type="button"
                        onClick={() => setCollapsedFeatureIds({})}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300"
                      >
                        全部展開
                      </button>
                    </>
                  )}
                  {!recipe.groove_code && (
                    <>
                    <button
                      type="button"
                      onClick={() => {
                        const s = savedDefaults['GROOVE_8'];
                        commitRecipeWithAutoRemark({
                          ...recipe,
                          groove_code: '8',
                          groove_spec: s
                            ? {
                                ...recipe.groove_spec,
                                offset_from_edge: s.offset_from_edge,
                                groove_width: s.groove_width,
                                groove_depth: s.groove_depth,
                              }
                            : recipe.groove_spec,
                        });
                      }}
                      className="text-[10px] px-2 py-0.5 rounded border border-teal-500/40 bg-teal-500/10 text-teal-300 hover:bg-teal-500/20"
                    >
                      + 8mm 背溝
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const s = savedDefaults['GROOVE_108'];
                        commitRecipeWithAutoRemark({
                          ...recipe,
                          groove_code: '108',
                          groove_spec: s
                            ? {
                                ...recipe.groove_spec,
                                offset_from_edge: s.offset_from_edge,
                                groove_width: s.groove_width,
                                groove_depth: s.groove_depth,
                              }
                            : recipe.groove_spec,
                        });
                      }}
                      className="text-[10px] px-2 py-0.5 rounded border border-teal-500/40 bg-teal-500/10 text-teal-300 hover:bg-teal-500/20"
                    >
                      + 108 抽底槽
                    </button>
                    </>
                  )}
                </div>
              </div>
              {grooveCodeCard}
              {recipe.features.length === 0 && !recipe.groove_code ? (
                <div className="text-slate-500 text-center py-3 border border-dashed border-slate-800 rounded">
                  可從下方加工目錄點選加入造型
                </div>
              ) : (
                recipe.features.map((feat) => {
                  const def = getFeatureDef(feat.feature_code);
                  const targetLabel = feat.target.edge
                    ? EDGE_LABELS[feat.target.edge]
                    : feat.target.corner
                      ? CORNER_LABELS[feat.target.corner]
                      : '板面';
                  const isFeatHighlighted =
                    highlightTarget?.kind === 'feature' && highlightTarget.featureId === feat.id;
                  const isFeatCollapsed = Boolean(collapsedFeatureIds[feat.id]);

  return (
                    <div
                      key={feat.id}
                      onDragOver={(e) => {
                        if (!draggingFeatureId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverFeatureId !== feat.id) {
                          setDragOverFeatureId(feat.id);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromId = draggingFeatureId || e.dataTransfer.getData('text/plain');
                        if (fromId) {
                          reorderFeatures(fromId, feat.id);
                        }
                        setDraggingFeatureId(null);
                        setDragOverFeatureId(null);
                      }}
                      onClick={(e) => {
                        const tag = (e.target as HTMLElement)?.tagName;
                        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'BUTTON') return;
                        onSelectHighlight?.(
                          isFeatHighlighted ? null : { kind: 'feature', featureId: feat.id },
                        );
                        if (feat.target.edge) {
                          onSelectHotspot({ kind: 'edge', edge: feat.target.edge });
                        } else if (feat.target.corner) {
                          onSelectHotspot({ kind: 'corner', corner: feat.target.corner });
                        } else if (feat.target.face) {
                          onSelectHotspot({ kind: 'face', face: feat.target.face });
                        }
                      }}
                      className={`p-2.5 rounded-lg border space-y-2 cursor-pointer transition ${
                        dragOverFeatureId === feat.id && draggingFeatureId !== feat.id
                          ? 'bg-sky-950/40 border-sky-400 ring-1 ring-sky-400/50'
                          : isFeatHighlighted
                            ? 'bg-amber-950/35 border-amber-400 ring-1 ring-amber-400/50'
                            : 'bg-slate-800/60 border-slate-700/80 hover:border-slate-500'
                      } ${draggingFeatureId === feat.id ? 'opacity-50' : ''}`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-medium text-slate-100 flex items-center gap-1.5">
                            <span
                              draggable
                              onDragStart={(e) => {
                                e.stopPropagation();
                                setDraggingFeatureId(feat.id);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', feat.id);
                              }}
                              onDragEnd={() => {
                                setDraggingFeatureId(null);
                                setDragOverFeatureId(null);
                              }}
                              title="拖曳調整加工順序"
                              className="cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-300 select-none font-mono text-[11px]"
                            >
                              ⋮⋮
                            </span>
                            <span>{def?.name ?? feat.feature_code}</span>
                            {isFeatHighlighted && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 font-mono text-[10px]">
                                3D高亮中
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-sky-300">基準位置：{targetLabel}</div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            title={isFeatCollapsed ? '展開圖卡' : '摺疊圖卡'}
                            onClick={() => toggleFeatureCollapse(feat.id)}
                            className="px-1.5 py-0.5 rounded bg-slate-900/80 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300 font-mono"
                          >
                            {isFeatCollapsed ? '▸' : '▾'}
                          </button>
                          <button
                            type="button"
                            title="將目前參數儲存為此加工類型的預設值"
                            onClick={() =>
                              saveDefaultParams(feat.feature_code, feat.params, feat.id)
                            }
                            className="px-1.5 py-0.5 rounded text-[10px] border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/25"
                          >
                            {savedNoticeId === feat.id ? '已存預設' : '設為預設'}
                          </button>
                          {feat.feature_code === 'EDGE_NOTCH_RECT' && (
                            <button
                              type="button"
                              title="同邊再加一槽 (如圖2多槽側板)"
                              onClick={() => duplicateSlotOnSameEdge(feat)}
                              className="px-1.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[10px] flex items-center gap-0.5"
                            >
                              <Copy className="w-3 h-3" />
                              +加槽
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeFeature(feat.id)}
                            className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-700"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {!isFeatCollapsed && (
                        <>
                      {feat.feature_code === 'FACE_GROOVE_LINEAR' && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-slate-400 block">基準邊</span>
                            <select
                              value={feat.target.edge ?? 'bottom'}
                              onChange={(e) =>
                                updateFeaturePatch(feat.id, {
                                  target: { ...feat.target, edge: e.target.value as EdgeSide },
                                })
                              }
                              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                            >
                              <option value="bottom">下邊 (bottom)</option>
                              <option value="top">上邊 (top)</option>
                              <option value="left">左邊 (left)</option>
                              <option value="right">右邊 (right)</option>
                            </select>
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-slate-400 block">開溝面</span>
                            <select
                              value={feat.target.face ?? 'front'}
                              onChange={(e) =>
                                updateFeaturePatch(feat.id, {
                                  target: {
                                    ...feat.target,
                                    face: e.target.value as 'front' | 'back',
                                  },
                                })
                              }
                              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                            >
                              <option value="front">正面 (+Z)</option>
                              <option value="back">背面 (-Z)</option>
                            </select>
                          </label>
                        </div>
                      )}

                      {def?.ui_params && def.ui_params.length > 0 && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {def.ui_params.map((p) => (
                            <label key={p.key} className="space-y-0.5">
                              <span className="text-[10px] text-slate-400 block">{p.label}</span>
                              <EnterCommitInput
                                type="number"
                                value={feat.params[p.key] ?? p.default}
                                onChange={(e) =>
                                  updateFeatureParam(feat.id, p.key, Number(e.target.value))
                                }
                                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                              />
                            </label>
                          ))}
                        </div>
                      )}

                      {feat.feature_code === 'HOLE_RECT' &&
                        (() => {
                          const b = resolveRectHoleBounds(recipe, feat);

  return (
                            <div className="text-[10px] font-mono text-sky-300 bg-slate-900/70 px-2 py-1 rounded">
                              自動驗算留邊：距右 {Math.round(b.marginRight)} mm · 距後/頂{' '}
                              {Math.round(b.marginTop)} mm
                            </div>
                          );
                        })()}

                      {feat.feature_code === 'EDGE_STEP_TANGENT_R' &&
                        (() => {
                          const r = computeStepTangentRadiusMm(
                            feat.params.trans_span ?? 358,
                            feat.params.step_depth ?? 70,
                          );

  return (
                            <div className="text-[10px] font-mono text-emerald-300 bg-slate-900/70 px-2 py-1 rounded">
                              系統自動相切刀路半徑：R{r.toFixed(2)} mm
                            </div>
                          );
                        })()}

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-700/50 text-[10px]">
                        <label className="flex items-center gap-1 text-slate-300">
                          <span>切口封邊：</span>
                          <select
                            value={
                              feat.cut_banding ??
                              (feat.feature_code === 'EDGE_NOTCH_RECT' ? 'none' : 'P')
                            }
                            onChange={(e) =>
                              updateFeaturePatch(feat.id, {
                                cut_banding: e.target.value as EdgeBandCode,
                              })
                            }
                            className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-slate-200"
                          >
                            <option value="none">不封</option>
                            <option value="P">封P</option>
                            <option value="A">封A</option>
                          </select>
                        </label>

                        {feat.feature_code === 'CORNER_NOTCH_RECT' && (
                          <label className="flex items-center gap-1 text-amber-300 cursor-pointer">
                            <EnterCommitInput
                              type="checkbox"
                              checked={Boolean(feat.sharp_inner_corner)}
                              onChange={(e) =>
                                updateFeaturePatch(feat.id, {
                                  sharp_inner_corner: e.target.checked,
                                })
                              }
                              className="accent-amber-500"
                            />
                            <span>標註「直角」清角</span>
                          </label>
                        )}
                      </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            {/* Target & Catalog Picker */}
            {recipe.base_shape === 'rectangle' && (
              <section className="space-y-2 border-t border-slate-800 pt-4">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 block">
                  新增加工目標位置與目錄
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {(['top', 'bottom', 'left', 'right'] as EdgeSide[]).map((edge) => {
                    const active = hotspot.kind === 'edge' && hotspot.edge === edge;

  return (
                      <button
                        key={edge}
                        type="button"
                        onClick={() => onSelectHotspot({ kind: 'edge', edge })}
                        className={`py-1.5 rounded border text-[11px] ${
                          active
                            ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-medium'
                            : 'bg-slate-800/60 border-slate-700 text-slate-300'
                        }`}
                      >
                        {EDGE_LABELS[edge].split(' ')[0]}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-5 gap-1">
                  {(['top_left', 'top_right', 'bottom_left', 'bottom_right'] as CornerPos[]).map(
                    (corner) => {
                      const active = hotspot.kind === 'corner' && hotspot.corner === corner;

  return (
                        <button
                          key={corner}
                          type="button"
                          onClick={() => onSelectHotspot({ kind: 'corner', corner })}
                          className={`py-1.5 rounded border text-[11px] ${
                            active
                              ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-medium'
                              : 'bg-slate-800/60 border-slate-700 text-slate-300'
                          }`}
                        >
                          {CORNER_LABELS[corner]}
                        </button>
                      );
                    },
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectHotspot({ kind: 'face', face: 'front' })}
                    className={`py-1.5 rounded border text-[11px] ${
                      hotspot.kind === 'face'
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-medium'
                        : 'bg-slate-800/60 border-slate-700 text-slate-300'
                    }`}
                  >
                    板面
                  </button>
                </div>

                {(() => {
                  const catalogFeatures = MACHINING_CATALOG.features.filter(
                    (f) => f.category !== 'base_shape',
                  );
                  const groups = {
                    handle: catalogFeatures.filter(
                      (f) => classifyCatalogGroup(f.feature_code, f.name) === 'handle',
                    ),
                    groove: catalogFeatures.filter(
                      (f) => classifyCatalogGroup(f.feature_code, f.name) === 'groove',
                    ),
                    shape: catalogFeatures.filter(
                      (f) => classifyCatalogGroup(f.feature_code, f.name) === 'shape',
                    ),
                  };
                  const activeDef =
                    catalogFeatures.find((f) => f.feature_code === selectedCatalogCode) ??
                    catalogFeatures[0];
                  const thicknessOk = activeDef
                    ? activeDef.supported_thickness.includes(recipe.dimensions.thickness)
                    : true;
                  return (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex gap-1.5">
                        <select
                          value={selectedCatalogCode}
                          onChange={(e) => setSelectedCatalogCode(e.target.value)}
                          className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-100"
                        >
                          <optgroup label="把手">
                            {groups.handle.map((def) => (
                              <option key={def.feature_code} value={def.feature_code}>
                                {def.name}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="溝槽">
                            {groups.groove.map((def) => (
                              <option key={def.feature_code} value={def.feature_code}>
                                {def.name}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="造型">
                            {groups.shape.map((def) => (
                              <option key={def.feature_code} value={def.feature_code}>
                                {def.name}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                        <button
                          type="button"
                          onClick={() => activeDef && addFeature(activeDef.feature_code)}
                          className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold flex items-center gap-1 shrink-0 transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          加入
                        </button>
                      </div>
                      {activeDef && (
                        <div className="flex items-center justify-between text-[10px] text-slate-400 px-0.5">
                          <span>
                            {activeDef.pricing.mode === 'per_cai'
                              ? `按才 $${activeDef.pricing.unit_price}/才（基本${activeDef.pricing.min_cai}才）`
                              : activeDef.pricing.mode === 'per_unit'
                                ? `按式 $${activeDef.pricing.unit_price}/式`
                                : '查表'}
                          </span>
                          {!thicknessOk && (
                            <span className="px-1 rounded bg-rose-500/20 text-rose-300">
                              限 {activeDef.supported_thickness.join('/')}mm
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>
            )}

            {/* Pricing */}
            <section className="space-y-2 border-t border-slate-800 pt-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                  即時加價試算
                </span>
                <span className="font-mono text-slate-300">{pricing.cai} 才</span>
              </div>
              {pricing.items.length > 0 && (
                <div className="space-y-1 bg-slate-950/60 p-2.5 rounded border border-slate-800">
                  {pricing.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between gap-2 text-[11px]">
                      <div>
                        <div className="text-slate-200">{item.label}</div>
                        <div className="text-[10px] text-slate-500">{item.formula}</div>
                      </div>
                      <div className="font-mono text-amber-300 shrink-0">+${item.amount}</div>
                    </div>
                  ))}
                  <div className="border-t border-slate-800 pt-1.5 mt-1.5 flex justify-between font-medium text-slate-100">
                    <span>預估加工加價</span>
                    <span className="font-mono text-emerald-300">
                      +${pricing.totalMachiningPrice.toLocaleString()}
                    </span>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================================================================== */}
        {/* TAB 3: 六面鑽孔位座標表與 SSOT JSON                                    */}
        {/* ==================================================================== */}
        {activeTab === 'drilling_table' && (
          <div className="space-y-4">
            <section className="space-y-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-400">
                六面鑽 CNC 孔位展開明細 ({expandedHoles.length} 孔)
              </div>
              <div className="rounded-lg border border-slate-800 overflow-hidden">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-800/80 text-slate-300">
                      <th className="py-1.5 px-2">鑽孔面</th>
                      <th className="py-1.5 px-2">用途</th>
                      <th className="py-1.5 px-2 font-mono">X, Y (mm)</th>
                      <th className="py-1.5 px-2 font-mono">規格 Ø×D</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 bg-slate-950/50">
                    {expandedHoles.map((h) => {
                      const isHoleHighlighted =
                        highlightTarget?.kind === 'hardware' && highlightTarget.holeId === h.id;
                      return (
                      <tr
                        key={h.id}
                        onClick={() =>
                          onSelectHighlight?.(
                            isHoleHighlighted
                              ? null
                              : { kind: 'hardware', groupId: h.groupId, holeId: h.id },
                          )
                        }
                        className={`cursor-pointer transition ${
                          isHoleHighlighted
                            ? 'bg-sky-500/25 ring-1 ring-inset ring-cyan-400/60'
                            : 'hover:bg-slate-800/70'
                        }`}
                      >
                        <td className="py-1.5 px-2 font-mono text-sky-300">{h.surface}</td>
                        <td className="py-1.5 px-2 text-slate-200">{h.roleLabel}</td>
                        <td className="py-1.5 px-2 font-mono text-slate-300">
                          {h.x.toFixed(1)}, {h.y.toFixed(1)}
                        </td>
                        <td className="py-1.5 px-2 font-mono text-amber-300">
                          Ø{h.diameter}×{h.isThrough ? '穿透' : `D${h.depth}`}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-2">
              <div className="text-[11px] text-slate-400">
                Single Source of Truth (PanelRecipe JSON)
              </div>
              <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-[10px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
                {JSON.stringify(recipe, null, 2)}
              </pre>
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};
