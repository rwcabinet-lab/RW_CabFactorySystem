import { EnterCommitInput } from './EnterCommitInput';
import React, { useEffect, useState } from 'react';
import {
  Box,
  Layers,
  Maximize2,
  PackageCheck,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  AUXILIARY_PANEL_PRESETS,
  CABINET_PRESETS,
  createAuxiliaryPanelSpec,
  getRemovedBuiltInParts,
  isAuxiliaryPartId,
  isRemovableCabinetPartId,
  removePartFromCabinetConfig,
  restorePartInCabinetConfig,
} from '../core/cabinetBuilder';
import { calculateCabinetAccessoriesBom } from '../core/hardware';
import { MaterialPicker } from './MaterialPicker';
import type { MachiningHighlightTarget } from './Viewport3D';
import type {
  AuxiliaryPanelOrientation,
  AuxiliaryPanelPreset,
  AuxiliaryPanelSpec,
  AuxiliarySizeMode,
  AuxiliaryYRef,
  AuxiliaryZRef,
  BackPanelMode,
  BoardThicknessMm,
  CabinetConfig,
  CabinetCornerJoints,
  CabinetPanelNode,
  CabinetPreset,
  CabinetZone,
  CabinetZoneBay,
  CarcassAssemblyMode,
  CarcassJointMethod,
  CornerJointMode,
  DoorDrillPreset,
  DoorHandleType,
  ZonePinRowMode,
  DoorOverlayType,
  DoorStyle,
  HingeBrandSystem,
  HingeDowelOption,
  PanelRole,
  ProduceScope,
} from '../core/types';

interface CabinetPanelProps {
  config: CabinetConfig;
  panels: CabinetPanelNode[];
  selectedPartId: string;
  onChangeConfig: (next: CabinetConfig) => void;
  onSelectPanel: (partId: string) => void;
  onFocusPanel: (partId: string) => void;
  highlightTarget?: MachiningHighlightTarget;
  onSelectHighlight?: (target: MachiningHighlightTarget) => void;
  onSetAsDefault?: () => void;
  hasCustomDefault?: boolean;
  onResetDefault?: () => void;
  unitCustomMaterial?: boolean;
  hasPanelMaterialOverrides?: boolean;
  orderMaterialDefaults?: { carcassMaterialCode: string; doorMaterialCode: string };
  onResetUnitMaterialToOrder?: () => void;
  onClearPanelMaterialOverrides?: () => void;
}

interface DimensionControlProps {
  label: string;
  value: number;
  sliderMin: number;
  sliderMax: number;
  hardMin?: number;
  hardMax?: number;
  onChange: (nextVal: number) => void;
}

const DimensionControl: React.FC<DimensionControlProps> = ({
  label,
  value,
  sliderMin,
  sliderMax,
  hardMin = 40,
  hardMax = 2400,
  onChange,
}) => {
  const [draft, setDraft] = useState<string>(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commitDraft = () => {
    const parsed = Number(draft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.round(Math.min(hardMax, Math.max(hardMin, parsed)) * 10) / 10;
    setDraft(String(clamped));
    if (clamped !== value) {
      onChange(clamped);
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-slate-300">
        <span>{label}</span>
        <div className="flex items-center gap-1">
          <EnterCommitInput
            type="number"
            min={hardMin}
            max={hardMax}
            step={1}
            value={draft}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(raw);
              const parsed = Number(raw);
              if (raw !== '' && Number.isFinite(parsed) && parsed >= hardMin && parsed <= hardMax) {
                onChange(Math.round(parsed * 10) / 10);
              }
            }}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitDraft();
                e.currentTarget.blur();
              }
            }}
            className="w-20 bg-slate-800 border border-slate-700 focus:border-sky-400 focus:outline-none rounded px-2 py-0.5 text-right font-mono text-sky-300"
          />
          <span className="font-mono text-slate-400 text-[11px]">mm</span>
        </div>
      </div>
      <EnterCommitInput
        type="range"
        min={sliderMin}
        max={sliderMax}
        step={1}
        value={Math.min(sliderMax, Math.max(sliderMin, value))}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-sky-500"
      />
    </div>
  );
};

function computeZoneLayout(
  config: CabinetConfig,
  zones: CabinetZone[],
  panels?: CabinetPanelNode[],
) {
  const t = config.carcassThicknessMm;
  const findT = (partId: string, fallback: number) =>
    panels?.find((p) => p.recipe.part_id === partId)?.recipe.dimensions.thickness ?? fallback;
  const leftT = findT('01-L', t);
  const rightT = findT('01-R', t);
  const topT = findT('02-T', config.topThicknessOverrideMm ?? t);
  const bottomT = findT('02-B', t);
  const plinthH = config.isWallHung ? 0 : config.plinthHeightMm;
  const ctT = config.hasCountertop ? config.countertopThicknessMm : 0;
  const bodyH = Math.max(140, config.heightMm - plinthH - ctT);
  const clearH = Math.max(80, bodyH - topT - bottomT);
  const dividerTotalT = Math.max(0, zones.length - 1) * t;
  const fixedSum = zones.reduce(
    (sum, item) => sum + (typeof item.heightMm === 'number' ? Math.max(120, item.heightMm) : 0),
    0,
  );
  const autoCount = zones.filter((item) => item.heightMm === 'auto').length;
  const autoHeight =
    autoCount > 0
      ? Math.max(140, Math.round((clearH - dividerTotalT - fixedSum) / autoCount))
      : 0;
  let cursorY = plinthH + bottomT;
  const zoneBounds = zones.map((item) => {
    const h =
      typeof item.heightMm === 'number' ? Math.max(120, item.heightMm) : autoHeight;
    const bound = { bottomY: cursorY, height: h };
    cursorY += h + t;
    return bound;
  });
  const innerW = Math.max(40, config.widthMm - leftT - rightT);
  const innerCenterX = (leftT - rightT) / 2;
  const backMode = config.backPanelMode ?? (config.hasBackPanel ? 'grooved_8mm' : 'none');
  const backT = config.backPanelThicknessMm ?? (backMode === 'thick_flush' ? t : 8);
  const backRearOff = Math.max(
    0,
    config.backPanelRearOffsetMm ?? (backMode === 'thick_flush' ? 0 : 18),
  );
  const backClearance = backMode === 'none' ? 0 : backRearOff + backT;
  const innerD = Math.max(40, config.depthMm - backClearance);
  const centerZ = backClearance / 2;
  return { t, zoneBounds, innerW, innerCenterX, innerD, centerZ };
}

