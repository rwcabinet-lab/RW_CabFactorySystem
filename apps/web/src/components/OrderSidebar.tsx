import React, { useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  DoorOpen,
  FilePlus2,
  FileSpreadsheet,
  FolderKanban,
  FolderOpen,
  Package,
  Palette,
  Plus,
  Save,
  ShoppingBag,
  Trash2,
  Wrench,
} from 'lucide-react';
import { CABINET_PRESETS } from '../core/cabinetBuilder';
import { resolveOrderMaterialCodes } from '../core/materialCascade';
import { makeBandSpec } from '../core/orderSplitter';
import type { OrderUnit, OrderUnitKind, WorkOrder, WorkOrderHeader } from '../core/types';
import { MaterialPicker } from './MaterialPicker';
import { EnterCommitInput } from './EnterCommitInput';

interface OrderSidebarProps {
  order: WorkOrder;
  totalUnitsCount: number;
  totalCai: number;
  totalWeightKg: number;
  selectedUnitId: string;
  isDirty?: boolean;
  activeFileName?: string | null;
  onSelectUnit: (unitId: string) => void;
  onUpdateHeader: (header: WorkOrderHeader) => void;
  onAddUnit: (unit: OrderUnit) => void;
  onDeleteUnit: (unitId: string) => void;
  onNewProject: () => void;
  onOpenProjectFile: (file: File) => void;
  onSaveProject: (saveAs?: boolean) => void;
  onOpenFormsPreview: () => void;
  onApplyOrderMaterial: (opts: {
    carcassMaterialCode?: string;
    doorMaterialCode?: string;
    mode: 'inherit_only' | 'override_all';
  }) => void;
}

