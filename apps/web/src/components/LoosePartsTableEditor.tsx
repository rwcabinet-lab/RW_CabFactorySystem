import { EnterCommitInput } from './EnterCommitInput';
import React from 'react';
import {
  Expand,
  FileText,
  Plus,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { OUTSOURCED_VENDOR_PRESETS, THICKNESS_OPTIONS } from '../core/catalog';
import { applyUnitMaterialChange } from '../core/materialCascade';
import { applyHardwareQuickPreset } from '../core/hardware';
import { MaterialPicker } from './MaterialPicker';
import {
  evaluateOversizeCutRule,
  getFormGrainDimensions,
  resolveEffectivePanelRemark,
} from '../core/oversizeRules';
import { getEdgeBorderVisual, makeBandSpec, setBandOnSide } from '../core/orderSplitter';
import type {
  AccessoryBomLine,
  EdgeBandCode,
  EdgeSide,
  OrderUnit,
  OutsourcedBomLine,
  PanelRecipe,
  PanelRole,
} from '../core/types';

interface LoosePartsTableEditorProps {
  unit: OrderUnit;
  computedAccessories: AccessoryBomLine[];
  hasAccessoriesOverride: boolean;
  onUpdateUnit: (nextUnit: OrderUnit) => void;
  onUpdateAccessoriesOverride: (next: AccessoryBomLine[] | undefined) => void;
  onFocusSinglePanel3D: (partId: string) => void;
  onOpenSinglePanel2D: (partId: string) => void;
}

const NEXT_BAND: Record<EdgeBandCode, EdgeBandCode> = {
  none: 'P',
  P: 'A',
  A: 'none',
};

const ROLE_LABELS: Record<PanelRole, string> = {
  filler: '封板/美背/骨料',
  countertop: '檯面 (進檯面單)',
  door: '門板/抽頭 (進門板單)',
  carcass: '櫃身板',
  outsourced: '外購件',
  laminated: '貼合件',
};

export const LoosePartsTableEditor: React.FC<LoosePartsTableEditorProps> = ({
  unit,
  computedAccessories,
  hasAccessoriesOverride,
  onUpdateUnit,
  onUpdateAccessoriesOverride,
  onFocusSinglePanel3D,
  onOpenSinglePanel2D,
}) => {
  const panels = unit.directPanels ?? [];

  const updateMeta = <K extends keyof OrderUnit>(k: K, v: OrderUnit[K]) => {
    onUpdateUnit({ ...unit, [k]: v });
  };

  const updatePanelAt = (idx: number, next: PanelRecipe) => {
    const copy = [...panels];
    copy[idx] = next;
    onUpdateUnit({ ...unit, directPanels: copy });
  };

  const updatePanelGrainDims = (
    idx: number,
    p: PanelRecipe,
    nextGrainLen: number,
    nextCrossWid: number,
  ) => {
    const dimensions =
      p.grain === 'horizontal'
        ? { length: nextCrossWid, width: nextGrainLen, thickness: p.dimensions.thickness }
        : { length: nextGrainLen, width: nextCrossWid, thickness: p.dimensions.thickness };
    updatePanelAt(idx, { ...p, dimensions, custom_dimensions: true });
  };

  const handleAddPanelRow = () => {
    const seq = panels.length + 1;
    const defaultRole: PanelRole =
      unit.kind === 'door_assembly'
        ? 'door'
        : unit.kind === 'design_assembly'
          ? 'filler'
          : 'filler';
    const newPanel: PanelRecipe = {
      part_id: `${unit.unitIndex}-${seq}-${Date.now().toString(36).slice(-3)}`,
      part_name: defaultRole === 'door' ? 'DR門板' : '18mm封板',
      part_role: defaultRole,
      quantity: 1,
      material_code:
        defaultRole === 'door'
          ? unit.doorMaterialCode ?? panels[0]?.material_code ?? 'ER708'
          : unit.carcassMaterialCode ?? panels[0]?.material_code ?? 'ER708',
      base_shape: 'rectangle',
      dimensions: { length: 600, width: 120, thickness: 18 },
      grain: 'vertical',
      has_hinge: defaultRole === 'door',
      has_drilling: false,
      edge_banding:
        defaultRole === 'door'
          ? makeBandSpec('A', 'A', 'A', 'A')
          : makeBandSpec('P', 'P', 'P', 'P'),
      features: [],
      remarks: { auto_remark: `${Number(unit.unitIndex)}-${seq}/` },
    };
    onUpdateUnit({ ...unit, directPanels: [...panels, newPanel] });
  };

  const handleDeletePanelRow = (idx: number) => {
    onUpdateUnit({ ...unit, directPanels: panels.filter((_, i) => i !== idx) });
  };

  // ============================================================================
  // CASE 1: 19_五金配件 容器編輯器
  // ============================================================================
  if (unit.kind === 'hardware_bundle') {
    const handleEditAcc = (idx: number, patch: Partial<AccessoryBomLine>) => {
      const next = computedAccessories.map((line, i) => {
        if (i !== idx) return line;
        const merged = { ...line, ...patch };
        const hasSpare = line.displayFormula.includes('+');
        const spare = hasSpare ? Math.floor(merged.baseQty * 0.1) : 0;
        const total = merged.baseQty + spare;
        return {
          ...merged,
          spareQty: spare,
          totalQty: total,
          displayFormula: hasSpare ? `${merged.baseQty}+${spare}=${total}` : `${total}`,
        };
      });
      onUpdateAccessoriesOverride(next);
    };

    const handleAddAcc = () => {
      const next: AccessoryBomLine = {
        code: 'H42RW_CUSTOM',
        name: '新增五金配件',
        baseQty: 1,
        spareQty: 0,
        totalQty: 1,
        displayFormula: '1',
        remark: '',
      };
      onUpdateAccessoriesOverride([...computedAccessories, next]);
    };

    return (
      <div className="w-full h-full bg-slate-950 overflow-y-auto p-6 text-slate-100 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold">
                {unit.unitIndex}_{unit.title} — 全單《零配件》審單微調工作台
              </h2>
              <p className="text-xs text-slate-400">
                結合件備品自動採用無條件捨去公式（Math.floor(基本數 × 10%)）；可在此直接增刪調整出庫數量
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {hasAccessoriesOverride && (
              <button
                type="button"
                onClick={() => onUpdateAccessoriesOverride(undefined)}
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重算系統自動初值
              </button>
            )}
            <button
              type="button"
              onClick={handleAddAcc}
              className="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              新增五金列
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 overflow-hidden bg-slate-900/60">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
                <th className="py-2.5 px-3 w-12">項次</th>
                <th className="py-2.5 px-3 w-48">五金代號</th>
                <th className="py-2.5 px-3">品名</th>
                <th className="py-2.5 px-3 w-28">基本數</th>
                <th className="py-2.5 px-3 w-32">出貨數量顯示</th>
                <th className="py-2.5 px-3 w-48">備註</th>
                <th className="py-2.5 px-3 w-12" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {computedAccessories.map((item, idx) => (
                <tr key={`${item.code}-${idx}`} className="hover:bg-slate-800/40">
                  <td className="py-2 px-3 font-mono text-slate-400">{idx + 1}</td>
                  <td className="py-2 px-3">
                    <EnterCommitInput
                      type="text"
                      value={item.code}
                      onChange={(e) => handleEditAcc(idx, { code: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-slate-200"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <EnterCommitInput
                      type="text"
                      value={item.name}
                      onChange={(e) => handleEditAcc(idx, { name: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <EnterCommitInput
                      type="number"
                      min={0}
                      value={item.baseQty}
                      onChange={(e) => handleEditAcc(idx, { baseQty: Math.max(0, Number(e.target.value)) })}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-sky-300"
                    />
                  </td>
                  <td className="py-2 px-3 font-mono font-semibold text-emerald-300">
                    {item.displayFormula}
                  </td>
                  <td className="py-2 px-3">
                    <EnterCommitInput
                      type="text"
                      value={item.remark ?? ''}
                      onChange={(e) => handleEditAcc(idx, { remark: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-300"
                    />
                  </td>
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAccessoriesOverride(computedAccessories.filter((_, i) => i !== idx))
                      }
                      className="p-1 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ============================================================================
  // CASE 2: 20_訂購單項目（外購品）容器編輯器
  // ============================================================================
  if (unit.kind === 'outsourced_bundle') {
    const outItems = unit.outsourcedItems ?? [];

    const addPresetOutsourced = (presetIdx: number) => {
      const p = OUTSOURCED_VENDOR_PRESETS[presetIdx];
      const next: OutsourcedBomLine = {
        code: p.code,
        name: `${p.nameTemplate}.(單位:${p.unitLabel})`,
        qty: 1,
        vendor: p.vendor,
        remark: `${p.vendor}. 外購訂購品`,
      };
      onUpdateUnit({ ...unit, outsourcedItems: [...outItems, next] });
    };

    const updateOutAt = (idx: number, patch: Partial<OutsourcedBomLine>) => {
      const copy = outItems.map((it, i) => (i === idx ? { ...it, ...patch } : it));
      onUpdateUnit({ ...unit, outsourcedItems: copy });
    };

    return (
      <div className="w-full h-full bg-slate-950 overflow-y-auto p-6 text-slate-100 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-rose-400" />
            <div>
              <h2 className="text-base font-semibold">
                {unit.unitIndex}_{unit.title} — 《外購品》供應商採購清單
              </h2>
              <p className="text-xs text-slate-400">
                自動綁定預設外購供應商（金華陞／笠玠／中祺／億諠／新弘），核准後可拋轉 ERP 採購單
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value !== '') {
                  addPresetOutsourced(Number(e.target.value));
                  e.target.value = '';
                }
              }}
              className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
            >
              <option value="" disabled>
                ＋ 從常用外購品目錄帶入...
              </option>
              {OUTSOURCED_VENDOR_PRESETS.map((p, idx) => (
                <option key={p.code} value={idx}>
                  [{p.vendor}] {p.nameTemplate}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 overflow-hidden bg-slate-900/60">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
                <th className="py-2.5 px-3 w-36">五金代號</th>
                <th className="py-2.5 px-3">品名與規格</th>
                <th className="py-2.5 px-3 w-20">數量</th>
                <th className="py-2.5 px-3 w-48">供應商備註</th>
                <th className="py-2.5 px-3 w-12" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {outItems.map((it, idx) => (
                <tr key={`${it.code}-${idx}`} className="hover:bg-slate-800/40">
                  <td className="py-2 px-3">
                    <EnterCommitInput
                      type="text"
                      value={it.code}
                      onChange={(e) => updateOutAt(idx, { code: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-slate-200"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <EnterCommitInput
                      type="text"
                      value={it.name}
                      onChange={(e) => updateOutAt(idx, { name: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <EnterCommitInput
                      type="number"
                      min={1}
                      value={it.qty}
                      onChange={(e) => updateOutAt(idx, { qty: Math.max(1, Number(e.target.value)) })}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-amber-300"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <EnterCommitInput
                      type="text"
                      value={it.remark}
                      onChange={(e) => updateOutAt(idx, { remark: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-300"
                    />
                  </td>
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateUnit({
                          ...unit,
                          outsourcedItems: outItems.filter((_, i) => i !== idx),
                        })
                      }
                      className="p-1 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ============================================================================
  // CASE 3: 板件雙模快速連打表格（支援 各式板料 / 設計櫃體 / 門板組件 / 標準櫃明細覆寫）
  // ============================================================================
  return (
    <div className="w-full h-full bg-slate-950 overflow-y-auto p-5 text-slate-100 space-y-4">
      {/* Unit Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/80 border border-slate-800 rounded-lg p-3.5">
        <div className="flex items-center gap-3 flex-wrap text-xs">
          <span className="px-2 py-1 rounded bg-sky-500/20 border border-sky-500/40 font-mono font-bold text-sky-300">
            櫃號 {unit.unitIndex}
          </span>
          <label className="flex items-center gap-1.5">
            <span className="text-slate-400">名稱</span>
            <EnterCommitInput
              type="text"
              value={unit.title}
              onChange={(e) => updateMeta('title', e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100 font-medium w-36"
            />
          </label>
          <label className="flex items-center gap-1">
            <span className="text-slate-400">W</span>
            <EnterCommitInput
              type="number"
              value={unit.widthMm}
              onChange={(e) => updateMeta('widthMm', Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono w-18"
            />
          </label>
          <label className="flex items-center gap-1">
            <span className="text-slate-400">D</span>
            <EnterCommitInput
              type="number"
              value={unit.depthMm}
              onChange={(e) => updateMeta('depthMm', Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono w-18"
            />
          </label>
          <label className="flex items-center gap-1">
            <span className="text-slate-400">H</span>
            <EnterCommitInput
              type="number"
              value={unit.heightMm}
              onChange={(e) => updateMeta('heightMm', Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono w-18"
            />
          </label>
          <label className="flex items-center gap-1">
            <span className="text-slate-400">台數</span>
            <EnterCommitInput
              type="number"
              min={1}
              value={unit.unitQty}
              onChange={(e) => updateMeta('unitQty', Math.max(1, Number(e.target.value)))}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono w-14 text-sky-300"
            />
          </label>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {unit.kind === 'parametric_cabinet' && unit.cabinetConfig && unit.directPanels && (
            <button
              type="button"
              onClick={() => updateMeta('directPanels', undefined)}
              title="清除鎖定明細，改由左側 3D 櫃體參數即時動態拆單"
              className="px-2.5 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              切換為 3D 動態拆單公式
            </button>
          )}
          <button
            type="button"
            onClick={handleAddPanelRow}
            className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            新增板件列
          </button>
        </div>
      </div>

      {/* Tier 2: 非參數化櫃體/容器 全櫃批次板色設定 */}
      <div className="flex flex-wrap items-center gap-3 bg-slate-900/60 border border-slate-800 rounded-lg px-3.5 py-2 text-xs">
        <span className="font-semibold text-sky-300 shrink-0">全櫃板色批次套用 (Tier 2)：</span>
        <div className="flex items-center gap-1.5 min-w-[200px]">
          <span className="text-slate-400 shrink-0">桶身/板料</span>
          <MaterialPicker
            value={unit.carcassMaterialCode ?? panels[0]?.material_code ?? 'ER708'}
            title="設定本櫃桶身/一般板件花色 (Tier 2)"
            onChange={(code) =>
              onUpdateUnit(
                applyUnitMaterialChange(unit, {
                  carcassMaterialCode: code,
                }),
              )
            }
          />
        </div>
        <div className="flex items-center gap-1.5 min-w-[200px]">
          <span className="text-slate-400 shrink-0">門板/檯面</span>
          <MaterialPicker
            value={unit.doorMaterialCode ?? panels[0]?.material_code ?? 'ER708'}
            title="設定本櫃門板/檯面花色 (Tier 2)"
            onChange={(code) =>
              onUpdateUnit(
                applyUnitMaterialChange(unit, {
                  doorMaterialCode: code,
                }),
              )
            }
          />
        </div>
        <button
          type="button"
          onClick={() =>
            onUpdateUnit(
              applyUnitMaterialChange(unit, {
                carcassMaterialCode:
                  unit.carcassMaterialCode ?? panels[0]?.material_code ?? 'ER708',
                doorMaterialCode:
                  unit.doorMaterialCode ?? panels[0]?.material_code ?? 'ER708',
                clearPanelOverrides: true,
              }),
            )
          }
          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px]"
        >
          強制覆寫本櫃所有板列
        </button>
      </div>

      {/* Fast Entry Spreadsheet Table */}
      <div className="rounded-lg border border-slate-800 overflow-x-auto bg-slate-900/50">
        <table className="w-full text-[11px] border-collapse min-w-[1080px]">
          <thead>
            <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
              <th className="py-2 px-2 w-12 text-center">投產</th>
              <th className="py-2 px-2.5 w-36">板料名稱</th>
              <th className="py-2 px-2.5 w-32">分流類別</th>
              <th className="py-2 px-2.5 w-20 text-sky-300">順紋長</th>
              <th className="py-2 px-2.5 w-20">逆紋寬</th>
              <th className="py-2 px-2.5 w-16">厚度</th>
              <th className="py-2 px-2.5 w-14">數量</th>
              <th className="py-2 px-2.5 w-24">材質</th>
              <th className="py-2 px-2.5 w-36">四邊封邊 (上/下/左/右)</th>
              <th className="py-2 px-2.5 w-28">開料下刀預覽</th>
              <th className="py-2 px-2.5">備註 (自動含剖再封/如圖)</th>
              <th className="py-2 px-2.5 w-36 text-center">快設 / 3D / 2D 圖</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {panels.map((p, idx) => {
              const { grainLen, crossWid } = getFormGrainDimensions(p);
              const borders = getEdgeBorderVisual(p);
              const cutSpec = evaluateOversizeCutRule(p);
              const effRemark = resolveEffectivePanelRemark(p);
              const isProduce = p.is_produce !== false;

              return (
                <tr key={p.part_id} className={`hover:bg-slate-800/40 ${!isProduce ? 'opacity-55 bg-slate-950/60' : ''}`}>
                  <td className="py-1.5 px-2 font-mono text-slate-500 text-center">
                    <label className="inline-flex items-center gap-1 cursor-pointer" title="勾選投產；取消為 3D 幽靈參照，不進拆單表與 CNC">
                      <EnterCommitInput
                        type="checkbox"
                        checked={isProduce}
                        onChange={(e) => updatePanelAt(idx, { ...p, is_produce: e.target.checked })}
                        className="accent-emerald-500"
                      />
                      <span className="text-[10px]">{idx + 1}</span>
                    </label>
                  </td>
                  <td className="py-1.5 px-2.5">
                    <div className="flex items-center gap-1">
                      <EnterCommitInput
                        type="text"
                        value={p.part_name}
                        onChange={(e) => updatePanelAt(idx, { ...p, part_name: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                      />
                      {p.part_role === 'door' && (
                        <button
                          type="button"
                          title="切換斜把手 ◣ 標記"
                          onClick={() =>
                            updatePanelAt(idx, {
                              ...p,
                              is_bevel_handle: !p.is_bevel_handle,
                              has_shaping: !p.is_bevel_handle ? true : p.has_shaping,
                            })
                          }
                          className={`px-1.5 py-1 rounded border text-[10px] ${
                            p.is_bevel_handle
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                              : 'bg-slate-900 border-slate-700 text-slate-500'
                          }`}
                        >
                          ◣
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="py-1.5 px-2.5">
                    <select
                      value={p.part_role}
                      onChange={(e) => {
                        const role = e.target.value as PanelRole;
                        updatePanelAt(idx, { ...p, part_role: role });
                      }}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                    >
                      {(['filler', 'countertop', 'door', 'carcass', 'outsourced'] as PanelRole[]).map(
                        (r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ),
                      )}
                    </select>
                  </td>
                  <td className="py-1.5 px-2.5">
                    <EnterCommitInput
                      type="number"
                      min={1}
                      value={grainLen}
                      onChange={(e) =>
                        updatePanelGrainDims(idx, p, Math.max(1, Number(e.target.value)), crossWid)
                      }
                      className="w-full bg-slate-950 border border-sky-500/40 rounded px-1.5 py-1 font-mono text-sky-200"
                    />
                  </td>
                  <td className="py-1.5 px-2.5">
                    <EnterCommitInput
                      type="number"
                      min={1}
                      value={crossWid}
                      onChange={(e) =>
                        updatePanelGrainDims(idx, p, grainLen, Math.max(1, Number(e.target.value)))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 font-mono text-slate-200"
                    />
                  </td>
                  <td className="py-1.5 px-2.5">
                    <select
                      value={p.dimensions.thickness}
                      onChange={(e) => {
                        const nextT = Number(e.target.value);
                        updatePanelAt(idx, {
                          ...p,
                          dimensions: { ...p.dimensions, thickness: nextT },
                          lamination:
                            nextT >= 25
                              ? {
                                  is_laminated: true,
                                  face_thickness: 8,
                                  face_deduction: 1,
                                  cut_allowance: 20,
                                  core_source: 'offcut_fill',
                                }
                              : undefined,
                        });
                      }}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-1 font-mono text-slate-200"
                    >
                      {THICKNESS_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1.5 px-2.5">
                    <EnterCommitInput
                      type="number"
                      min={1}
                      value={p.quantity ?? 1}
                      onChange={(e) =>
                        updatePanelAt(idx, { ...p, quantity: Math.max(1, Number(e.target.value)) })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 font-mono text-slate-200"
                    />
                  </td>
                  <td className="py-1.5 px-2.5 min-w-[120px]">
                    <div className="flex items-center gap-1">
                      <MaterialPicker
                        compact
                        value={p.material_code}
                        requiredThicknessMm={p.dimensions.thickness}
                        title={`選擇 [${p.part_name}] 板色 (Tier 3 各板)`}
                        onChange={(code) =>
                          updatePanelAt(idx, {
                            ...p,
                            material_code: code,
                            custom_material: true,
                          })
                        }
                      />
                      {p.custom_material && (
                        <span
                          title="已單板個別指定板色"
                          className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                        />
                      )}
                    </div>
                  </td>
                  <td className="py-1.5 px-2.5">
                    <div className="flex items-center gap-1">
                      {(['top', 'bottom', 'left', 'right'] as EdgeSide[]).map((side) => {
                        const code = borders[side];
                        return (
                          <button
                            key={side}
                            type="button"
                            onClick={() =>
                              updatePanelAt(idx, {
                                ...p,
                                edge_banding: setBandOnSide(p.edge_banding, side, NEXT_BAND[code]),
                              })
                            }
                            title={`點擊切換 ${side} 封邊 (無 -> P -> A)`}
                            className={`w-7 py-0.5 rounded font-mono text-[10px] border ${
                              code === 'A'
                                ? 'bg-slate-100 text-slate-950 font-bold border-white'
                                : code === 'P'
                                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                                  : 'bg-slate-950 text-slate-500 border-slate-800'
                            }`}
                          >
                            {code === 'none' ? '0' : code}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td className="py-1.5 px-2.5 font-mono">
                    {p.dimensions.thickness >= 25 ? (
                      <span className="text-purple-300 text-[10px]">
                        貼合套板 +20mm
                      </span>
                    ) : cutSpec.is_oversized ? (
                      <span className="text-amber-300 font-semibold" title={cutSpec.oversize_reason}>
                        {cutSpec.grain_length}×{cutSpec.cross_width} (加大)
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        {cutSpec.grain_length}×{cutSpec.cross_width}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 px-2.5">
                    <EnterCommitInput
                      type="text"
                      placeholder={effRemark || '輸入人工備註...'}
                      value={p.remarks?.manual_override_remark ?? p.remarks?.auto_remark ?? ''}
                      onChange={(e) =>
                        updatePanelAt(idx, {
                          ...p,
                          remarks: {
                            ...p.remarks,
                            manual_override_remark: e.target.value,
                          },
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200"
                    />
                  </td>
                  <td className="py-1.5 px-2.5">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        title="一鍵加上左右兩端 K1 固隔結合五金（免建虛擬側板）"
                        onClick={() => updatePanelAt(idx, applyHardwareQuickPreset(p, 'k1_both_ends'))}
                        className="px-1.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-mono text-[10px]"
                      >
                        K1
                      </button>
                      <button
                        type="button"
                        title="一鍵加上 8mm 背板嵌溝（代號 8，實寬 10×深 6.1）"
                        onClick={() => updatePanelAt(idx, applyHardwareQuickPreset(p, 'back_groove_8mm'))}
                        className="px-1.5 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-300 text-[10px]"
                      >
                        溝
                      </button>
                      <button
                        type="button"
                        title="切入 3D 單板聚焦加工 (新增切角/挖孔/導R/洗溝)"
                        onClick={() => onFocusSinglePanel3D(p.part_id)}
                        className="px-1.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 flex items-center gap-0.5"
                      >
                        <Expand className="w-3 h-3" />
                        <span>3D</span>
                      </button>
                      <button
                        type="button"
                        title="檢視 2D 施工平面圖"
                        onClick={() => onOpenSinglePanel2D(p.part_id)}
                        className="px-1.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 flex items-center gap-0.5"
                      >
                        <FileText className="w-3 h-3" />
                        <span>圖</span>
                      </button>
                      <button
                        type="button"
                        title="刪除板件"
                        onClick={() => handleDeletePanelRow(idx)}
                        className="p-1 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
