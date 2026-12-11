import { getFeatureDef } from './catalog';
import type { PanelRecipe, PricingBreakdown, PricingLineItem } from './types';

/**
 * 計算板件才數 (1 才 = 300mm x 300mm = 90,000 mm²)，保留 2 位小數顯示
 */
export function calculatePanelCai(lengthMm: number, widthMm: number): number {
  const raw = (lengthMm * widthMm) / 90000;
  return Math.round(raw * 100) / 100;
}

export function calculatePanelPricing(recipe: PanelRecipe): PricingBreakdown {
  const { length, width, thickness } = recipe.dimensions;
  const cai = calculatePanelCai(length, width);
  const items: PricingLineItem[] = [];

  // Base shape special pricing (e.g. BASE_CIRCLE)
  if (recipe.base_shape === 'circle') {
    const circleDef = getFeatureDef('BASE_CIRCLE');
    if (circleDef && circleDef.pricing.mode === 'matrix_lookup') {
      const diameter = Math.max(length, width);
      const tier = circleDef.pricing.tiers.find(
        (t) => diameter >= t.min_size && diameter <= t.max_size,
      );
      const price = tier?.prices_by_thickness[String(thickness)] ?? 0;
      items.push({
        label: circleDef.name,
        mode: '二維查表',
        formula: tier
          ? `直徑 ${diameter}mm (${tier.min_size}~${tier.max_size}) × ${thickness}mm`
          : `超出規格 (${diameter}mm × ${thickness}mm)`,
        amount: price,
      });
    }
  }

  for (const feat of recipe.features) {
    const def = getFeatureDef(feat.feature_code);
    if (!def) continue;

    if (def.pricing.mode === 'per_cai') {
      const billableCai = Math.max(def.pricing.min_cai, Math.ceil(cai));
      const amount = billableCai * def.pricing.unit_price;
      items.push({
        label: def.name,
        mode: '按才計價',
        formula: `max(基本${def.pricing.min_cai}才, 進位 ${Math.ceil(cai)}才) × $${def.pricing.unit_price}`,
        amount,
      });
    } else if (def.pricing.mode === 'per_unit') {
      items.push({
        label: def.name,
        mode: '按式計價',
        formula: `1 式 × $${def.pricing.unit_price}`,
        amount: def.pricing.unit_price,
      });
    }
  }

  const totalMachiningPrice = items.reduce((sum, item) => sum + item.amount, 0);
  return {
    cai,
    items,
    totalMachiningPrice,
  };
}
