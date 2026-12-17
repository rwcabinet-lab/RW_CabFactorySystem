import { describe, expect, it } from 'vitest';
import { buildCabinetPanels } from './cabinetBuilder';
import {
  applyOrderMaterialCascade,
  applySinglePanelMaterial,
  applyUnitMaterialChange,
  resolveOrderMaterialCodes,
} from './materialCascade';
import { createBlankWorkOrder } from './projectStorage';

describe('3-Tier Material Cascade (Order -> Unit -> Panel)', () => {
  it('propagates Tier 1 order colors while preserving Tier 2 unit and Tier 3 panel overrides in inherit_only mode, and overwrites in override_all mode', () => {
    const order = createBlankWorkOrder();
    // Add a second parametric cabinet and a loose_panels unit
    const unit2 = structuredClone(order.units[0]);
    unit2.id = 'u-02';
    unit2.unitIndex = '02';
    unit2.title = '高櫃';
    order.units.push(unit2);

    // Tier 2: customize unit 2 door to AR1386
    order.units[1] = applyUnitMaterialChange(order.units[1], {
      doorMaterialCode: 'AR1386',
    });
    expect(order.units[1].customMaterial).toBe(true);
    expect(order.units[1].cabinetConfig?.doorMaterialCode).toBe('AR1386');

    // Tier 3: customize unit 1 left door (06-DL) to ER642
    const u1Panels = buildCabinetPanels(order.units[0].cabinetConfig!);
    const leftDoor = u1Panels.find((n) => n.recipe.part_id === '06-DL')!.recipe;
    order.units[0].panelOverrides = {
      '06-DL': applySinglePanelMaterial(leftDoor, 'ER642', true),
    };

    // Tier 1 inherit_only: set whole order carcass=ER928, door=ER417
    const cascadedInherit = applyOrderMaterialCascade(order, {
      carcassMaterialCode: 'ER928',
      doorMaterialCode: 'ER417',
      mode: 'inherit_only',
    });

    expect(resolveOrderMaterialCodes(cascadedInherit.header)).toEqual({
      carcassMaterialCode: 'ER928',
      doorMaterialCode: 'ER417',
    });

    // Unit 1 inherited Tier 1 carcass & door, except 06-DL which kept Tier 3 override ER642!
    const builtU1 = buildCabinetPanels(
      cascadedInherit.units[0].cabinetConfig!,
      new Map(Object.entries(cascadedInherit.units[0].panelOverrides!)),
    );
    expect(builtU1.find((n) => n.recipe.part_id === '01-L')!.recipe.material_code).toBe('ER928');
    expect(builtU1.find((n) => n.recipe.part_id === '06-DR')!.recipe.material_code).toBe('ER417');
    expect(builtU1.find((n) => n.recipe.part_id === '06-DL')!.recipe.material_code).toBe('ER642');

    // Unit 2 kept its Tier 2 customMaterial (door AR1386)
    expect(cascadedInherit.units[1].cabinetConfig?.doorMaterialCode).toBe('AR1386');

    // Tier 1 override_all: force-applies ER3730 / ER115 to ALL units & ALL panels
    const cascadedForce = applyOrderMaterialCascade(cascadedInherit, {
      carcassMaterialCode: 'ER3730',
      doorMaterialCode: 'ER115',
      mode: 'override_all',
    });
    expect(cascadedForce.units[1].customMaterial).toBe(false);
    expect(cascadedForce.units[1].cabinetConfig?.carcassMaterialCode).toBe('ER3730');
    expect(cascadedForce.units[1].cabinetConfig?.doorMaterialCode).toBe('ER115');

    const builtU1Force = buildCabinetPanels(
      cascadedForce.units[0].cabinetConfig!,
      new Map(Object.entries(cascadedForce.units[0].panelOverrides!)),
    );
    expect(builtU1Force.find((n) => n.recipe.part_id === '06-DL')!.recipe.material_code).toBe('ER115');
  });
});