export const CabinetPanel: React.FC<CabinetPanelProps> = ({
  config,
  panels,
  selectedPartId,
  onChangeConfig,
  onSelectPanel,
  onFocusPanel,
  highlightTarget = null,
  onSelectHighlight,
  onSetAsDefault,
  hasCustomDefault = false,
  onResetDefault,
  unitCustomMaterial = false,
  hasPanelMaterialOverrides = false,
  orderMaterialDefaults,
  onResetUnitMaterialToOrder,
  onClearPanelMaterialOverrides,
}) => {
  const [savedDefaultToast, setSavedDefaultToast] = useState(false);
  const [showAddAuxMenu, setShowAddAuxMenu] = useState(false);

  const effectiveRearOffset =
    config.backPanelRearOffsetMm ??
    ((config.backPanelMode ?? (config.hasBackPanel ? 'grooved_8mm' : 'none')) === 'thick_flush'
      ? 0
      : 18);
  const [rearOffsetDraft, setRearOffsetDraft] = useState<string>(String(effectiveRearOffset));
  useEffect(() => {
    setRearOffsetDraft(String(effectiveRearOffset));
  }, [effectiveRearOffset]);

  const update = <K extends keyof CabinetConfig>(key: K, value: CabinetConfig[K]) => {
    onChangeConfig({ ...config, [key]: value });
  };

  const handleAddAuxiliaryPanel = (preset: AuxiliaryPanelPreset) => {
    const existing = config.auxiliaryPanels ?? [];
    const nextSpec = createAuxiliaryPanelSpec(preset, existing);
    onChangeConfig({
      ...config,
      auxiliaryPanels: [...existing, nextSpec],
    });
    onSelectPanel(nextSpec.id);
    setShowAddAuxMenu(false);
  };

  const handleUpdateAuxiliaryPanel = (id: string, patch: Partial<AuxiliaryPanelSpec>) => {
    const existing = config.auxiliaryPanels ?? [];
    onChangeConfig({
      ...config,
      auxiliaryPanels: existing.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    });
  };

  const handleRemovePart = (partId: string) => {
    const nextCfg = removePartFromCabinetConfig(config, partId);
    onChangeConfig(nextCfg);
    if (selectedPartId === partId) {
      const fallback = panels.find((p) => p.recipe.part_id !== partId);
      if (fallback) onSelectPanel(fallback.recipe.part_id);
    }
  };

  const handleRestorePart = (partId: string) => {
    onChangeConfig(restorePartInCabinetConfig(config, partId));
    onSelectPanel(partId);
  };

  const selectedAuxSpec = (config.auxiliaryPanels ?? []).find((a) => a.id === selectedPartId);
  const removedBuiltInParts = getRemovedBuiltInParts(config);

  const applyPreset = (preset: CabinetPreset) => {
    onChangeConfig({ ...CABINET_PRESETS[preset].config });
  };

  const defaultSingleZone: CabinetZone = {
    id: 'z-default-1',
    type:
      config.drawerCount > 0 && config.doorCount === 0
        ? 'drawers'
        : config.doorCount === 0
          ? 'open'
          : 'doors',
    heightMm: 'auto',
    doorCount: config.doorCount === 1 ? 1 : 2,
    doorStyle: config.doorStyle,
    drawerCount: config.drawerCount > 0 ? (Math.min(3, config.drawerCount) as 1 | 2 | 3) : 2,
    shelfCount: config.shelfCount ?? 0,
    fixedShelfCount: config.fixedShelfCount ?? 0,
    pinRowMode: config.shelfCount > 0 ? 'per_shelf' : 'zone_fill',
  };
  const zones = config.zones && config.zones.length > 0 ? config.zones : [defaultSingleZone];

  useEffect(() => {
    if (highlightTarget?.kind !== 'zone') return;
    if (config.cabinetShape !== 'standard' || zones.length === 0) {
      onSelectHighlight?.(null);
      return;
    }
    const zoneIdx = zones.findIndex((z) => z.id === highlightTarget.zoneId);
    if (zoneIdx < 0) {
      onSelectHighlight?.(null);
      return;
    }
    const { t, zoneBounds, innerW, innerCenterX, innerD, centerZ } = computeZoneLayout(
      config,
      zones,
      panels,
    );
    const z = zones[zoneIdx];
    const zb = zoneBounds[zoneIdx];
    const divCount =
      z.type === 'drawers'
        ? 0
        : Math.max(0, Math.min(3, Math.round(z.verticalDividerCount ?? 0)));
    const bayCount = divCount + 1;
    const safeBayIdx = Math.max(0, Math.min(bayCount - 1, highlightTarget.bayIndex ?? 0));
    const bayW = Math.max(40, (innerW - divCount * t) / bayCount);
    const nextInnerW = bayCount > 1 ? bayW : innerW;
    const centerX =
      innerCenterX + (bayCount > 1 ? -innerW / 2 + safeBayIdx * (bayW + t) + bayW / 2 : 0);

    const changed =
      highlightTarget.zoneIndex !== zoneIdx ||
      (highlightTarget.bayIndex ?? 0) !== safeBayIdx ||
      Math.abs((highlightTarget.centerX ?? 0) - centerX) > 0.01 ||
      Math.abs((highlightTarget.centerZ ?? 0) - centerZ) > 0.01 ||
      Math.abs(highlightTarget.bottomY - zb.bottomY) > 0.01 ||
      Math.abs(highlightTarget.height - zb.height) > 0.01 ||
      Math.abs(highlightTarget.innerW - nextInnerW) > 0.01 ||
      Math.abs(highlightTarget.innerD - innerD) > 0.01;

    if (changed) {
      onSelectHighlight?.({
        ...highlightTarget,
        zoneIndex: zoneIdx,
        bayIndex: safeBayIdx,
        centerX,
        centerZ,
        bottomY: zb.bottomY,
        height: zb.height,
        innerW: nextInnerW,
        innerD,
      });
    }
  }, [config, zones, panels, highlightTarget, onSelectHighlight]);

  const addTopZone = () => {
    const nextZone: CabinetZone = {
      id: `z-${Date.now().toString(36)}`,
      type: 'doors',
      heightMm: 'auto',
      doorCount: 2,
      doorStyle: 'alu_glass',
      drawerCount: 1,
      shelfCount: 1,
      pinRowMode: 'zone_fill',
    };
    const updated = zones.map((z) =>
      z.heightMm === 'auto' ? { ...z, heightMm: 500 } : z,
    );
    onChangeConfig({ ...config, zones: [...updated, nextZone] });
  };

  const updateZone = (id: string, patch: Partial<CabinetZone>) => {
    onChangeConfig({
      ...config,
      zones: zones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
    });
  };

  const getEffectiveBay = (z: CabinetZone, bayIdx: number): CabinetZoneBay => {
    const b = z.bays?.[bayIdx];
    const fallbackType: 'doors' | 'open' = z.type === 'open' ? 'open' : 'doors';
    return {
      id: b?.id ?? `${z.id}-bay-${bayIdx}`,
      type: b?.type ?? fallbackType,
      doorCount: b?.doorCount ?? z.doorCount,
      doorStyle: b?.doorStyle ?? z.doorStyle,
      doorHingeSide: b?.doorHingeSide ?? 'left',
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

  const updateZoneBay = (z: CabinetZone, bayIdx: number, patch: Partial<CabinetZoneBay>) => {
    const divCount = Math.max(0, Math.min(3, Math.round(z.verticalDividerCount ?? 0)));
    const bayCount = divCount + 1;
    if (bayCount === 1) {
      const nextZonePatch: Partial<CabinetZone> = {};
      if (patch.type !== undefined) nextZonePatch.type = patch.type;
      if (patch.doorCount !== undefined) nextZonePatch.doorCount = patch.doorCount;
      if (patch.doorStyle !== undefined) nextZonePatch.doorStyle = patch.doorStyle;
      if (patch.shelfCount !== undefined) nextZonePatch.shelfCount = patch.shelfCount;
      if (patch.fixedShelfCount !== undefined) nextZonePatch.fixedShelfCount = patch.fixedShelfCount;
      if (patch.pinRowMode !== undefined) nextZonePatch.pinRowMode = patch.pinRowMode;
      if (patch.pinTopOffsetMm !== undefined) nextZonePatch.pinTopOffsetMm = patch.pinTopOffsetMm;
      if (patch.pinBottomOffsetMm !== undefined) nextZonePatch.pinBottomOffsetMm = patch.pinBottomOffsetMm;
      if (patch.pinPitchMm !== undefined) nextZonePatch.pinPitchMm = patch.pinPitchMm;
      if (patch.pinMidThresholdMm !== undefined) nextZonePatch.pinMidThresholdMm = patch.pinMidThresholdMm;
      if (patch.pinMinPairGapMm !== undefined) nextZonePatch.pinMinPairGapMm = patch.pinMinPairGapMm;
      if (patch.pinRowCount !== undefined) nextZonePatch.pinRowCount = patch.pinRowCount;
      if (patch.pinFrontOffsetMm !== undefined) nextZonePatch.pinFrontOffsetMm = patch.pinFrontOffsetMm;
      if (patch.pinRearOffsetMm !== undefined) nextZonePatch.pinRearOffsetMm = patch.pinRearOffsetMm;
      if (patch.doorHingeSide !== undefined) {
        const cur0 = getEffectiveBay(z, 0);
        nextZonePatch.bays = [{ ...cur0, ...patch }];
      } else if (z.bays) {
        const cur0 = getEffectiveBay(z, 0);
        nextZonePatch.bays = [{ ...cur0, ...patch }];
      }
      updateZone(z.id, nextZonePatch);
      return;
    }

    const nextBays = Array.from({ length: bayCount }, (_, ci) => {
      const cur = getEffectiveBay(z, ci);
      return ci === bayIdx ? { ...cur, ...patch } : cur;
    });
    updateZone(z.id, { bays: nextBays });
  };

  const setZoneDividerCount = (
    z: CabinetZone,
    nextDivCount: number,
    zb: { bottomY: number; height: number },
    innerW: number,
    innerD: number,
  ) => {
    const t = config.carcassThicknessMm;
    const clampedDiv = Math.max(0, Math.min(3, Math.round(nextDivCount)));
    const nextBayCount = clampedDiv + 1;
    if (clampedDiv === 0) {
      const firstBay = getEffectiveBay(z, 0);
      updateZone(z.id, {
        verticalDividerCount: 0,
        bays: undefined,
        type: firstBay.type ?? (z.type === 'open' ? 'open' : 'doors'),
        doorCount: firstBay.doorCount ?? z.doorCount,
        doorStyle: firstBay.doorStyle ?? z.doorStyle,
        shelfCount: firstBay.shelfCount,
        fixedShelfCount: firstBay.fixedShelfCount,
        pinRowMode: firstBay.pinRowMode,
        pinTopOffsetMm: firstBay.pinTopOffsetMm,
        pinBottomOffsetMm: firstBay.pinBottomOffsetMm,
        pinPitchMm: firstBay.pinPitchMm,
        pinMidThresholdMm: firstBay.pinMidThresholdMm,
        pinMinPairGapMm: firstBay.pinMinPairGapMm,
        pinRowCount: firstBay.pinRowCount,
        pinFrontOffsetMm: firstBay.pinFrontOffsetMm,
        pinRearOffsetMm: firstBay.pinRearOffsetMm,
      });
      if (highlightTarget?.kind === 'zone' && highlightTarget.zoneId === z.id) {
        onSelectHighlight?.({
          ...highlightTarget,
          bayIndex: 0,
          centerX: 0,
          innerW,
          innerD,
          bottomY: zb.bottomY,
          height: zb.height,
        });
      }
      return;
    }

    const baseBay = getEffectiveBay(z, 0);
    const nextBays: CabinetZoneBay[] = Array.from({ length: nextBayCount }, (_, ci) => {
      if (z.bays?.[ci]) return z.bays[ci];
      if (ci === 0) return baseBay;
      return {
        ...baseBay,
        id: `${z.id}-bay-${ci}-${Date.now().toString(36)}`,
      };
    });
    updateZone(z.id, { verticalDividerCount: clampedDiv, bays: nextBays });

    if (highlightTarget?.kind === 'zone' && highlightTarget.zoneId === z.id) {
      const safeBayIdx = Math.min(highlightTarget.bayIndex ?? 0, nextBayCount - 1);
      const bayW = Math.max(40, (innerW - clampedDiv * t) / nextBayCount);
      const centerX = -innerW / 2 + safeBayIdx * (bayW + t) + bayW / 2;
      onSelectHighlight?.({
        ...highlightTarget,
        bayIndex: safeBayIdx,
        centerX,
        innerW: bayW,
        innerD,
        bottomY: zb.bottomY,
        height: zb.height,
      });
    }
  };

  const removeZone = (id: string) => {
    if (zones.length <= 1) return;
    const next = zones.filter((z) => z.id !== id);
    if (highlightTarget?.kind === 'zone' && highlightTarget.zoneId === id) {
      onSelectHighlight?.(null);
    }
    onChangeConfig({ ...config, zones: next });
  };

  const accessoriesBom = calculateCabinetAccessoriesBom(panels, config);

  return (
    <aside className="w-80 shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col h-full overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 pr-9">
        <div className="flex items-center gap-2 min-w-0">
          <Box className="w-4 h-4 text-sky-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-100 truncate">櫃體結構與五金規格</h2>
        </div>
        {onSetAsDefault && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                onSetAsDefault();
                setSavedDefaultToast(true);
                window.setTimeout(() => setSavedDefaultToast(false), 2000);
              }}
              title="將目前櫃體的尺寸、五金、分區與單板加工設為往後新增櫃體的預設範本"
              className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-200 text-[10px] font-medium transition"
            >
              {savedDefaultToast ? '已設為預設 ✓' : '設為預設'}
            </button>
            {hasCustomDefault && onResetDefault && (
              <button
                type="button"
                onClick={onResetDefault}
                title="清除自訂預設，恢復系統內建預設櫃體"
                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 text-[10px]"
              >
                重設
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
        {/* Presets */}
        <section className="space-y-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            櫃型範本
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(CABINET_PRESETS) as CabinetPreset[]).map((key) => {
              const p = CABINET_PRESETS[key];
              const active = config.preset === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className={`px-2.5 py-2 rounded-md text-left border transition ${
                    active
                      ? 'bg-sky-500/15 border-sky-500 text-sky-200'
                      : 'bg-slate-800/60 border-slate-700/70 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <div className="font-medium truncate">{p.label}</div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Dimensions */}
        <section className="space-y-3 border-t border-slate-800 pt-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            容許尺寸調整 (mm)
          </div>

          {[
            { label: '總寬度 W', key: 'widthMm' as const, min: 300, max: 1200, hardMax: 2400 },
            { label: '總高度 H', key: 'heightMm' as const, min: 300, max: 2400, hardMax: 2400 },
            { label: '總深度 D', key: 'depthMm' as const, min: 250, max: 700, hardMax: 1200 },
          ].map((dim) => (
            <DimensionControl
              key={dim.key}
              label={dim.label}
              value={config[dim.key]}
              sliderMin={dim.min}
              sliderMax={dim.max}
              hardMin={40}
              hardMax={dim.hardMax}
              onChange={(nextVal) => update(dim.key, nextVal)}
            />
          ))}
        </section>

        {/* Hardware & Joint System (K1~K4 + Hinges) */}
        <section className="space-y-2.5 border-t border-slate-800 pt-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-amber-400">
            <Wrench className="w-3.5 h-3.5" />
            桶身結合與鉸鍊標準（依廠內文件）
          </div>

            <label className="space-y-1 block">
              <span className="text-slate-400 block">
                桶身結合方式（預設 {config.jointHoleSpec?.frontOffsetMm ?? 37}+
                {config.jointHoleSpec?.dowelSpacingMm ?? 32}mm）
              </span>
              <select
                value={config.jointMethod}
                onChange={(e) => update('jointMethod', e.target.value as CarcassJointMethod)}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
              >
                <option value="K1">K1：KD (Ø15×D14 / 側Ø8×D24 / 距端32) + 木榫</option>
                <option value="K2">K2：螺絲 (側Ø3×D20 / 立Ø3穿透) + 木榫</option>
                <option value="K3">K3：快速結合螺絲 (側Ø8×D32 / 立Ø8×D14) + 木榫</option>
                <option value="K4">K4：純木榫結合 (Ø8 EQ 等分)</option>
              </select>
            </label>

            <div className="p-2 rounded bg-slate-800/50 border border-slate-700/70 space-y-2">
              <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">前緣距</span>
                  <EnterCommitInput
                    type="number"
                    min={15}
                    max={150}
                    value={config.jointHoleSpec?.frontOffsetMm ?? 37}
                    onChange={(e) =>
                      update('jointHoleSpec', {
                        ...(config.jointHoleSpec ?? {}),
                        frontOffsetMm: Math.max(15, Number(e.target.value)),
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">後緣距</span>
                  <EnterCommitInput
                    type="number"
                    min={15}
                    max={150}
                    value={config.jointHoleSpec?.rearOffsetMm ?? 37}
                    onChange={(e) =>
                      update('jointHoleSpec', {
                        ...(config.jointHoleSpec ?? {}),
                        rearOffsetMm: Math.max(15, Number(e.target.value)),
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">孔間距</span>
                  <EnterCommitInput
                    type="number"
                    min={15}
                    max={128}
                    value={config.jointHoleSpec?.dowelSpacingMm ?? 32}
                    onChange={(e) =>
                      update('jointHoleSpec', {
                        ...(config.jointHoleSpec ?? {}),
                        dowelSpacingMm: Math.max(15, Number(e.target.value)),
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 font-mono text-slate-200"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-400 block">偏心距端</span>
                  <EnterCommitInput
                    type="number"
                    min={15}
                    max={60}
                    value={config.jointHoleSpec?.camBacksetMm ?? 32}
                    onChange={(e) =>
                      update('jointHoleSpec', {
                        ...(config.jointHoleSpec ?? {}),
                        camBacksetMm: Math.max(15, Number(e.target.value)),
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 font-mono text-slate-200"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                <EnterCommitInput
                  type="checkbox"
                  checked={Boolean(config.hideBottomCamDown)}
                  onChange={(e) => update('hideBottomCamDown', e.target.checked)}
                  className="accent-amber-500"
                />
                <span>底板 KD 偏心輪朝下隱藏（開門不見大孔）</span>
              </label>
            </div>

          {config.doorCount > 0 && (
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-slate-400 block">門片樣式</span>
                  <select
                    value={config.doorStyle}
                    onChange={(e) => update('doorStyle', e.target.value as DoorStyle)}
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                  >
                    <option value="solid">系統板門</option>
                    <option value="alu_glass">鋁框玻璃門</option>
                  </select>
                </label>
                <div className="space-y-1">
                  <span className="text-slate-400 block">門板離緣</span>
                  <select
                    value={config.doorOverlay}
                    onChange={(e) => update('doorOverlay', e.target.value as DoorOverlayType)}
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                  >
                    <option value="full_overlay_6fen">6分 (全蓋)</option>
                    <option value="half_overlay_3fen">3分 (半蓋)</option>
                    <option value="inset">入柱 (內嵌)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-slate-400 block">鉸鍊品牌孔距 B</span>
                  <select
                    value={config.hingeBrand}
                    onChange={(e) => update('hingeBrand', e.target.value as HingeBrandSystem)}
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                  >
                    <option value="BLUM_45">BLUM (45mm / 偏9.5)</option>
                    <option value="GRASS_52">GRASS/TARIS (52mm / 偏5.5)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400 block">有束 / 無束小孔</span>
                  <select
                    value={config.hingeDowel}
                    onChange={(e) => update('hingeDowel', e.target.value as HingeDowelOption)}
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                  >
                    <option value="doweled_10">有束 (Ø10×D12.5)</option>
                    <option value="screw_3">無束 (Ø3×D12.5)</option>
                    <option value="cup_only_35">35單孔 (無小孔)</option>
                  </select>
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-slate-400 block">門板鑽孔位置模板 (邊距 4.5mm)</span>
                <select
                  value={config.doorDrillPreset}
                  onChange={(e) => update('doorDrillPreset', e.target.value as DoorDrillPreset)}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                >
                  <option value="platform_78_78">a. 平台門板 (上↓78 / 下↑78)</option>
                  <option value="sink_238_78">b. 水槽櫃門板 (上↓238 / 下↑78)</option>
                  <option value="wall_78_78">c. 吊(上)櫃門板 (上↓78 / 下↑78)</option>
                  <option value="hood_78_150">d. 吊櫃門板-油機 (上↓78 / 下↑150)</option>
                </select>
              </label>
            </div>
          )}
        </section>

        {/* Structure options */}
        <section className="space-y-3 border-t border-slate-800 pt-4">
          <div className="grid grid-cols-2 gap-2">
            {config.cabinetShape !== 'standard' && (
              <label className="col-span-2 space-y-1">
                <span className="text-slate-400 block">轉角翼深 (mm)</span>
                <EnterCommitInput
                  type="number"
                  min={280}
                  max={650}
                  step={10}
                  value={config.armDepthMm}
                  onChange={(e) => update('armDepthMm', Number(e.target.value))}
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 font-mono text-slate-200"
                />
              </label>
            )}

            {/* 2x2 四角落個別蓋法切換（桶身組裝結構唯一來源） */}
            {(() => {
              const fallback: CornerJointMode =
                (config.assemblyMode ?? 'side_bound') === 'top_bottom_overlay'
                  ? 'horiz_over'
                  : 'side_over';
              const cj: CabinetCornerJoints = {
                topLeft: config.cornerJoints?.topLeft ?? fallback,
                topRight: config.cornerJoints?.topRight ?? fallback,
                bottomLeft: config.cornerJoints?.bottomLeft ?? fallback,
                bottomRight: config.cornerJoints?.bottomRight ?? fallback,
              };
              const isAllHoriz =
                cj.topLeft === 'horiz_over' &&
                cj.topRight === 'horiz_over' &&
                cj.bottomLeft === 'horiz_over' &&
                cj.bottomRight === 'horiz_over';
              const toggleAllCorners = () => {
                const nextMode: CarcassAssemblyMode = isAllHoriz
                  ? 'side_bound'
                  : 'top_bottom_overlay';
                const nextCornerMode: CornerJointMode =
                  nextMode === 'top_bottom_overlay' ? 'horiz_over' : 'side_over';
                onChangeConfig({
                  ...config,
                  assemblyMode: nextMode,
                  cornerJoints: {
                    topLeft: nextCornerMode,
                    topRight: nextCornerMode,
                    bottomLeft: nextCornerMode,
                    bottomRight: nextCornerMode,
                  },
                });
              };
              const toggleCorner = (key: keyof CabinetCornerJoints) => {
                const nextCorner: CornerJointMode =
                  cj[key] === 'horiz_over' ? 'side_over' : 'horiz_over';
                onChangeConfig({
                  ...config,
                  cornerJoints: { ...cj, [key]: nextCorner },
                });
              };
              const corners: Array<{
                key: keyof CabinetCornerJoints;
                label: string;
                horizLabel: string;
                sideLabel: string;
              }> = [
                { key: 'topLeft', label: '左上角', horizLabel: '頂蓋側', sideLabel: '側蓋頂' },
                { key: 'topRight', label: '右上角', horizLabel: '頂蓋側', sideLabel: '側蓋頂' },
                { key: 'bottomLeft', label: '左下角', horizLabel: '底蓋側', sideLabel: '側蓋底' },
                { key: 'bottomRight', label: '右下角', horizLabel: '底蓋側', sideLabel: '側蓋底' },
              ];
              return (
                <div className="col-span-2 p-2 rounded-md bg-slate-800/50 border border-slate-700/70 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>四角個別蓋法 (點擊切換)</span>
                    <button
                      type="button"
                      onClick={toggleAllCorners}
                      className="text-sky-400 hover:text-sky-300 hover:underline font-medium"
                      title="一鍵切換全 4 角蓋法"
                    >
                      {isAllHoriz ? '全切換為側蓋頂底' : '全切換為頂底蓋側'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {corners.map((c) => {
                      const isHoriz = cj[c.key] === 'horiz_over';
                      return (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => toggleCorner(c.key)}
                          className={`px-2 py-1 rounded border text-[11px] flex items-center justify-between transition ${
                            isHoriz
                              ? 'bg-amber-500/20 border-amber-500/60 text-amber-200'
                              : 'bg-sky-500/15 border-sky-500/50 text-sky-200'
                          }`}
                        >
                          <span className="text-[10px] text-slate-300">{c.label}</span>
                          <span className="font-semibold">
                            {isHoriz ? c.horizLabel : c.sideLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <label className="space-y-1">
              <span className="text-slate-400 block">背板結構</span>
              <select
                value={config.backPanelMode ?? (config.hasBackPanel ? 'grooved_8mm' : 'none')}
                onChange={(e) => {
                  const mode = e.target.value as BackPanelMode;
                  onChangeConfig({
                    ...config,
                    backPanelMode: mode,
                    hasBackPanel: mode !== 'none',
                    backPanelThicknessMm:
                      mode === 'thick_flush'
                        ? (config.carcassThicknessMm === 19 ? 19 : 18)
                        : 8,
                    backPanelRearOffsetMm: mode === 'thick_flush' ? 0 : 18,
                  });
                }}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
              >
                <option value="grooved_8mm">8mm 嵌溝 (+背拉橫板)</option>
                <option value="thick_flush">18/19T 厚背板 (封4P)</option>
                <option value="none">無背板</option>
              </select>
            </label>

            {(config.backPanelMode ?? (config.hasBackPanel ? 'grooved_8mm' : 'none')) !== 'none' && (
              <>
                <label className="space-y-1">
                  <span className="text-slate-400 block">背板厚度</span>
                  <select
                    value={
                      config.backPanelThicknessMm ??
                      ((config.backPanelMode ?? 'grooved_8mm') === 'thick_flush'
                        ? config.carcassThicknessMm === 19
                          ? 19
                          : 18
                        : 8)
                    }
                    onChange={(e) =>
                      update('backPanelThicknessMm', Number(e.target.value) as 8 | 12 | 18 | 19)
                    }
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200 font-mono"
                  >
                    <option value={8}>8 mm</option>
                    <option value={12}>12 mm</option>
                    <option value={18}>18 mm</option>
                    <option value={19}>19 mm</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400 block">背板離後緣 (mm)</span>
                  <EnterCommitInput
                    type="number"
                    min={0}
                    max={300}
                    step={1}
                    value={rearOffsetDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setRearOffsetDraft(raw);
                      if (raw !== '') {
                        const parsed = Number(raw);
                        if (Number.isFinite(parsed)) {
                          update('backPanelRearOffsetMm', Math.max(0, Math.round(parsed * 10) / 10));
                        }
                      }
                    }}
                    onBlur={() => {
                      const parsed = Number(rearOffsetDraft);
                      const clean = Number.isFinite(parsed)
                        ? Math.max(0, Math.round(parsed * 10) / 10)
                        : effectiveRearOffset;
                      setRearOffsetDraft(String(clean));
                      if (clean !== effectiveRearOffset) {
                        update('backPanelRearOffsetMm', clean);
                      }
                    }}
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 font-mono text-slate-200"
                  />
                </label>
              </>
            )}

            <label className="space-y-1">
              <span className="text-slate-400 block">門/抽造型把手</span>
              <select
                value={config.doorHandleType ?? 'none'}
                onChange={(e) => update('doorHandleType', e.target.value as DoorHandleType)}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
              >
                <option value="none">無造型 (工程門板單)</option>
                <option value="bevel_top_zd">上斜把 ZD (◣造型單)</option>
                <option value="bevel_bottom_zd">下斜把 ZD (◣造型單)</option>
                <option value="j_handle_zd">J型把 ZD (造型單)</option>
              </select>
            </label>

            <label className="space-y-1 col-span-2">
              <span className="text-slate-400 flex items-center justify-between">
                <span>投產範圍遮罩 (替代虛擬桶身)</span>
                <span className="text-[10px] text-sky-400">
                  非投產件顯示為 3D 幽靈參照、不出單不加工
                </span>
              </span>
              <select
                value={config.produceScope ?? 'all'}
                onChange={(e) => update('produceScope', e.target.value as ProduceScope)}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
              >
                <option value="all">全櫃投產（預設）</option>
                <option value="doors_drawers_only">只做門片/抽面（桶身幽靈參照）</option>
                <option value="carcass_only">只做桶身/內裝（門抽幽靈參照）</option>
                <option value="custom">自訂逐板投產開關</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">門片數量</span>
              <select
                value={config.doorCount}
                onChange={(e) => update('doorCount', Number(e.target.value) as 0 | 1 | 2)}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
              >
                <option value={0}>無門（開放櫃）</option>
                <option value={1}>單開門 (1片)</option>
                <option value={2}>雙開門 (2片)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">活動層板數</span>
              <select
                value={config.shelfCount}
                onChange={(e) => update('shelfCount', Number(e.target.value))}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
              >
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} 層
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">踢腳板高度</span>
              <select
                value={config.plinthHeightMm}
                onChange={(e) => update('plinthHeightMm', Number(e.target.value))}
                className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
              >
                {[0, 60, 80, 100, 120, 150].map((h) => (
                  <option key={h} value={h}>
                    {h === 0 ? '無踢腳' : `${h} mm`}
                  </option>
                ))}
              </select>
            </label>

            {config.plinthHeightMm > 0 && !config.isWallHung && (
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 rounded bg-slate-800/50 border border-slate-700/70">
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <EnterCommitInput
                    type="checkbox"
                    checked={config.includePlinthInCabinet ?? true}
                    onChange={(e) => {
                      const nextExcluded = (config.excludedPartIds ?? []).filter(
                        (id) => id !== '05-PL',
                      );
                      onChangeConfig({
                        ...config,
                        includePlinthInCabinet: e.target.checked,
                        excludedPartIds: nextExcluded.length > 0 ? nextExcluded : undefined,
                      });
                    }}
                    className="accent-sky-500"
                  />
                  <span>含前踢腳板 (05-PL)</span>
                </label>
                <div className="flex items-center gap-1">
                  {((config.extensions?.leftSideBottom ?? 0) > 0 ||
                    (config.extensions?.rightSideBottom ?? 0) > 0) && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeConfig({
                          ...config,
                          extensions: {
                            ...(config.extensions ?? {}),
                            leftSideBottom: undefined,
                            rightSideBottom: undefined,
                          },
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[10px]"
                    >
                      取消落地
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig({
                        ...config,
                        includePlinthInCabinet: false,
                        extensions: {
                          ...(config.extensions ?? {}),
                          leftSideBottom: config.plinthHeightMm,
                          rightSideBottom: config.plinthHeightMm,
                        },
                      })
                    }
                    title="一鍵將雙側板向下延伸貼地，並移除前踢腳板（個別微調請直接點選單板）"
                    className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 text-[10px]"
                  >
                    雙側落地({config.plinthHeightMm})+無踢腳
                  </button>
                </div>
              </div>
            )}
          </div>

          {config.doorCount > 0 && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <label className="space-y-1">
                <span className="text-slate-400 block">門片厚度</span>
                <select
                  value={config.doorThicknessMm}
                  onChange={(e) =>
                    update('doorThicknessMm', Number(e.target.value) as 18 | 25 | 30 | 40 | 50)
                  }
                  className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                >
                  {[18, 19, 25, 30, 40, 50].map((t) => (
                    <option key={t} value={t}>
                      {t} mm {t >= 25 ? '(進貼合單)' : ''}
                    </option>
                  ))}
                </select>
              </label>

              {config.doorCount === 2 && (
                <label className="flex items-center gap-2 pt-5 text-slate-300 cursor-pointer">
                  <EnterCommitInput
                    type="checkbox"
                    checked={config.patternMatchDoors}
                    onChange={(e) => update('patternMatchDoors', e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>雙門對花鎖定</span>
                </label>
              )}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <EnterCommitInput
                  type="checkbox"
                  checked={config.hasCountertop}
                  onChange={(e) => update('hasCountertop', e.target.checked)}
                  className="accent-sky-500"
                />
                <span>加裝頂部檯面</span>
              </label>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <EnterCommitInput
                  type="checkbox"
                  checked={config.hasBackPanel}
                  onChange={(e) => update('hasBackPanel', e.target.checked)}
                  className="accent-sky-500"
                />
                <span>8mm 背板</span>
              </label>
            </div>

            <div className="flex flex-col gap-1.5 pt-1">
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <EnterCommitInput
                  type="checkbox"
                  checked={Boolean(config.isWallHung)}
                  onChange={(e) => update('isWallHung', e.target.checked)}
                  className="accent-sky-500"
                />
                <span>設為壁掛吊櫃 (免踢腳 + 自動配梅花釘×2組)</span>
              </label>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <EnterCommitInput
                  type="checkbox"
                  checked={Boolean(config.golaCutoutEnabled)}
                  onChange={(e) => update('golaCutoutEnabled', e.target.checked)}
                  className="accent-amber-500"
                />
                <span>免把手橫貫凹槽 (側板同步切 19×61 不封)</span>
              </label>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <EnterCommitInput
                  type="checkbox"
                  checked={Boolean(config.hasCurvedWallPanel)}
                  onChange={(e) => update('hasCurvedWallPanel', e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>加掛外購圓弧壁板 (R100/R82 如圖5)</span>
              </label>
            </div>

            {config.hasCountertop && (
              <div className="grid grid-cols-2 gap-2 bg-slate-800/50 p-2 rounded border border-slate-700/60">
                <label className="space-y-1">
                  <span className="text-slate-400 block">檯面厚度</span>
                  <select
                    value={config.countertopThicknessMm}
                    onChange={(e) =>
                      update(
                        'countertopThicknessMm',
                        Number(e.target.value) as 18 | 25 | 30 | 40 | 50,
                      )
                    }
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200"
                  >
                    {[18, 19, 25, 30, 40, 50].map((t) => (
                      <option key={t} value={t}>
                        {t} mm {t >= 25 ? '(貼合)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">檯面懸伸</span>
                  <EnterCommitInput
                    type="number"
                    min={0}
                    max={30}
                    value={config.countertopOverhangMm}
                    onChange={(e) => update('countertopOverhangMm', Number(e.target.value))}
                    className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-200 font-mono"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-medium text-sky-300">
                全櫃板色設定 (Tier 2)
              </span>
              <div className="flex items-center gap-1.5">
                {unitCustomMaterial && onResetUnitMaterialToOrder && orderMaterialDefaults ? (
                  <button
                    type="button"
                    onClick={onResetUnitMaterialToOrder}
                    title={`恢復全案預設（桶身 ${orderMaterialDefaults.carcassMaterialCode} / 門板 ${orderMaterialDefaults.doorMaterialCode}）`}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25"
                  >
                    恢復全案預設
                  </button>
                ) : (
                  <span className="text-[10px] text-slate-500">繼承全案</span>
                )}
                {hasPanelMaterialOverrides && onClearPanelMaterialOverrides && (
                  <button
                    type="button"
                    onClick={onClearPanelMaterialOverrides}
                    title="清除本櫃所有單板的個別板色覆寫"
                    className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 hover:border-sky-500"
                  >
                    清除單板覆寫
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <span className="text-slate-400 block">櫃身花色</span>
                <MaterialPicker
                  value={config.carcassMaterialCode}
                  requiredThicknessMm={config.carcassThicknessMm}
                  title="選擇全櫃櫃身花色 (Tier 2)"
                  onChange={(code) => update('carcassMaterialCode', code)}
                />
              </div>
              <div className="space-y-1">
                <span className="text-slate-400 block">門板/檯面花色</span>
                <MaterialPicker
                  value={config.doorMaterialCode}
                  requiredThicknessMm={config.doorThicknessMm}
                  title="選擇全櫃門板/檯面花色 (Tier 2)"
                  onChange={(code) => update('doorMaterialCode', code)}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Vertical Zone Stack (一櫃上下多組門 / 抽屜 / 開放格垂直分區堆疊) */}
        {config.cabinetShape === 'standard' && (
          <section className="space-y-2.5 border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-amber-400">
                垂直分區堆疊（由上而下）
              </span>
              <button
                type="button"
                onClick={addTopZone}
                className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/50 text-sky-200 text-[10px] flex items-center gap-0.5"
              >
                <Plus className="w-3 h-3" />
                加分區
              </button>
            </div>

            {(() => {
              const { t, zoneBounds, innerW, innerCenterX, innerD, centerZ } = computeZoneLayout(
                config,
                zones,
                panels,
              );
              const totalVisualH = Math.max(1, zoneBounds.reduce((s, b) => s + b.height, 0));

              const activeZoneIdx =
                highlightTarget?.kind === 'zone'
                  ? zones.findIndex((z) => z.id === highlightTarget.zoneId)
                  : -1;
              const activeZone = activeZoneIdx >= 0 ? zones[activeZoneIdx] : null;
              const activeDivCount = activeZone
                ? Math.max(0, Math.min(3, Math.round(activeZone.verticalDividerCount ?? 0)))
                : 0;
              const activeBayCount = activeZone && activeZone.type !== 'drawers' ? activeDivCount + 1 : 1;
              const activeBayIdx =
                highlightTarget?.kind === 'zone'
                  ? Math.max(0, Math.min(activeBayCount - 1, highlightTarget.bayIndex ?? 0))
                  : 0;

              const selectBayTarget = (zoneIdx: number, bayIdx: number) => {
                const z = zones[zoneIdx];
                const zb = zoneBounds[zoneIdx];
                const divCount =
                  z.type === 'drawers'
                    ? 0
                    : Math.max(0, Math.min(3, Math.round(z.verticalDividerCount ?? 0)));
                const bayCount = divCount + 1;
                const bayW = Math.max(40, (innerW - divCount * t) / bayCount);
                const centerX =
                  innerCenterX + (bayCount > 1 ? -innerW / 2 + bayIdx * (bayW + t) + bayW / 2 : 0);
                const isSame =
                  highlightTarget?.kind === 'zone' &&
                  highlightTarget.zoneId === z.id &&
                  (highlightTarget.bayIndex ?? 0) === bayIdx;
                onSelectHighlight?.(
                  isSame
                    ? null
                    : {
                        kind: 'zone',
                        zoneId: z.id,
                        zoneIndex: zoneIdx,
                        bayIndex: bayIdx,
                        centerX,
                        centerZ,
                        bottomY: zb.bottomY,
                        height: zb.height,
                        innerW: bayCount > 1 ? bayW : innerW,
                        innerD,
                      },
                );
              };

              return (
              <div className="space-y-2.5">
                {/* 櫃體分區縮圖方塊總覽（點選方塊即展開該區圖卡與 3D 醒目顯示） */}
                <div className="p-2 rounded-md bg-slate-950/80 border border-slate-700/80 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>分區立面縮圖（點選方塊編輯與醒目顯示）</span>
                    {activeZone && (
                      <button
                        type="button"
                        onClick={() => onSelectHighlight?.(null)}
                        className="text-amber-300 hover:underline text-[9px]"
                      >
                        收起圖卡
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-1 p-1 rounded border border-slate-800 bg-slate-900/60">
                    {[...zones].reverse().map((z, revIdx) => {
                      const zoneIdx = zones.length - 1 - revIdx;
                      const zoneNum = zoneIdx + 1;
                      const zb = zoneBounds[zoneIdx];
                      const rowPx = Math.max(36, Math.round((zb.height / totalVisualH) * 140));
                      const divCount =
                        z.type === 'drawers'
                          ? 0
                          : Math.max(0, Math.min(3, Math.round(z.verticalDividerCount ?? 0)));
                      const bayCount = divCount + 1;

                      if (z.type === 'drawers') {
                        const isSelected = activeZoneIdx === zoneIdx;
                        return (
                          <button
                            key={z.id}
                            type="button"
                            style={{ minHeight: `${rowPx}px` }}
                            onClick={() => selectBayTarget(zoneIdx, 0)}
                            className={`w-full rounded px-2 py-1 flex items-center justify-between text-left border transition ${
                              isSelected
                                ? 'bg-amber-500/25 border-amber-400 text-amber-100 ring-1 ring-amber-400/50'
                                : 'bg-indigo-950/40 border-indigo-700/50 text-slate-200 hover:border-indigo-400/70'
                            }`}
                          >
                            <span className="text-[10px] font-mono font-semibold">
                              Z{zoneNum} · 抽屜區 ({z.drawerCount}抽)
                            </span>
                            <span className="text-[9px] font-mono text-slate-300">
                              {Math.round(zb.height)}mm
                            </span>
                          </button>
                        );
                      }

                      return (
                        <div
                          key={z.id}
                          style={{ minHeight: `${rowPx}px` }}
                          className="flex items-stretch gap-1"
                        >
                          {Array.from({ length: bayCount }, (_, ci) => {
                            const bay = getEffectiveBay(z, ci);
                            const bType = bay.type ?? (z.type === 'open' ? 'open' : 'doors');
                            const isSelected =
                              activeZoneIdx === zoneIdx && activeBayIdx === ci;
                            const bayTag =
                              bayCount === 1
                                ? `Z${zoneNum}`
                                : bayCount === 2
                                  ? `Z${zoneNum}-${ci === 0 ? '左' : '右'}`
                                  : `Z${zoneNum}-${ci + 1}`;
                            return (
                              <button
                                key={bay.id}
                                type="button"
                                onClick={() => selectBayTarget(zoneIdx, ci)}
                                className={`flex-1 min-w-0 rounded px-1.5 py-1 flex flex-col justify-between text-left border transition ${
                                  isSelected
                                    ? 'bg-amber-500/25 border-amber-400 text-amber-100 ring-1 ring-amber-400/50'
                                    : bType === 'doors'
                                      ? 'bg-sky-950/35 border-sky-700/50 text-slate-200 hover:border-sky-400/70'
                                      : 'bg-slate-800/70 border-slate-600/60 text-slate-200 hover:border-slate-400'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-[10px] font-mono font-semibold truncate">
                                    {bayTag}
                                  </span>
                                  <span
                                    className={`text-[9px] px-1 rounded shrink-0 ${
                                      bType === 'doors'
                                        ? 'bg-sky-500/20 text-sky-200'
                                        : 'bg-slate-700 text-slate-300'
                                    }`}
                                  >
                                    {bType === 'doors'
                                      ? (bay.doorCount ?? z.doorCount) === 2
                                        ? '雙門'
                                        : '單門'
                                      : '開放'}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-1 text-[9px] font-mono text-slate-400">
                                  <span className="truncate">
                                    活{bay.shelfCount} 固{bay.fixedShelfCount ?? 0}
                                    {(bay.pinRowMode ?? 'per_shelf') === 'zone_fill' ? '·排' : ''}
                                  </span>
                                  {ci === bayCount - 1 && (
                                    <span className="shrink-0">{Math.round(zb.height)}</span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 僅於點選縮圖方塊後顯示對應單張圖卡 */}
                {activeZone && (() => {
                  const z = activeZone;
                  const zoneIdx = activeZoneIdx;
                  const zoneNum = zoneIdx + 1;
                  const zb = zoneBounds[zoneIdx];
                  const bayW = Math.max(40, (innerW - activeDivCount * t) / activeBayCount);
                  const activeBay = getEffectiveBay(z, activeBayIdx);
                  const activeBayType = activeBay.type ?? (z.type === 'open' ? 'open' : 'doors');
                  const bayLabel =
                    activeBayCount === 1
                      ? ''
                      : activeBayCount === 2
                        ? activeBayIdx === 0
                          ? '左格'
                          : '右格'
                        : `第${activeBayIdx + 1}格`;

                  return (
                    <div
                      key={`${z.id}-${activeBayIdx}`}
                      className="p-2.5 rounded-md border space-y-2 bg-amber-500/15 border-amber-400 ring-1 ring-amber-400/50"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 shrink-0">
                            分區 {zoneNum}
                            {bayLabel ? ` · ${bayLabel}` : ''}
                          </span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 font-medium shrink-0">
                            醒目顯示中
                          </span>
                        </div>
                        <select
                          value={z.type === 'drawers' ? 'drawers' : 'compartment'}
                          onChange={(e) =>
                            updateZone(z.id, {
                              type: e.target.value === 'drawers' ? 'drawers' : 'doors',
                            })
                          }
                          className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-200"
                        >
                          <option value="compartment">門片/開放分格</option>
                          <option value="drawers">整層抽屜區</option>
                        </select>
                        {zones.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeZone(z.id)}
                            className="p-1 text-slate-400 hover:text-rose-400 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* 分區整層共用參數：高度 / 抽屜數或中立板 */}
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-400 flex items-center justify-between">
                            <span>分區高度 (mm)</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateZone(z.id, {
                                  heightMm: z.heightMm === 'auto' ? 500 : 'auto',
                                })
                              }
                              className="text-sky-400 hover:underline text-[9px]"
                            >
                              {z.heightMm === 'auto' ? '切固定' : '設Auto'}
                            </button>
                          </span>
                          {z.heightMm === 'auto' ? (
                            <div className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-sky-300 font-mono">
                              Auto ({Math.round(zb.height)})
                            </div>
                          ) : (
                            <EnterCommitInput
                              type="number"
                              min={120}
                              max={2000}
                              step={10}
                              value={z.heightMm}
                              onChange={(e) =>
                                updateZone(z.id, { heightMm: Number(e.target.value) })
                              }
                              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                            />
                          )}
                        </label>

                        {z.type === 'drawers' ? (
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-slate-400 block">抽屜數</span>
                            <select
                              value={z.drawerCount}
                              onChange={(e) =>
                                updateZone(z.id, {
                                  drawerCount: Number(e.target.value) as 1 | 2 | 3,
                                })
                              }
                              className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                            >
                              <option value={1}>1 抽</option>
                              <option value={2}>2 抽</option>
                              <option value={3}>3 抽</option>
                            </select>
                          </label>
                        ) : (
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-slate-400 block">中立板（切分左右格）</span>
                            <select
                              value={activeDivCount}
                              onChange={(e) =>
                                setZoneDividerCount(
                                  z,
                                  Number(e.target.value),
                                  zb,
                                  innerW,
                                  innerD,
                                )
                              }
                              className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                            >
                              {[0, 1, 2, 3].map((n) => (
                                <option key={n} value={n}>
                                  {n} 片（{n + 1} 格）
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>

                      {z.type !== 'drawers' && activeDivCount > 0 && (
                        <label className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
                          <span className="text-slate-400">中立板 KD 偏心輪朝向</span>
                          <select
                            value={z.dividerCamSide ?? 'right'}
                            onChange={(e) =>
                              updateZone(z.id, {
                                dividerCamSide: e.target.value as 'left' | 'right',
                              })
                            }
                            className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-amber-200"
                          >
                            <option value="right">KD 朝右 (中立板KD右)</option>
                            <option value="left">KD 朝左 (中立板KD左)</option>
                          </select>
                        </label>
                      )}

                      {/* 子格獨立設定區 */}
                      {z.type !== 'drawers' && (
                        <div className="pt-2 border-t border-slate-700/70 space-y-2">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-medium text-sky-300">
                              {activeBayCount > 1
                                ? `${bayLabel}獨立配置（內寬 ${Math.round(bayW)}mm）`
                                : `分區配置（內寬 ${Math.round(bayW)}mm）`}
                            </span>
                            {activeBayCount > 1 && (
                              <div className="flex items-center gap-1">
                                {Array.from({ length: activeBayCount }, (_, ci) => (
                                  <button
                                    key={ci}
                                    type="button"
                                    onClick={() => selectBayTarget(zoneIdx, ci)}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                                      ci === activeBayIdx
                                        ? 'bg-amber-400/25 border-amber-400 text-amber-200'
                                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {activeBayCount === 2 ? (ci === 0 ? '左' : '右') : `${ci + 1}`}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <label className="space-y-0.5">
                              <span className="text-[10px] text-slate-400 block">格型態</span>
                              <select
                                value={activeBayType}
                                onChange={(e) =>
                                  updateZoneBay(z, activeBayIdx, {
                                    type: e.target.value as 'doors' | 'drawers' | 'open',
                                  })
                                }
                                className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                              >
                                <option value="doors">門片區</option>
                                <option value="drawers">抽屜</option>
                                <option value="open">開放格</option>
                              </select>
                            </label>

                            {activeBayType === 'drawers' && (
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400 block">抽屜數</span>
                                <select
                                  value={activeBay.drawerCount ?? z.drawerCount ?? 2}
                                  onChange={(e) =>
                                    updateZoneBay(z, activeBayIdx, {
                                      drawerCount: Number(e.target.value) as 1 | 2 | 3,
                                    })
                                  }
                                  className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                                >
                                  <option value={1}>1 抽</option>
                                  <option value={2}>2 抽</option>
                                  <option value={3}>3 抽</option>
                                </select>
                              </label>
                            )}

                            {activeBayType === 'doors' && (
                              <label className="space-y-0.5">
                                <span className="text-[10px] text-slate-400 block">門片樣式</span>
                                <select
                                  value={`${activeBay.doorCount ?? z.doorCount}-${activeBay.doorStyle ?? z.doorStyle}`}
                                  onChange={(e) => {
                                    const [cnt, sty] = e.target.value.split('-');
                                    updateZoneBay(z, activeBayIdx, {
                                      doorCount: Number(cnt) as 1 | 2,
                                      doorStyle: sty as DoorStyle,
                                    });
                                  }}
                                  className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                                >
                                  <option value="2-solid">雙門·系統板</option>
                                  <option value="1-solid">單門·系統板</option>
                                  <option value="2-alu_glass">雙門·鋁框玻璃</option>
                                  <option value="1-alu_glass">單門·鋁框玻璃</option>
                                </select>
                              </label>
                            )}

                            {activeBayType === 'doors' &&
                              (activeBay.doorCount ?? z.doorCount) === 1 && (
                                <label className="col-span-2 flex items-center justify-between gap-2 text-[10px]">
                                  <span className="text-slate-400">單門開門方向</span>
                                  <select
                                    value={activeBay.doorHingeSide ?? 'left'}
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        doorHingeSide: e.target.value as 'left' | 'right',
                                      })
                                    }
                                    className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-200"
                                  >
                                    <option value="left">鉸鍊在左 (左開)</option>
                                    <option value="right">鉸鍊在右 (右開)</option>
                                  </select>
                                </label>
                              )}
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <label className="space-y-0.5">
                              <span className="text-[10px] text-slate-400 block">活隔</span>
                              <select
                                value={activeBay.shelfCount ?? 0}
                                onChange={(e) =>
                                  updateZoneBay(z, activeBayIdx, {
                                    shelfCount: Number(e.target.value),
                                  })
                                }
                                className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                              >
                                {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                                  <option key={n} value={n}>
                                    {n} 層
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="space-y-0.5">
                              <span className="text-[10px] text-slate-400 block">固隔</span>
                              <select
                                value={activeBay.fixedShelfCount ?? 0}
                                onChange={(e) =>
                                  updateZoneBay(z, activeBayIdx, {
                                    fixedShelfCount: Number(e.target.value),
                                  })
                                }
                                className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                              >
                                {[0, 1, 2, 3, 4, 5].map((n) => (
                                  <option key={n} value={n}>
                                    {n} 層
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>

                          <div className="pt-1.5 border-t border-slate-700/60 space-y-1.5">
                            <label className="flex items-center justify-between gap-2 text-[10px]">
                              <span className="text-emerald-300 font-medium">系統排孔規則</span>
                              <select
                                value={activeBay.pinRowMode ?? 'per_shelf'}
                                onChange={(e) =>
                                  updateZoneBay(z, activeBayIdx, {
                                    pinRowMode: e.target.value as ZonePinRowMode,
                                  })
                                }
                                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-emerald-200"
                              >
                                <option value="per_shelf">依活隔三聯孔</option>
                                <option value="zone_fill">分區系統排孔 (64/32)</option>
                                <option value="none">不開排孔</option>
                              </select>
                            </label>
                            {(activeBay.pinRowMode ?? 'per_shelf') === 'zone_fill' && (
                              <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded bg-slate-900/70 border border-emerald-500/20">
                                <label className="space-y-0.5">
                                  <span className="text-[9px] text-slate-400 block">上緣首孔</span>
                                  <EnterCommitInput
                                    type="number"
                                    min={8}
                                    max={300}
                                    value={activeBay.pinTopOffsetMm ?? 64}
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        pinTopOffsetMm: Number(e.target.value),
                                      })
                                    }
                                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[9px] text-slate-400 block">下緣首孔</span>
                                  <EnterCommitInput
                                    type="number"
                                    min={8}
                                    max={300}
                                    value={activeBay.pinBottomOffsetMm ?? 64}
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        pinBottomOffsetMm: Number(e.target.value),
                                      })
                                    }
                                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[9px] text-slate-400 block">步進距</span>
                                  <EnterCommitInput
                                    type="number"
                                    min={8}
                                    max={128}
                                    value={activeBay.pinPitchMm ?? 32}
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        pinPitchMm: Number(e.target.value),
                                      })
                                    }
                                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[9px] text-slate-400 block">補孔閾值</span>
                                  <EnterCommitInput
                                    type="number"
                                    min={16}
                                    max={200}
                                    value={activeBay.pinMidThresholdMm ?? 64}
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        pinMidThresholdMm: Number(e.target.value),
                                      })
                                    }
                                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[9px] text-slate-400 block">新孔最小距</span>
                                  <EnterCommitInput
                                    type="number"
                                    min={8}
                                    max={128}
                                    value={activeBay.pinMinPairGapMm ?? 32}
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        pinMinPairGapMm: Number(e.target.value),
                                      })
                                    }
                                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[9px] text-slate-400 block">排數 (≥1)</span>
                                  <EnterCommitInput
                                    type="number"
                                    min={1}
                                    max={5}
                                    value={activeBay.pinRowCount ?? 2}
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        pinRowCount: Math.max(1, Number(e.target.value)),
                                      })
                                    }
                                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[9px] text-slate-400 block">距前緣</span>
                                  <EnterCommitInput
                                    type="number"
                                    min={15}
                                    max={300}
                                    value={
                                      activeBay.pinFrontOffsetMm ??
                                      config.jointHoleSpec?.frontOffsetMm ??
                                      37
                                    }
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        pinFrontOffsetMm: Number(e.target.value),
                                      })
                                    }
                                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-[9px] text-slate-400 block">距後緣</span>
                                  <EnterCommitInput
                                    type="number"
                                    min={15}
                                    max={300}
                                    value={
                                      activeBay.pinRearOffsetMm ??
                                      config.jointHoleSpec?.rearOffsetMm ??
                                      37
                                    }
                                    onChange={(e) =>
                                      updateZoneBay(z, activeBayIdx, {
                                        pinRearOffsetMm: Number(e.target.value),
                                      })
                                    }
                                    className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
                                  />
                                </label>
                                {(activeBay.fixedShelfCount ?? 0) > 0 && (
                                  <div className="col-span-3 text-[9px] text-emerald-300/80">
                                    固隔不切分排孔，改配固隔器直接對位排孔孔位。
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
              );
            })()}
          </section>
        )}

        {/* Panel List + Auxiliary Panels */}
        <section className="space-y-2 border-t border-slate-800 pt-4">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              拆單板件 ({panels.filter((p) => p.recipe.is_produce !== false).length}/{panels.length})
            </span>
            <button
              type="button"
              onClick={() => setShowAddAuxMenu((v) => !v)}
              className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-200 text-[10px] normal-case font-semibold flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              新增附加板
            </button>
          </div>

          {showAddAuxMenu && (
            <div className="p-2 rounded-md bg-slate-950 border border-emerald-500/40 space-y-1.5">
              <div className="text-[10px] text-emerald-300 font-medium">
                選擇附加板件模板（自動隨櫃寬/錨點連動）
              </div>
              <div className="grid grid-cols-1 gap-1">
                {AUXILIARY_PANEL_PRESETS.map((p) => (
                  <button
                    key={p.preset}
                    type="button"
                    onClick={() => handleAddAuxiliaryPanel(p.preset)}
                    className="w-full text-left px-2 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-emerald-500/50 transition"
                  >
                    <div className="text-[11px] font-medium text-slate-100">{p.label}</div>
                    <div className="text-[10px] text-slate-400">{p.description}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedAuxSpec && (
            <div className="p-2.5 rounded-md bg-emerald-950/25 border border-emerald-500/50 space-y-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-mono font-semibold text-emerald-300">
                  附加板設定 · {selectedAuxSpec.id}
                </span>
                <div className="flex items-center gap-1">
                  {selectedAuxSpec.offsetMm &&
                    selectedAuxSpec.offsetMm.some((v) => Math.abs(v) > 0.01) && (
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                            offsetMm: [0, 0, 0],
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-amber-200"
                      >
                        偏移歸零
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => handleRemovePart(selectedAuxSpec.id)}
                    className="px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-[10px] text-rose-200 flex items-center gap-0.5"
                  >
                    <Trash2 className="w-3 h-3" />
                    刪除
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">板料名稱</span>
                  <EnterCommitInput
                    type="text"
                    value={selectedAuxSpec.partName}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, { partName: e.target.value })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                  />
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">歸類角色</span>
                  <select
                    value={selectedAuxSpec.partRole}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        partRole: e.target.value as PanelRole,
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                  >
                    <option value="carcass">櫃身板 (橫板/補強)</option>
                    <option value="filler">封板/踢腳/補板</option>
                    <option value="door">門板/假抽頭</option>
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">擺放朝向</span>
                  <select
                    value={selectedAuxSpec.orientation}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        orientation: e.target.value as AuxiliaryPanelOrientation,
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                  >
                    <option value="front_vertical">立式朝前 (前橫板/封板)</option>
                    <option value="horizontal">水平平放 (拉條/層板)</option>
                    <option value="side_vertical">側立擺放 (直檔/隔板)</option>
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">寬度連動</span>
                  <select
                    value={selectedAuxSpec.widthMode}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        widthMode: e.target.value as AuxiliarySizeMode,
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                  >
                    <option value="inner_w">內淨寬 (W - 2×厚)</option>
                    <option value="full_w">全櫃寬 (W)</option>
                    <option value="fixed">固定寬度 (mm)</option>
                  </select>
                </label>

                {selectedAuxSpec.widthMode === 'fixed' && (
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-400 block">固定寬度 (mm)</span>
                    <EnterCommitInput
                      type="number"
                      min={40}
                      max={2400}
                      value={selectedAuxSpec.widthMm}
                      onChange={(e) =>
                        handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                          widthMm: Math.max(40, Number(e.target.value)),
                        })
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                    />
                  </label>
                )}

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">
                    {selectedAuxSpec.orientation === 'horizontal' ? '深度 (mm)' : '高度 (mm)'}
                  </span>
                  <EnterCommitInput
                    type="number"
                    min={40}
                    max={2400}
                    value={selectedAuxSpec.lengthMm}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        lengthMm: Math.max(40, Number(e.target.value)),
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                  />
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">板厚 (mm)</span>
                  <select
                    value={selectedAuxSpec.thicknessMm ?? config.carcassThicknessMm}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        thicknessMm: Number(e.target.value) as BoardThicknessMm,
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 font-mono text-slate-200"
                  >
                    {[8, 12, 18, 19, 25, 30, 40, 50].map((th) => (
                      <option key={th} value={th}>
                        {th} mm
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">垂直錨點 (Y)</span>
                  <select
                    value={selectedAuxSpec.yRef}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        yRef: e.target.value as AuxiliaryYRef,
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                  >
                    <option value="below_top">貼齊頂板下緣</option>
                    <option value="above_bottom">貼齊底板上緣</option>
                    <option value="floor">貼地 (Y=0)</option>
                    <option value="center">櫃內居中</option>
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">前後錨點 (Z)</span>
                  <select
                    value={selectedAuxSpec.zRef}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        zRef: e.target.value as AuxiliaryZRef,
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                  >
                    <option value="flush_front">齊桶身前緣</option>
                    <option value="door_front">齊門板前緣</option>
                    <option value="recess_40">內縮 40mm (踢腳位)</option>
                    <option value="flush_back">齊桶身後緣</option>
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">封邊規格</span>
                  <select
                    value={selectedAuxSpec.edgeBandingMode ?? '2P'}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        edgeBandingMode: e.target.value as AuxiliaryPanelSpec['edgeBandingMode'],
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                  >
                    <option value="2P">封 2P (上下長邊)</option>
                    <option value="4P">封 4P (四邊薄封)</option>
                    <option value="4A">封 4A (四邊厚封)</option>
                    <option value="none">不封邊</option>
                  </select>
                </label>

                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400 block">板材花色來源</span>
                  <select
                    value={selectedAuxSpec.materialSource ?? 'carcass'}
                    onChange={(e) =>
                      handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                        materialSource: e.target.value as 'carcass' | 'door',
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                  >
                    <option value="carcass">同櫃身花色</option>
                    <option value="door">同門板花色</option>
                  </select>
                </label>
              </div>

              {selectedAuxSpec.widthMode === 'inner_w' &&
                (selectedAuxSpec.orientation === 'front_vertical' ||
                  selectedAuxSpec.orientation === 'horizontal') && (
                  <div className="space-y-1.5 pt-1">
                    <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                      <EnterCommitInput
                        type="checkbox"
                        checked={Boolean(selectedAuxSpec.joinToSides)}
                        onChange={(e) =>
                          handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                            joinToSides: e.target.checked,
                          })
                        }
                        className="accent-emerald-500"
                      />
                      <span>兩端自動加 {config.jointMethod} 結合孔＋側板對位孔</span>
                    </label>
                    {selectedAuxSpec.joinToSides && (
                      <label className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
                        <span className="text-slate-400">KD 偏心輪朝向</span>
                        <select
                          value={selectedAuxSpec.camFace ?? 'inner'}
                          onChange={(e) =>
                            handleUpdateAuxiliaryPanel(selectedAuxSpec.id, {
                              camFace: e.target.value as 'inner' | 'outer',
                            })
                          }
                          className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-emerald-200"
                        >
                          <option value="inner">朝內隱藏（外觀不見孔）</option>
                          <option value="outer">朝外顯露</option>
                        </select>
                      </label>
                    )}
                  </div>
                )}
            </div>
          )}

          <div className="space-y-1">
            {panels.map(({ recipe, label }) => {
              const isSelected = recipe.part_id === selectedPartId;
              const isGhost = recipe.is_produce === false;
              const isAux = isAuxiliaryPartId(config, recipe.part_id);
              const isRemovable = isRemovableCabinetPartId(config, recipe.part_id);
              const hwCount = recipe.hardware_groups?.length ?? 0;
              return (
                <div
                  key={recipe.part_id}
                  onClick={() => onSelectPanel(recipe.part_id)}
                  onDoubleClick={() => onFocusPanel(recipe.part_id)}
                  className={`group flex items-center justify-between px-2.5 py-2 rounded-md border cursor-pointer transition ${
                    isSelected
                      ? 'bg-sky-500/15 border-sky-500 text-slate-100'
                      : isGhost
                        ? 'bg-slate-900/40 border-slate-800/70 text-slate-500 opacity-65 hover:border-slate-700'
                        : 'bg-slate-800/40 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[10px] text-slate-400">{recipe.part_id}</span>
                      <span className="font-medium truncate">{label}</span>
                      {isAux && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-500/20 text-emerald-300">
                          附加
                        </span>
                      )}
                      {isGhost && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-700/80 text-slate-300">
                          幽靈參照
                        </span>
                      )}
                      {hwCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-sky-500/20 text-sky-300">
                          {hwCount} 五金
                        </span>
                      )}
                      {recipe.features.length > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/20 text-amber-300">
                          {recipe.features.length} 造型
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                      {recipe.dimensions.length} × {recipe.dimensions.width} × {recipe.dimensions.thickness} mm
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title="聚焦單板加工"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusPanel(recipe.part_id);
                      }}
                      className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-sky-300"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                    {isRemovable && (
                      <button
                        type="button"
                        title={isAux ? '刪除此附加板件' : '從此櫃移除此板件（可於下方還原）'}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemovePart(recipe.part_id);
                        }}
                        className="p-1 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {removedBuiltInParts.length > 0 && (
            <div className="p-2 rounded-md bg-slate-950/70 border border-slate-800 space-y-1.5">
              <div className="text-[10px] text-slate-400">
                已移除預設板件（點擊一鍵還原）：
              </div>
              <div className="flex flex-wrap gap-1">
                {removedBuiltInParts.map((item) => (
                  <button
                    key={item.partId}
                    type="button"
                    onClick={() => handleRestorePart(item.partId)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-sky-500/20 border border-slate-700 hover:border-sky-500/50 text-[10px] text-slate-300 hover:text-sky-200 flex items-center gap-1"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Accessories BOM (+10% Spare Rule) */}
        <section className="space-y-2 border-t border-slate-800 pt-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-emerald-400">
            <PackageCheck className="w-3.5 h-3.5" />
            《零配件》即時統計 (+10% 備品)
          </div>
          <div className="rounded-lg bg-slate-950/70 border border-slate-800 divide-y divide-slate-800/80">
            {accessoriesBom.map((line) => (
              <div key={line.code} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-200 truncate">{line.name}</div>
                  <div className="text-[10px] font-mono text-slate-500">{line.code}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-[11px] text-emerald-300 font-semibold">
                    {line.displayFormula}
                  </div>
                  {line.remark && (
                    <div className="text-[9px] text-slate-500">{line.remark}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
};
