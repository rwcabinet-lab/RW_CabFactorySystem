import { getFactoryConfig } from './factoryConfig';
import type { OrderUnit, PanelRecipe, PanelRole, WorkOrder, WorkOrderHeader } from './types';

export function isDoorOrCountertopRole(role: PanelRole): boolean {
  return role === 'door' || role === 'countertop';
}

function findMatchingMaterialCode(rawText: string | undefined): string | undefined {
  if (!rawText) return undefined;
  const trimmed = rawText.trim();
  if (!trimmed) return undefined;
  const materials = getFactoryConfig().materials;
  const exact = materials.find((m) => m.code === trimmed);
  if (exact) return exact.code;
  const prefix = trimmed.split(/[_\s]/)[0];
  const byPrefix = materials.find((m) => m.code === prefix);
  return byPrefix?.code;
}

export function resolveOrderMaterialCodes(header: WorkOrderHeader): {
  carcassMaterialCode: string;
  doorMaterialCode: string;
} {
  const activeMaterials = getFactoryConfig().materials.filter((m) => m.active);
  const fallback = activeMaterials[0]?.code ?? 'ER708';
  const carcass =
    header.carcassMaterialCode ??
    findMatchingMaterialCode(header.defaultCarcassMaterial) ??
    fallback;
  const door =
    header.doorMaterialCode ??
    findMatchingMaterialCode(header.defaultDoorMaterial) ??
    fallback;
  return { carcassMaterialCode: carcass, doorMaterialCode: door };
}

function formatHeaderMaterialLabel(code: string): string {
  const mat = getFactoryConfig().materials.find((m) => m.code === code);
  if (!mat) return code;
  const shortName = mat.name.startsWith(code) ? mat.name.slice(code.length).trim() : mat.name;
  return shortName ? `${code}_${mat.defaultThicknessMm}mm_${shortName}` : code;
}

function updatePanelListMaterial(
  panels: PanelRecipe[],
  carcassCode: string,
  doorCode: string,
  clearCustomFlag: boolean,
): PanelRecipe[] {
  return panels.map((p) => {
    if (p.material_code === 'LR000') return p;
    if (!clearCustomFlag && p.custom_material) return p;
    const nextCode = isDoorOrCountertopRole(p.part_role) ? doorCode : carcassCode;
    return {
      ...p,
      material_code: nextCode,
      ...(clearCustomFlag ? { custom_material: false } : {}),
    };
  });
}

function updateOverridesMapMaterial(
  overrides: Record<string, PanelRecipe> | undefined,
  carcassCode: string,
  doorCode: string,
  clearCustomFlag: boolean,
): Record<string, PanelRecipe> | undefined {
  if (!overrides) return undefined;
  const next: Record<string, PanelRecipe> = {};
  for (const [k, p] of Object.entries(overrides)) {
    if (p.material_code === 'LR000') {
      next[k] = p;
      continue;
    }
    if (!clearCustomFlag && p.custom_material) {
      next[k] = p;
    } else {
      const nextCode = isDoorOrCountertopRole(p.part_role) ? doorCode : carcassCode;
      next[k] = {
        ...p,
        material_code: nextCode,
        ...(clearCustomFlag ? { custom_material: false } : {}),
      };
    }
  }
  return next;
}

/**
 * Tier 1（全案層級）批次套用板色：
 * - mode = 'inherit_only'：僅套用未單獨調整板色的櫃體與板件（保留 Tier 2 customMaterial 櫃體與 Tier 3 custom_material 單板）
 * - mode = 'override_all'：強制覆蓋全案所有櫃體與所有板件的板色，並重置單櫃/單板覆寫標記
 */
export function applyOrderMaterialCascade(
  order: WorkOrder,
  opts: {
    carcassMaterialCode?: string;
    doorMaterialCode?: string;
    mode: 'inherit_only' | 'override_all';
  },
): WorkOrder {
  const current = resolveOrderMaterialCodes(order.header);
  const nextCarcass = opts.carcassMaterialCode ?? current.carcassMaterialCode;
  const nextDoor = opts.doorMaterialCode ?? current.doorMaterialCode;
  const forceAll = opts.mode === 'override_all';

  const nextHeader: WorkOrderHeader = {
    ...order.header,
    carcassMaterialCode: nextCarcass,
    doorMaterialCode: nextDoor,
    defaultCarcassMaterial: formatHeaderMaterialLabel(nextCarcass),
    defaultDoorMaterial: formatHeaderMaterialLabel(nextDoor),
  };

  const nextUnits: OrderUnit[] = order.units.map((u) => {
    if (!forceAll && u.customMaterial) {
      return u;
    }

    return {
      ...u,
      ...(forceAll ? { customMaterial: false } : {}),
      carcassMaterialCode: nextCarcass,
      doorMaterialCode: nextDoor,
      cabinetConfig: u.cabinetConfig
        ? {
            ...u.cabinetConfig,
            carcassMaterialCode: nextCarcass,
            doorMaterialCode: nextDoor,
          }
        : u.cabinetConfig,
      panelOverrides: updateOverridesMapMaterial(
        u.panelOverrides,
        nextCarcass,
        nextDoor,
        forceAll,
      ),
      directPanels: u.directPanels
        ? updatePanelListMaterial(u.directPanels, nextCarcass, nextDoor, forceAll)
        : u.directPanels,
    };
  });

  return {
    ...order,
    header: nextHeader,
    units: nextUnits,
  };
}

/**
 * Tier 2（全櫃層級）套用或還原板色
 */
export function applyUnitMaterialChange(
  unit: OrderUnit,
  opts: {
    carcassMaterialCode?: string;
    doorMaterialCode?: string;
    clearPanelOverrides?: boolean;
    resetToOrderDefaults?: { carcassMaterialCode: string; doorMaterialCode: string };
  },
): OrderUnit {
  const clearPanelOverrides = Boolean(opts.clearPanelOverrides);
  const baseCarcass =
    opts.resetToOrderDefaults?.carcassMaterialCode ??
    opts.carcassMaterialCode ??
    unit.cabinetConfig?.carcassMaterialCode ??
    unit.carcassMaterialCode ??
    'ER708';
  const baseDoor =
    opts.resetToOrderDefaults?.doorMaterialCode ??
    opts.doorMaterialCode ??
    unit.cabinetConfig?.doorMaterialCode ??
    unit.doorMaterialCode ??
    'ER708';

  const isCustomUnit = opts.resetToOrderDefaults ? false : true;

  return {
    ...unit,
    customMaterial: isCustomUnit,
    carcassMaterialCode: baseCarcass,
    doorMaterialCode: baseDoor,
    cabinetConfig: unit.cabinetConfig
      ? {
          ...unit.cabinetConfig,
          carcassMaterialCode: baseCarcass,
          doorMaterialCode: baseDoor,
        }
      : unit.cabinetConfig,
    panelOverrides: updateOverridesMapMaterial(
      unit.panelOverrides,
      baseCarcass,
      baseDoor,
      clearPanelOverrides,
    ),
    directPanels: unit.directPanels
      ? updatePanelListMaterial(unit.directPanels, baseCarcass, baseDoor, clearPanelOverrides)
      : unit.directPanels,
  };
}

/**
 * Tier 3（各板層級）設定或恢復單板花色
 */
export function applySinglePanelMaterial(
  panel: PanelRecipe,
  materialCode: string,
  customMaterial = true,
): PanelRecipe {
  return {
    ...panel,
    material_code: materialCode,
    custom_material: customMaterial,
  };
}