const KIND_BADGE: Record<OrderUnitKind, { label: string; cls: string }> = {
  parametric_cabinet: { label: '3D櫃', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
  loose_panels: { label: '板料', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  design_assembly: { label: '設計', cls: 'bg-purple-500/20 text-purple-300 border-purple-500/40' },
  door_assembly: { label: '門組', cls: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' },
  hardware_bundle: { label: '五金', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  outsourced_bundle: { label: '外購', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
};

export const OrderSidebar: React.FC<OrderSidebarProps> = ({
  order,
  totalUnitsCount,
  totalCai,
  totalWeightKg,
  selectedUnitId,
  isDirty = false,
  activeFileName,
  onSelectUnit,
  onUpdateHeader,
  onAddUnit,
  onDeleteUnit,
  onNewProject,
  onOpenProjectFile,
  onSaveProject,
  onOpenFormsPreview,
  onApplyOrderMaterial,
}) => {
  const [showHeaderEdit, setShowHeaderEdit] = useState(false);
  const [showOrderMaterials, setShowOrderMaterials] = useState(true);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const nextIndexStr = String(order.units.length + 1).padStart(2, '0');
  const orderMats = resolveOrderMaterialCodes(order.header);

  const handleCreateUnit = (kind: OrderUnitKind) => {
    const id = `u-${Date.now().toString(36)}`;
    if (kind === 'parametric_cabinet') {
      const cfg = structuredClone(CABINET_PRESETS.base_double_door.config);
      cfg.carcassMaterialCode = orderMats.carcassMaterialCode;
      cfg.doorMaterialCode = orderMats.doorMaterialCode;
      onAddUnit({
        id,
        unitIndex: nextIndexStr,
        title: '基本櫃',
        kind,
        widthMm: 800,
        depthMm: 560,
        heightMm: 720,
        unitQty: 1,
        carcassMaterialCode: orderMats.carcassMaterialCode,
        doorMaterialCode: orderMats.doorMaterialCode,
        cabinetConfig: cfg,
      });
    } else if (kind === 'loose_panels') {
      onAddUnit({
        id,
        unitIndex: nextIndexStr,
        title: '各式板料',
        kind,
        widthMm: 888,
        depthMm: 888,
        heightMm: 888,
        unitQty: 1,
        carcassMaterialCode: orderMats.carcassMaterialCode,
        doorMaterialCode: orderMats.doorMaterialCode,
        directPanels: [
          {
            part_id: `${nextIndexStr}-1`,
            part_name: '18mm封板',
            part_role: 'filler',
            quantity: 1,
            material_code: orderMats.carcassMaterialCode,
            base_shape: 'rectangle',
            dimensions: { length: 600, width: 100, thickness: 18 },
            grain: 'vertical',
            edge_banding: makeBandSpec('P', 'P', 'P', 'P'),
            features: [],
            remarks: { auto_remark: `${nextIndexStr}-1/收口封板` },
          },
        ],
      });
    } else if (kind === 'design_assembly') {
      onAddUnit({
        id,
        unitIndex: nextIndexStr,
        title: '設計櫃體',
        kind,
        widthMm: 600,
        depthMm: 560,
        heightMm: 720,
        unitQty: 1,
        carcassMaterialCode: orderMats.carcassMaterialCode,
        doorMaterialCode: orderMats.doorMaterialCode,
        directPanels: [
          {
            part_id: `${nextIndexStr}-1`,
            part_name: '30MM檯面',
            part_role: 'countertop',
            quantity: 1,
            material_code: orderMats.doorMaterialCode,
            base_shape: 'rectangle',
            dimensions: { length: 300, width: 900, thickness: 30 },
            grain: 'horizontal',
            lamination: {
              is_laminated: true,
              face_thickness: 8,
              face_deduction: 1,
              cut_allowance: 20,
              core_source: 'offcut_fill',
            },
            edge_banding: makeBandSpec('A', 'A', 'A', 'A'),
            features: [],
            remarks: { auto_remark: `${nextIndexStr}-1/開放層板` },
          },
        ],
      });
    } else if (kind === 'door_assembly') {
      onAddUnit({
        id,
        unitIndex: nextIndexStr,
        title: '門板組件',
        kind,
        widthMm: 600,
        depthMm: 18,
        heightMm: 2100,
        unitQty: 1,
        carcassMaterialCode: orderMats.carcassMaterialCode,
        doorMaterialCode: orderMats.doorMaterialCode,
        directPanels: [
          {
            part_id: `${nextIndexStr}-1`,
            part_name: 'DR門板',
            part_role: 'door',
            quantity: 1,
            material_code: orderMats.doorMaterialCode,
            base_shape: 'rectangle',
            dimensions: { length: 2096, width: 596, thickness: 18 },
            grain: 'vertical',
            has_hinge: true,
            has_drilling: false,
            edge_banding: makeBandSpec('A', 'A', 'A', 'A'),
            features: [],
            remarks: { auto_remark: '↓78 ↓720 ↑720 ↑78' },
          },
        ],
      });
    } else if (kind === 'hardware_bundle') {
      onAddUnit({
        id,
        unitIndex: nextIndexStr,
        title: '五金配件',
        kind,
        widthMm: 888,
        depthMm: 888,
        heightMm: 100,
        unitQty: 1,
      });
    } else {
      onAddUnit({
        id,
        unitIndex: nextIndexStr,
        title: '訂購單項目',
        kind: 'outsourced_bundle',
        widthMm: 888,
        depthMm: 888,
        heightMm: 100,
        unitQty: 1,
        outsourcedItems: [],
      });
    }
    setShowAddMenu(false);
  };

  const h = order.header;
  const setH = <K extends keyof WorkOrderHeader>(k: K, v: WorkOrderHeader[K]) => {
    onUpdateHeader({ ...h, [k]: v });
  };

  return (
    <aside className="w-64 shrink-0 bg-slate-950 border-r border-slate-800 flex flex-col h-full overflow-hidden text-xs">
      {/* WorkOrder Summary Card */}
      <div className="p-3 border-b border-slate-800 bg-slate-900/70 space-y-2">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 font-semibold text-slate-100 truncate">
            <FolderKanban className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="truncate">訂單工作台</span>
            {isDirty && (
              <span
                title="尚有未儲存變更（Ctrl+S 存檔）"
                className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
              />
            )}
          </div>
        </div>

        {/* File Operations: New / Open / Save */}
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={onNewProject}
            title="建立新的空白專案工單"
            className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center justify-center gap-1 transition"
          >
            <FilePlus2 className="w-3 h-3 text-sky-400" />
            <span>開新檔</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="開啟已儲存的專案檔 (.rwproj.json / .json)"
            className="px-1.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center justify-center gap-1 transition"
          >
            <FolderOpen className="w-3 h-3 text-amber-400" />
            <span>開啟</span>
          </button>
          <button
            type="button"
            onClick={() => onSaveProject(false)}
            title="儲存專案檔 (Ctrl+S)"
            className={`px-1.5 py-1 rounded border text-[11px] font-medium flex items-center justify-center gap-1 transition ${
              isDirty
                ? 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400 text-sky-200'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
          >
            <Save className="w-3 h-3 text-emerald-400" />
            <span>存檔</span>
          </button>
          <EnterCommitInput
            ref={fileInputRef}
            type="file"
            accept=".json,.rwproj.json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onOpenProjectFile(file);
                e.target.value = '';
              }
            }}
          />
        </div>
        {activeFileName && (
          <div className="text-[10px] font-mono text-slate-400 truncate" title={activeFileName}>
            檔案：{activeFileName}
          </div>
        )}

        <div className="rounded bg-slate-950/90 border border-slate-800 p-2 space-y-1">
          <div className="font-mono text-[11px] text-sky-300 truncate">{h.orderId}</div>
          <div className="text-[11px] text-slate-200 font-medium truncate" title={h.projectName}>
            {h.projectName}
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-800/80">
            <span>共 {totalUnitsCount} 台</span>
            <span className="font-mono text-emerald-300">{totalCai.toFixed(2)} 材</span>
            <span className="font-mono text-amber-300">{totalWeightKg.toFixed(1)} KG</span>
          </div>
        </div>

        {/* Tier 1: 全案板色批次設定 */}
        <div className="rounded bg-slate-950/90 border border-slate-800 p-2 space-y-1.5">
          <button
            type="button"
            onClick={() => setShowOrderMaterials((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-sky-300"
          >
            <span className="flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5" />
              全案預設板色 (Tier 1)
            </span>
            {showOrderMaterials ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {showOrderMaterials && (
            <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
              <div className="space-y-0.5">
                <span className="text-[10px] text-slate-400 block">全案桶身花色</span>
                <MaterialPicker
                  value={orderMats.carcassMaterialCode}
                  title="選擇全案桶身花色 (Tier 1)"
                  onChange={(code) =>
                    onApplyOrderMaterial({
                      carcassMaterialCode: code,
                      mode: 'inherit_only',
                    })
                  }
                />
              </div>
              <div className="space-y-0.5">
                <span className="text-[10px] text-slate-400 block">全案門板 / 檯面花色</span>
                <MaterialPicker
                  value={orderMats.doorMaterialCode}
                  title="選擇全案門板/檯面花色 (Tier 1)"
                  onChange={(code) =>
                    onApplyOrderMaterial({
                      doorMaterialCode: code,
                      mode: 'inherit_only',
                    })
                  }
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  onApplyOrderMaterial({
                    carcassMaterialCode: orderMats.carcassMaterialCode,
                    doorMaterialCode: orderMats.doorMaterialCode,
                    mode: 'override_all',
                  })
                }
                title="將全案桶身/門板花色強制套用到所有櫃體與所有單板（清除個別櫃/板覆寫）"
                className="w-full px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 text-[10px] font-medium transition"
              >
                強制套用全案所有櫃體與單板
              </button>
            </div>
          )}
        </div>

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setShowHeaderEdit((v) => !v)}
            className="flex-1 px-2 py-1.5 rounded bg-slate-800 hover:bg-slate-750 border border-slate-700 text-slate-200 flex items-center justify-center gap-1 text-[11px]"
          >
            {showHeaderEdit ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            表頭資訊
          </button>
          <button
            type="button"
            onClick={onOpenFormsPreview}
            className="flex-1 px-2 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center justify-center gap-1 text-[11px] transition"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            輸出表單
          </button>
        </div>

        {showHeaderEdit && (
          <div className="space-y-1.5 pt-2 border-t border-slate-800 max-h-60 overflow-y-auto pr-1">
            {[
              { label: '工作單號', key: 'orderId' as const },
              { label: '工地名稱', key: 'projectName' as const },
              { label: '客戶名稱', key: 'customerName' as const },
              { label: '拆單人員', key: 'splitterStaff' as const },
              { label: '對圖電話', key: 'contactPhone' as const },
              { label: '交貨日期', key: 'dueDate' as const },
              { label: '門板色號', key: 'defaultDoorMaterial' as const },
              { label: '桶身材質', key: 'defaultCarcassMaterial' as const },
              { label: '送貨地址', key: 'deliveryAddress' as const },
              { label: '整單備註', key: 'orderRemark' as const },
            ].map((f) => (
              <label key={f.key} className="block space-y-0.5">
                <span className="text-[10px] text-slate-400">{f.label}</span>
                <EnterCommitInput
                  type="text"
                  value={h[f.key]}
                  onChange={(e) => setH(f.key, e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100"
                />
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Add Unit Toolbar */}
      <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between relative">
        <span className="text-[11px] font-medium text-slate-400">
          櫃體與虛擬容器 ({order.units.length})
        </span>
        <button
          type="button"
          onClick={() => setShowAddMenu((m) => !m)}
          className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-[11px] flex items-center gap-1"
        >
          <Plus className="w-3 h-3" />
          新增櫃/容器
        </button>

        {showAddMenu && (
          <div className="absolute right-2 top-9 z-30 w-52 rounded-lg bg-slate-900 border border-slate-700 shadow-2xl p-1.5 space-y-1">
            {[
              { kind: 'parametric_cabinet' as const, icon: Box, title: '標準 3D 參數櫃體' },
              { kind: 'loose_panels' as const, icon: FileSpreadsheet, title: '各式板料 (收口/封板)' },
              { kind: 'design_assembly' as const, icon: Package, title: '設計櫃體 (美背/骨料/檯面)' },
              { kind: 'door_assembly' as const, icon: DoorOpen, title: '門板組件 (單出門片)' },
              { kind: 'hardware_bundle' as const, icon: Wrench, title: '五金配件容器' },
              { kind: 'outsourced_bundle' as const, icon: ShoppingBag, title: '訂購單項目 (外購品)' },
            ].map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.kind}
                  type="button"
                  onClick={() => handleCreateUnit(opt.kind)}
                  className="w-full px-2.5 py-1.5 rounded hover:bg-slate-800 text-left text-slate-200 flex items-center gap-2 text-[11px]"
                >
                  <Icon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>{opt.title}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Unit List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {order.units.map((u) => {
          const active = u.id === selectedUnitId;
          const badge = KIND_BADGE[u.kind];
          return (
            <div
              key={u.id}
              onClick={() => onSelectUnit(u.id)}
              className={`group px-2.5 py-2 rounded-md border cursor-pointer transition flex items-center justify-between gap-1.5 ${
                active
                  ? 'bg-sky-500/15 border-sky-500 text-slate-100'
                  : 'bg-slate-900/50 border-slate-800/90 text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] font-bold text-sky-400">
                    {u.unitIndex}
                  </span>
                  <span className="font-medium truncate">{u.title}</span>
                  <span className={`px-1 py-0.2 text-[9px] rounded border ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
                <div className="font-mono text-[10px] text-slate-500 mt-0.5 truncate">
                  W{u.widthMm}×D{u.depthMm}×H{u.heightMm} = {u.unitQty}
                </div>
              </div>

              {order.units.length > 1 && (
                <button
                  type="button"
                  title="刪除此櫃"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteUnit(u.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 transition"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};
