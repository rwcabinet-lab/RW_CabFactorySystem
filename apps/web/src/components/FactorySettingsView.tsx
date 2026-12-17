import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  History,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Ruler,
  Save,
  Scissors,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import { calculateOrderConsumption } from '../core/consumption';
import {
  buildMaterialsTemplateWorkbookBytes,
  exportFactoryConfigToExcelBytes,
  mergeImportedMaterials,
  parseMaterialsFromWorkbookBuffer,
} from '../core/materialExcelImport';
import {
  createDefaultFactoryConfig,
  fetchConfigAuditLogsApi,
  resetFactoryConfigApi,
  saveConfigSectionToApi,
  setFactoryConfig,
  type ConfigAuditLogEntry,
  type EdgeBandingRule,
  type FactoryConfig,
  type HardwareAccessoryRule,
  type MaterialConfigItem,
  type OutsourcedPresetConfig,
} from '../core/factoryConfig';
import type { MachiningFeatureDef, WorkOrder } from '../core/types';
import { EnterCommitInput } from './EnterCommitInput';

type SettingsTabId = 'materials' | 'edgeBanding' | 'hardware' | 'machining' | 'audit';

interface FactorySettingsViewProps {
  config: FactoryConfig;
  backendOnline: boolean;
  currentOrder: WorkOrder;
  onRefreshFromBackend: () => Promise<void>;
}

const THICKNESS_PRESETS = [8, 12, 18, 19, 25, 30, 40, 50];
const MATERIAL_THICKNESS_PRESETS = [8, 9, 18, 19, 25, 30, 36, 40, 50];

export const FactorySettingsView: React.FC<FactorySettingsViewProps> = ({
  config,
  backendOnline,
  currentOrder,
  onRefreshFromBackend,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('materials');
  const [draft, setDraft] = useState<FactoryConfig>(() => structuredClone(config));
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [auditLogs, setAuditLogs] = useState<ConfigAuditLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Tab 1 (板色) 條件篩選與 Excel 匯入狀態
  const [matSearch, setMatSearch] = useState('');
  const [matThicknessFilter, setMatThicknessFilter] = useState<'all' | number>('all');
  const [matActiveFilter, setMatActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [excelImportMode, setExcelImportMode] = useState<'upsert' | 'replace'>('upsert');
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(structuredClone(config));
  }, [config]);

  useEffect(() => {
    if (!statusMsg) return;
    const t = window.setTimeout(() => setStatusMsg(null), 3500);
    return () => window.clearTimeout(t);
  }, [statusMsg]);

  const loadAuditLogs = async () => {
    if (!backendOnline) return;
    setLoadingLogs(true);
    try {
      const logs = await fetchConfigAuditLogsApi(50);
      setAuditLogs(logs);
    } catch {
      // ignore offline
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'audit') {
      void loadAuditLogs();
    }
  }, [activeTab, backendOnline]);

  const liveConsumption = useMemo(
    () => calculateOrderConsumption(currentOrder, draft),
    [currentOrder, draft],
  );

  const filteredMaterials = useMemo(() => {
    const q = matSearch.trim().toLowerCase();
    return draft.materials
      .map((m, idx) => ({ m, idx }))
      .filter(({ m }) => {
        if (q && !m.code.toLowerCase().includes(q) && !m.name.toLowerCase().includes(q)) {
          return false;
        }
        if (
          matThicknessFilter !== 'all' &&
          !m.supportedThicknesses.includes(matThicknessFilter)
        ) {
          return false;
        }
        if (matActiveFilter === 'active' && !m.active) return false;
        if (matActiveFilter === 'inactive' && m.active) return false;
        return true;
      });
  }, [draft.materials, matSearch, matThicknessFilter, matActiveFilter]);

  const handleDownloadMaterialTemplate = () => {
    const bytes = buildMaterialsTemplateWorkbookBytes();
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([ab], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '板色批次匯入範本.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportMaterialExcel = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const { items, errors } = parseMaterialsFromWorkbookBuffer(buf);
      if (items.length === 0) {
        setStatusMsg({
          ok: false,
          text: errors[0] ?? 'Excel 檔案內無可匯入的板色資料',
        });
        return;
      }
      const merged = mergeImportedMaterials(draft.materials, items, excelImportMode);
      setDraft((prev) => ({ ...prev, materials: merged.next }));
      const errNote = errors.length > 0 ? `（略過 ${errors.length} 列）` : '';
      setStatusMsg({
        ok: true,
        text:
          excelImportMode === 'replace'
            ? `已從 Excel 取代為 ${merged.added} 筆板色${errNote}，請點擊「儲存本頁至資料庫」`
            : `Excel 匯入完成：新增 ${merged.added} 筆、更新 ${merged.updated} 筆${errNote}，請點擊「儲存本頁至資料庫」`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? `Excel 解析失敗：${err.message}` : 'Excel 解析失敗',
      });
    }
  };

  const handleExportDatabase = () => {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    if (backendOnline) {
      const a = document.createElement('a');
      a.href = '/api/config/export-db';
      a.download = `rw_cab_factory_${dateStr}.sqlite`;
      a.click();
      setStatusMsg({ ok: true, text: '已開始下載 SQLite 資料庫備份 (.sqlite)' });
      return;
    }
    const blob = new Blob([JSON.stringify(draft, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rw_cab_factory_config_${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg({ ok: true, text: '後端離線中，已匯出 JSON 參數備份檔' });
  };

  const handleExportExcel = () => {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const bytes = exportFactoryConfigToExcelBytes(draft);
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([ab], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rw_cab_factory_${dateStr}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg({ ok: true, text: '已匯出完整參數 Excel 檔 (.xlsx)' });
  };

  const handleSaveSection = async (
    section: 'materials' | 'edgeBanding' | 'hardware' | 'machining',
  ) => {
    setSaving(true);
    try {
      if (backendOnline) {
        await saveConfigSectionToApi(section, draft);
        setStatusMsg({ ok: true, text: '已寫入 SQLite 資料庫並同步套用至全系統' });
      } else {
        const next: FactoryConfig = {
          ...draft,
          version: draft.version + 1,
          updatedAt: new Date().toISOString(),
        };
        setFactoryConfig(next);
        setStatusMsg({ ok: true, text: '已套用至本機快取（後端離線中，啟動 API 後可同步）' });
      }
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? `儲存失敗：${err.message}` : '儲存失敗',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetSection = async (
    section: 'all' | 'materials' | 'edgeBanding' | 'hardware' | 'machining',
  ) => {
    setSaving(true);
    try {
      if (backendOnline) {
        const resetCfg = await resetFactoryConfigApi(section);
        setDraft(structuredClone(resetCfg));
        setStatusMsg({ ok: true, text: '已還原預設參數並寫入 SQLite' });
      } else {
        const def = createDefaultFactoryConfig();
        const next: FactoryConfig = {
          ...draft,
          version: draft.version + 1,
          updatedAt: new Date().toISOString(),
          materials: section === 'all' || section === 'materials' ? def.materials : draft.materials,
          edgeBanding:
            section === 'all' || section === 'edgeBanding' ? def.edgeBanding : draft.edgeBanding,
          hardware: section === 'all' || section === 'hardware' ? def.hardware : draft.hardware,
          machining: section === 'all' || section === 'machining' ? def.machining : draft.machining,
        };
        setFactoryConfig(next);
        setDraft(structuredClone(next));
        setStatusMsg({ ok: true, text: '已還原預設參數（本機模式）' });
      }
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? `還原失敗：${err.message}` : '還原失敗',
      });
    } finally {
      setSaving(false);
    }
  };

  // ============================================================================
  // Updaters
  // ============================================================================

  const updateMaterial = (idx: number, patch: Partial<MaterialConfigItem>) => {
    setDraft((prev) => ({
      ...prev,
      materials: prev.materials.map((m, i) => (i === idx ? { ...m, ...patch } : m)),
    }));
  };

  const addMaterial = () => {
    const seq = draft.materials.length + 1;
    const code = `ER9${String(seq).padStart(2, '0')}`;
    const item: MaterialConfigItem = {
      code,
      name: `${code} 自訂新花色 (ST9)`,
      textureCode: 'ST9',
      defaultThicknessMm: 18,
      supportedThicknesses: [8, 18, 25, 30, 40],
      sheetLengthMm: 2800,
      sheetWidthMm: 2070,
      unitPricePerCai: 90,
      weightPerCaiKg: 1.2,
      colorHex: '#cbd5e1',
      grainColorHex: '#94a3b8',
      hasGrain: true,
      active: true,
    };
    setDraft((prev) => ({ ...prev, materials: [...prev.materials, item] }));
  };

  const removeMaterial = (idx: number) => {
    if (draft.materials.length <= 1) return;
    setDraft((prev) => ({
      ...prev,
      materials: prev.materials.filter((_, i) => i !== idx),
    }));
  };

  const updateEdgeRule = (idx: number, patch: Partial<EdgeBandingRule>) => {
    setDraft((prev) => ({
      ...prev,
      edgeBanding: {
        ...prev.edgeBanding,
        rules: prev.edgeBanding.rules.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
      },
    }));
  };

  const addEdgeRule = () => {
    const seq = draft.edgeBanding.rules.length + 1;
    const rule: EdgeBandingRule = {
      code: `C${seq}`,
      label: `自訂封邊規格 ${seq}`,
      materialPrefix: `C${seq}3`,
      thicknessMm: 1.0,
      deductionMm: 0.5,
      trimWastePerEdgeMm: 40,
      rollLengthM: 100,
      pricePerMeter: 20,
    };
    setDraft((prev) => ({
      ...prev,
      edgeBanding: { ...prev.edgeBanding, rules: [...prev.edgeBanding.rules, rule] },
    }));
  };

  const updateAccessory = (idx: number, patch: Partial<HardwareAccessoryRule>) => {
    setDraft((prev) => ({
      ...prev,
      hardware: {
        ...prev.hardware,
        accessories: prev.hardware.accessories.map((a, i) => (i === idx ? { ...a, ...patch } : a)),
      },
    }));
  };

  const addAccessory = () => {
    const seq = draft.hardware.accessories.length + 1;
    const acc: HardwareAccessoryRule = {
      code: `H42RW_CUST_${String(seq).padStart(3, '0')}`,
      name: '自訂五金配件',
      category: 'fastener',
      unit: '個',
      spareRate: 0.1,
      packSize: 1,
      unitPrice: 10,
    };
    setDraft((prev) => ({
      ...prev,
      hardware: { ...prev.hardware, accessories: [...prev.hardware.accessories, acc] },
    }));
  };

  const removeAccessory = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      hardware: {
        ...prev.hardware,
        accessories: prev.hardware.accessories.filter((_, i) => i !== idx),
      },
    }));
  };

  const updateOutsourcedPreset = (idx: number, patch: Partial<OutsourcedPresetConfig>) => {
    setDraft((prev) => ({
      ...prev,
      hardware: {
        ...prev.hardware,
        outsourcedPresets: prev.hardware.outsourcedPresets.map((o, i) =>
          i === idx ? { ...o, ...patch } : o,
        ),
      },
    }));
  };

  const addOutsourcedPreset = () => {
    const seq = draft.hardware.outsourcedPresets.length + 1;
    setDraft((prev) => ({
      ...prev,
      hardware: {
        ...prev.hardware,
        outsourcedPresets: [
          ...prev.hardware.outsourcedPresets,
          {
            code: `H42RW_order${String(seq).padStart(3, '0')}`,
            nameTemplate: '新外購訂製項目',
            vendor: '預設廠商',
            unitLabel: '個',
            unitPrice: 100,
          },
        ],
      },
    }));
  };

  const updateFeature = (idx: number, updater: (f: MachiningFeatureDef) => MachiningFeatureDef) => {
    setDraft((prev) => ({
      ...prev,
      machining: {
        ...prev.machining,
        features: prev.machining.features.map((f, i) => (i === idx ? updater(f) : f)),
      },
    }));
  };

  return (
    <div className="h-full flex flex-col bg-slate-900 text-slate-100 overflow-hidden">
      {/* Top Bar */}
      <div className="px-5 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-300">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-100">
                工廠參數主檔設定中心（板色 / 五金 / 封邊 / 加工）
              </h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium border flex items-center gap-1 ${
                  backendOnline
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}
              >
                {backendOnline ? (
                  <>
                    <CheckCircle2 className="w-3 h-3" /> SQLite 已連線 (v{config.version})
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3 h-3" /> 離線本機快取模式
                  </>
                )}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              修改後即時影響開料扣尺、板材張數、封邊帶米數、五金備品量與加工報價計算。
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {statusMsg && (
            <span
              className={`px-2.5 py-1 rounded border text-[11px] ${
                statusMsg.ok
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
              }`}
            >
              {statusMsg.text}
            </span>
          )}
          <button
            type="button"
            onClick={() => void onRefreshFromBackend()}
            className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5"
            title="從後端 SQLite 重新同步最新參數"
          >
            <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
            重新整理
          </button>
          <button
            type="button"
            onClick={handleExportDatabase}
            className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5"
            title={backendOnline ? '下載 SQLite 資料庫備份檔 (.sqlite)' : '匯出本機 JSON 參數備份'}
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            匯出資料庫
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5"
            title="匯出完整參數設定至 Excel (.xlsx)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            匯出 Excel
          </button>
          {activeTab !== 'audit' && (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleResetSection(activeTab)}
                className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center gap-1.5 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                還原本頁預設
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveSection(activeTab)}
                className="px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 shadow disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? '儲存中...' : '儲存本頁至資料庫'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-navigation + Live Consumption Preview Strip */}
      <div className="px-5 py-2 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1.5 text-xs">
          {(
            [
              { id: 'materials', label: '1. 板色與大板規格', icon: Layers },
              { id: 'edgeBanding', label: '2. 封邊扣尺與損耗', icon: Ruler },
              { id: 'hardware', label: '3. 五金與鑽孔標準', icon: Wrench },
              { id: 'machining', label: '4. 加工計價與加大', icon: Scissors },
              { id: 'audit', label: '異動紀錄', icon: History },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded-md border flex items-center gap-1.5 transition ${
                  active
                    ? 'bg-sky-500/20 border-sky-500 text-sky-200 font-semibold'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Live Calculation Impact Banner for Current Order */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono bg-slate-950 border border-slate-800 rounded-md px-3 py-1.5">
          <span className="text-slate-400">試算對象 [{currentOrder.header.orderId}]：</span>
          <span className="text-sky-300">
            開料 {liveConsumption.totals.totalCutCai} 才 / 預估 {liveConsumption.totals.totalSheetsEstimated} 張大板
          </span>
          <span className="text-amber-300">
            封邊 {liveConsumption.totals.totalEdgeMeters} m
          </span>
          <span className="text-purple-300">
            孔數 {liveConsumption.totals.totalDrillHoles} 孔
          </span>
          <span className="text-emerald-300 font-semibold">
            預估總成本 ${liveConsumption.totals.grandTotalCost.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* TAB 1: MATERIALS */}
        {activeTab === 'materials' && (
          <div className="space-y-4 max-w-[1280px] mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">板材花色、原材大板尺寸與才數成本</h3>
                <p className="text-xs text-slate-400">
                  設定各花色之供應厚別（8/9/18/19/25/30/36/40/50mm）與原材大板長寬（mm）；花色圖片請集中放置於{' '}
                  <code className="text-sky-300 font-mono">apps/web/public/textures/materials/</code>（檔名需與板色編碼相同，如 <code className="font-mono">ER708.jpg</code>）。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={excelImportMode}
                  onChange={(e) => setExcelImportMode(e.target.value as 'upsert' | 'replace')}
                  title="Excel 匯入模式"
                  className="bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-slate-200"
                >
                  <option value="upsert">匯入模式：覆蓋同代號＋新增</option>
                  <option value="replace">匯入模式：整批取代現有清單</option>
                </select>
                <button
                  type="button"
                  onClick={handleDownloadMaterialTemplate}
                  className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-sky-400" /> 下載 Excel 範本
                </button>
                <button
                  type="button"
                  onClick={() => excelInputRef.current?.click()}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel 批次匯入
                </button>
                <EnterCommitInput
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportMaterialExcel(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={addMaterial}
                  className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> 新增板色
                </button>
              </div>
            </div>

            {/* Condition Filter Bar */}
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/80 flex flex-wrap items-center gap-2.5 text-xs">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <EnterCommitInput
                  live
                  type="text"
                  value={matSearch}
                  onChange={(e) => setMatSearch(e.target.value)}
                  placeholder="搜尋板色編碼或名稱..."
                  className="w-full bg-slate-900 border border-slate-700 rounded pl-8 pr-2.5 py-1.5 text-slate-100 placeholder:text-slate-500"
                />
              </div>

              <select
                value={matThicknessFilter}
                onChange={(e) =>
                  setMatThicknessFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 font-mono"
              >
                <option value="all">支援厚度：全部</option>
                {MATERIAL_THICKNESS_PRESETS.map((th) => (
                  <option key={th} value={th}>
                    含 {th}mm
                  </option>
                ))}
              </select>

              <select
                value={matActiveFilter}
                onChange={(e) =>
                  setMatActiveFilter(e.target.value as 'all' | 'active' | 'inactive')
                }
                className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
              >
                <option value="all">狀態：全部</option>
                <option value="active">僅顯示啟用</option>
                <option value="inactive">僅顯示停用</option>
              </select>

              {(matSearch ||
                matThicknessFilter !== 'all' ||
                matActiveFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setMatSearch('');
                    setMatThicknessFilter('all');
                    setMatActiveFilter('all');
                  }}
                  className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
                >
                  清除篩選
                </button>
              )}

              <span className="ml-auto font-mono text-slate-400">
                顯示 {filteredMaterials.length} / {draft.materials.length} 筆
              </span>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
                    <th className="py-2 px-2.5 w-10">啟用</th>
                    <th className="py-2 px-2.5 w-44 min-w-[170px]">板色編碼</th>
                    <th className="py-2 px-2.5 w-24">壓紋</th>
                    <th className="py-2 px-2.5 min-w-[180px]">板色名稱</th>
                    <th className="py-2 px-2.5 min-w-[230px]">支援厚度 (mm)</th>
                    <th className="py-2 px-2.5 w-24">大板長</th>
                    <th className="py-2 px-2.5 w-24">大板寬</th>
                    <th className="py-2 px-2.5 w-12 text-center">刪</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {filteredMaterials.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        無符合篩選條件的板色資料
                      </td>
                    </tr>
                  ) : (
                    filteredMaterials.map(({ m, idx }) => (
                      <tr key={`${m.code}-${idx}`} className="hover:bg-slate-900/50">
                        <td className="py-2 px-2.5 text-center">
                          <EnterCommitInput
                            type="checkbox"
                            checked={m.active}
                            onChange={(e) => updateMaterial(idx, { active: e.target.checked })}
                            className="accent-sky-500"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <EnterCommitInput
                            type="text"
                            value={m.code}
                            onChange={(e) => updateMaterial(idx, { code: e.target.value.trim() })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-100"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <EnterCommitInput
                            type="text"
                            value={m.textureCode ?? ''}
                            onChange={(e) =>
                              updateMaterial(idx, { textureCode: e.target.value.trim() || undefined })
                            }
                            placeholder="如 ST9"
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-200 placeholder:text-slate-600"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <EnterCommitInput
                            type="text"
                            value={m.name}
                            onChange={(e) => updateMaterial(idx, { name: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <div className="flex flex-wrap gap-1">
                            {MATERIAL_THICKNESS_PRESETS.map((th) => {
                              const has = m.supportedThicknesses.includes(th);
                              return (
                                <button
                                  key={th}
                                  type="button"
                                  onClick={() => {
                                    const next = has
                                      ? m.supportedThicknesses.filter((x) => x !== th)
                                      : [...m.supportedThicknesses, th].sort((a, b) => a - b);
                                    updateMaterial(idx, { supportedThicknesses: next });
                                  }}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                    has
                                      ? 'bg-sky-500/20 border-sky-500/60 text-sky-200'
                                      : 'bg-slate-900 border-slate-800 text-slate-500'
                                  }`}
                                >
                                  {th}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-2 px-2.5">
                          <EnterCommitInput
                            type="number"
                            value={m.sheetLengthMm}
                            onChange={(e) =>
                              updateMaterial(idx, { sheetLengthMm: Math.max(500, Number(e.target.value) || 2800) })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <EnterCommitInput
                            type="number"
                            value={m.sheetWidthMm}
                            onChange={(e) =>
                              updateMaterial(idx, { sheetWidthMm: Math.max(500, Number(e.target.value) || 2070) })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right"
                          />
                        </td>
                        <td className="py-2 px-2.5 text-center">
                          <button
                            type="button"
                            disabled={draft.materials.length <= 1}
                            onClick={() => removeMaterial(idx)}
                            className="p-1 rounded text-slate-500 hover:text-rose-400 disabled:opacity-30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: EDGE BANDING */}
        {activeTab === 'edgeBanding' && (
          <div className="space-y-4 max-w-[1200px] mx-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">封邊扣尺規則與封邊帶耗用維護</h3>
                <p className="text-xs text-slate-400">
                  設定各封邊規格（P / A / A29 / P55）之單邊開料預扣尺寸（mm）、機台頭尾修邊損耗（mm/邊）、捲長（m）與單價。
                </p>
              </div>
              <button
                type="button"
                onClick={addEdgeRule}
                className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> 新增封邊規格
              </button>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
                    <th className="py-2 px-3 w-20">代號</th>
                    <th className="py-2 px-3 min-w-[200px]">說明標籤</th>
                    <th className="py-2 px-3 w-24">料號前綴</th>
                    <th className="py-2 px-3 w-24">封邊厚 (mm)</th>
                    <th className="py-2 px-3 w-28 text-amber-300">單邊扣尺 (mm)</th>
                    <th className="py-2 px-3 w-32 text-sky-300">頭尾損耗 (mm/邊)</th>
                    <th className="py-2 px-3 w-24">捲長 (m)</th>
                    <th className="py-2 px-3 w-24">單價 ($/m)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {draft.edgeBanding.rules.map((r, idx) => (
                    <tr key={`${r.code}-${idx}`} className="hover:bg-slate-900/50">
                      <td className="py-2 px-3 font-mono font-semibold text-sky-300">{r.code}</td>
                      <td className="py-2 px-3">
                        <EnterCommitInput
                          type="text"
                          value={r.label}
                          onChange={(e) => updateEdgeRule(idx, { label: e.target.value })}
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <EnterCommitInput
                          type="text"
                          value={r.materialPrefix}
                          onChange={(e) => updateEdgeRule(idx, { materialPrefix: e.target.value })}
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-200"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <EnterCommitInput
                          type="number"
                          step="0.1"
                          value={r.thicknessMm}
                          onChange={(e) =>
                            updateEdgeRule(idx, { thicknessMm: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <EnterCommitInput
                          type="number"
                          step="0.1"
                          value={r.deductionMm}
                          onChange={(e) =>
                            updateEdgeRule(idx, { deductionMm: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full bg-slate-900 border border-amber-500/50 rounded px-2 py-1 font-mono text-right text-amber-200"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <EnterCommitInput
                          type="number"
                          step="5"
                          value={r.trimWastePerEdgeMm}
                          onChange={(e) =>
                            updateEdgeRule(idx, {
                              trimWastePerEdgeMm: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full bg-slate-900 border border-sky-500/40 rounded px-2 py-1 font-mono text-right text-sky-200"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <EnterCommitInput
                          type="number"
                          step="10"
                          value={r.rollLengthM}
                          onChange={(e) =>
                            updateEdgeRule(idx, { rollLengthM: Math.max(1, Number(e.target.value) || 100) })
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <EnterCommitInput
                          type="number"
                          step="1"
                          value={r.pricePerMeter}
                          onChange={(e) =>
                            updateEdgeRule(idx, { pricePerMeter: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right text-emerald-300"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-slate-800 bg-slate-950 space-y-3">
                <h4 className="text-xs font-semibold text-sky-300">進階耗用計算規則</h4>
                <label className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-300">造型後手工封邊 / 異形切口單邊損耗 (mm)</span>
                  <EnterCommitInput
                    type="number"
                    step="5"
                    value={draft.edgeBanding.postMillingWastePerEdgeMm}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        edgeBanding: {
                          ...prev.edgeBanding,
                          postMillingWastePerEdgeMm: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="w-28 bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-300">將異形切口封邊（L缺角 / 方孔 / 圓孔封P/A）納入封邊米數</span>
                  <EnterCommitInput
                    type="checkbox"
                    checked={draft.edgeBanding.includeCutFeatureBanding}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        edgeBanding: {
                          ...prev.edgeBanding,
                          includeCutFeatureBanding: e.target.checked,
                        },
                      }))
                    }
                    className="accent-sky-500"
                  />
                </label>
              </div>

              <div className="p-4 rounded-lg border border-slate-800 bg-slate-950/70 space-y-1.5 text-xs text-slate-300">
                <h4 className="font-semibold text-amber-300">開料扣尺與封邊耗用公式說明</h4>
                <p>1. 淨裁切長寬 = 成品尺寸 − Σ(該向兩邊之「單邊扣尺」)。預設 P/A 各扣 0.5mm，雙邊共扣 1.0mm。</p>
                <p>2. 封邊帶實耗米數 = Σ(封邊邊長 + 單邊頭尾損耗) ÷ 1000，並依「料號前綴 × 板色」匯總換算捲數與金額。</p>
                <p>3. 當前工單預估封邊總耗用：<span className="font-mono text-emerald-300 font-semibold">{liveConsumption.totals.totalEdgeMeters} m（${liveConsumption.totals.totalEdgeBandingCost.toLocaleString()}）</span></p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: HARDWARE */}
        {activeTab === 'hardware' && (
          <div className="space-y-6 max-w-[1280px] mx-auto">
            {/* Accessories Catalog */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">零配件主檔、備品率與單價</h3>
                  <p className="text-xs text-slate-400">
                    控制結合五金、鉸鍊、滑軌與花色耗材之備品公式（例如 0.10 = 10% 無條件捨去備品）、包裝進位與單價。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addAccessory}
                  className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> 新增五金項目
                </button>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
                      <th className="py-2 px-2.5 w-44">五金料號</th>
                      <th className="py-2 px-2.5 min-w-[180px]">品名</th>
                      <th className="py-2 px-2.5 w-24">分類</th>
                      <th className="py-2 px-2.5 w-16">單位</th>
                      <th className="py-2 px-2.5 w-24">備品率 (0.1=10%)</th>
                      <th className="py-2 px-2.5 w-20">包裝量</th>
                      <th className="py-2 px-2.5 w-24">單價 ($)</th>
                      <th className="py-2 px-2.5 min-w-[120px]">備註</th>
                      <th className="py-2 px-2.5 w-10 text-center">刪</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {draft.hardware.accessories.map((acc, idx) => (
                      <tr key={`${acc.code}-${idx}`} className="hover:bg-slate-900/50">
                        <td className="py-1.5 px-2.5">
                          <EnterCommitInput
                            type="text"
                            value={acc.code}
                            onChange={(e) => updateAccessory(idx, { code: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-slate-200"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <EnterCommitInput
                            type="text"
                            value={acc.name}
                            onChange={(e) => updateAccessory(idx, { name: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <select
                            value={acc.category}
                            onChange={(e) =>
                              updateAccessory(idx, {
                                category: e.target.value as HardwareAccessoryRule['category'],
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                          >
                            <option value="joint">結合五金</option>
                            <option value="hinge">鉸鍊</option>
                            <option value="slide">滑軌</option>
                            <option value="fastener">螺絲/腳座</option>
                            <option value="consumable">耗材/飾蓋</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2.5">
                          <EnterCommitInput
                            type="text"
                            value={acc.unit}
                            onChange={(e) => updateAccessory(idx, { unit: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-center"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <EnterCommitInput
                            type="number"
                            step="0.05"
                            min={0}
                            max={1}
                            value={acc.spareRate}
                            onChange={(e) =>
                              updateAccessory(idx, { spareRate: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right text-amber-300"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <EnterCommitInput
                            type="number"
                            min={1}
                            value={acc.packSize}
                            onChange={(e) =>
                              updateAccessory(idx, { packSize: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <EnterCommitInput
                            type="number"
                            step="0.5"
                            value={acc.unitPrice}
                            onChange={(e) =>
                              updateAccessory(idx, { unitPrice: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right text-emerald-300"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <EnterCommitInput
                            type="text"
                            value={acc.remark ?? ''}
                            onChange={(e) => updateAccessory(idx, { remark: e.target.value || undefined })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-300"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeAccessory(idx)}
                            className="p-1 rounded text-slate-500 hover:text-rose-400"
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

            {/* Drilling Defaults */}
            <div className="p-4 rounded-lg border border-slate-800 bg-slate-950 space-y-3">
              <h3 className="text-xs font-semibold text-sky-300">預設五金鑽孔工藝參數 (mm)</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
                {(
                  [
                    ['jointFrontOffsetMm', '結合前緣孔距'],
                    ['jointRearOffsetMm', '結合後緣孔距'],
                    ['jointDowelSpacingMm', 'KD-木榫間距'],
                    ['kdBacksetMm', 'KD圓心距端面'],
                    ['kdCamDiaMm', 'KD立鑽孔徑 Ø'],
                    ['kdCamDepthMm', 'KD立鑽孔深 D'],
                    ['kdBoltDiaMm', 'KD連桿側鑽 Ø'],
                    ['kdBoltDepthMm', 'KD連桿側鑽 D'],
                    ['dowelDiaMm', '木榫孔徑 Ø'],
                    ['dowelSideDepthMm', '木榫側鑽 D'],
                    ['dowelFaceDepthMm', '木榫立鑽 D'],
                    ['hingeEdgeMarginMm', '鉸鍊邊距 A'],
                    ['hingeCupDiaMm', '鉸杯孔徑 Ø'],
                    ['hingeCupDepthMm', '鉸杯孔深 D'],
                    ['hingeSmallDepthMm', '鉸鍊小孔深 D'],
                    ['zonePinTopOffsetMm', '排孔上首孔距'],
                    ['zonePinBottomOffsetMm', '排孔下首孔距'],
                    ['zonePinPitchMm', '排孔步進間距'],
                    ['zonePinFrontOffsetMm', '排孔前排距邊'],
                    ['zonePinRearOffsetMm', '排孔後排距邊'],
                    ['zonePinDiaMm', '排孔孔徑 Ø'],
                    ['zonePinDepthMm', '排孔孔深 D'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="space-y-1">
                    <span className="text-[11px] text-slate-400 block">{label}</span>
                    <EnterCommitInput
                      type="number"
                      step="0.1"
                      value={draft.hardware.drillingDefaults[key]}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          hardware: {
                            ...prev.hardware,
                            drillingDefaults: {
                              ...prev.hardware.drillingDefaults,
                              [key]: Number(e.target.value) || 0,
                            },
                          },
                        }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right text-slate-100"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Outsourced Presets */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">外購品預設供應商與參考單價</h3>
                <button
                  type="button"
                  onClick={addOutsourcedPreset}
                  className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> 新增外購範本
                </button>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
                      <th className="py-2 px-3 w-40">代號</th>
                      <th className="py-2 px-3">規格品名範本</th>
                      <th className="py-2 px-3 w-32">預設供應商</th>
                      <th className="py-2 px-3 w-20">單位</th>
                      <th className="py-2 px-3 w-28">預估單價 ($)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {draft.hardware.outsourcedPresets.map((o, idx) => (
                      <tr key={`${o.code}-${idx}`} className="hover:bg-slate-900/50">
                        <td className="py-1.5 px-3">
                          <EnterCommitInput
                            type="text"
                            value={o.code}
                            onChange={(e) => updateOutsourcedPreset(idx, { code: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-3">
                          <EnterCommitInput
                            type="text"
                            value={o.nameTemplate}
                            onChange={(e) => updateOutsourcedPreset(idx, { nameTemplate: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1"
                          />
                        </td>
                        <td className="py-1.5 px-3">
                          <EnterCommitInput
                            type="text"
                            value={o.vendor}
                            onChange={(e) => updateOutsourcedPreset(idx, { vendor: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1"
                          />
                        </td>
                        <td className="py-1.5 px-3">
                          <EnterCommitInput
                            type="text"
                            value={o.unitLabel}
                            onChange={(e) => updateOutsourcedPreset(idx, { unitLabel: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-center"
                          />
                        </td>
                        <td className="py-1.5 px-3">
                          <EnterCommitInput
                            type="number"
                            value={o.unitPrice}
                            onChange={(e) =>
                              updateOutsourcedPreset(idx, { unitPrice: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right text-emerald-300"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: MACHINING & OVERSIZE */}
        {activeTab === 'machining' && (
          <div className="space-y-6 max-w-[1280px] mx-auto">
            {/* Oversize + Lamination + Saw Parameters */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-slate-800 bg-slate-950 space-y-3">
                <h3 className="text-xs font-semibold text-amber-300">《提出加大方案》與貼合套板參數 (mm)</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  {(
                    [
                      ['jHandleAddMm', 'J型把手長寬加放'],
                      ['shapedMinLongMm', '造型=Y 長邊最小'],
                      ['shapedMinShortMm', '造型=Y 短邊最小'],
                      ['nonShapedThresholdMm', '無造型小板門檻 (<)'],
                      ['nonShapedEnlargeToMm', '無造型小板放大至'],
                      ['dividerHeightAddMm', '分隔板高加放'],
                      ['slantedThresholdMm', '斜背另一向門檻 (<)'],
                      ['slantedEnlargeToMm', '斜背加大至'],
                      ['laminationFaceThicknessMm', '貼合面版預設厚'],
                      ['laminationFaceDeductionMm', '貼合面版表單扣尺'],
                      ['laminationCutAllowanceMm', '貼合套板開料加放'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="space-y-1">
                      <span className="text-[11px] text-slate-400 block">{label}</span>
                      <EnterCommitInput
                        type="number"
                        step="1"
                        value={draft.machining.oversizeRules[key]}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            machining: {
                              ...prev.machining,
                              oversizeRules: {
                                ...prev.machining.oversizeRules,
                                [key]: Number(e.target.value) || 0,
                              },
                            },
                          }))
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-slate-800 bg-slate-950 space-y-3">
                <h3 className="text-xs font-semibold text-sky-300">
                  電子鋸與排版預估參數（供雙向交換 .saw / 領料張數估算）
                </h3>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  {(
                    [
                      ['defaultTrimMm', '大板四邊修邊 Trim (mm)', 1],
                      ['defaultKerfMm', '開料鋸路寬 Kerf (mm)', 0.1],
                      ['estimatedUtilizationRate', '預估大板利用率 (0.1~0.99)', 0.01],
                      ['minUsableRemnantLengthMm', '餘料列管最小長 (mm)', 10],
                      ['minUsableRemnantWidthMm', '餘料列管最小寬 (mm)', 10],
                    ] as const
                  ).map(([key, label, step]) => (
                    <label key={key} className="space-y-1">
                      <span className="text-[11px] text-slate-400 block">{label}</span>
                      <EnterCommitInput
                        type="number"
                        step={step}
                        value={draft.machining.sawOptimization[key]}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            machining: {
                              ...prev.machining,
                              sawOptimization: {
                                ...prev.machining.sawOptimization,
                                [key]: Number(e.target.value) || 0,
                              },
                            },
                          }))
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 font-mono text-right"
                      />
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400 pt-1">
                  * 依據廠內《B261126011》實機電子鋸參數：修邊 15mm、鋸路 4.4mm。系統會據此扣減大板可用面積以推算合理領料張數。
                </p>
              </div>
            </div>

            {/* Machining Features Catalog */}
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  客製化造型加工目錄、支援厚別與計價單價 ({draft.machining.features.length} 項)
                </h3>
                <p className="text-xs text-slate-400">
                  設定各項加工造型支援的板厚、按才/按式計價單價與基本才數（修改後立即反映於單板試算與整單加工總費）。
                </p>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
                      <th className="py-2 px-2.5 w-44">代碼</th>
                      <th className="py-2 px-2.5 min-w-[200px]">造型名稱</th>
                      <th className="py-2 px-2.5 w-24">類別</th>
                      <th className="py-2 px-2.5 min-w-[180px]">支援厚度 (mm)</th>
                      <th className="py-2 px-2.5 w-24">計價模式</th>
                      <th className="py-2 px-2.5 min-w-[240px]">單價 / 基本才 / 矩陣設定</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {draft.machining.features.map((feat, idx) => (
                      <tr key={feat.feature_code} className="hover:bg-slate-900/50 align-top">
                        <td className="py-2 px-2.5 font-mono text-sky-300">{feat.feature_code}</td>
                        <td className="py-2 px-2.5">
                          <EnterCommitInput
                            type="text"
                            value={feat.name}
                            onChange={(e) =>
                              updateFeature(idx, (f) => ({ ...f, name: e.target.value }))
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                          />
                        </td>
                        <td className="py-2 px-2.5 text-slate-400">{feat.category}</td>
                        <td className="py-2 px-2.5">
                          <div className="flex flex-wrap gap-1">
                            {THICKNESS_PRESETS.map((th) => {
                              const has = feat.supported_thickness.includes(th);
                              return (
                                <button
                                  key={th}
                                  type="button"
                                  onClick={() =>
                                    updateFeature(idx, (f) => ({
                                      ...f,
                                      supported_thickness: has
                                        ? f.supported_thickness.filter((x) => x !== th)
                                        : [...f.supported_thickness, th].sort((a, b) => a - b),
                                    }))
                                  }
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                    has
                                      ? 'bg-sky-500/20 border-sky-500/60 text-sky-200'
                                      : 'bg-slate-900 border-slate-800 text-slate-500'
                                  }`}
                                >
                                  {th}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 font-mono text-slate-300">
                          {feat.pricing.mode === 'per_cai'
                            ? '按才'
                            : feat.pricing.mode === 'per_unit'
                              ? '按式'
                              : '二維查表'}
                        </td>
                        <td className="py-2 px-2.5">
                          {feat.pricing.mode === 'per_cai' && (
                            <div className="flex items-center gap-2">
                              <label className="flex items-center gap-1">
                                <span className="text-slate-400">$/才</span>
                                <EnterCommitInput
                                  type="number"
                                  value={feat.pricing.unit_price}
                                  onChange={(e) =>
                                    updateFeature(idx, (f) =>
                                      f.pricing.mode === 'per_cai'
                                        ? {
                                            ...f,
                                            pricing: {
                                              ...f.pricing,
                                              unit_price: Math.max(0, Number(e.target.value) || 0),
                                            },
                                          }
                                        : f,
                                    )
                                  }
                                  className="w-20 bg-slate-900 border border-slate-700 rounded px-1.5 py-1 font-mono text-right text-emerald-300"
                                />
                              </label>
                              <label className="flex items-center gap-1">
                                <span className="text-slate-400">基本才</span>
                                <EnterCommitInput
                                  type="number"
                                  value={feat.pricing.min_cai}
                                  onChange={(e) =>
                                    updateFeature(idx, (f) =>
                                      f.pricing.mode === 'per_cai'
                                        ? {
                                            ...f,
                                            pricing: {
                                              ...f.pricing,
                                              min_cai: Math.max(1, Number(e.target.value) || 1),
                                            },
                                          }
                                        : f,
                                    )
                                  }
                                  className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-1 font-mono text-right"
                                />
                              </label>
                            </div>
                          )}
                          {feat.pricing.mode === 'per_unit' && (
                            <label className="flex items-center gap-1.5">
                              <span className="text-slate-400">$/式</span>
                              <EnterCommitInput
                                type="number"
                                value={feat.pricing.unit_price}
                                onChange={(e) =>
                                  updateFeature(idx, (f) =>
                                    f.pricing.mode === 'per_unit'
                                      ? {
                                          ...f,
                                          pricing: {
                                            ...f.pricing,
                                            unit_price: Math.max(0, Number(e.target.value) || 0),
                                          },
                                        }
                                      : f,
                                  )
                                }
                                className="w-24 bg-slate-900 border border-slate-700 rounded px-1.5 py-1 font-mono text-right text-emerald-300"
                              />
                            </label>
                          )}
                          {feat.pricing.mode === 'matrix_lookup' && (
                            <div className="space-y-1">
                              {feat.pricing.tiers.map((tier, tIdx) => (
                                <div key={tIdx} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <span className="font-mono text-slate-400">
                                    {tier.min_size}~{tier.max_size}:
                                  </span>
                                  {Object.entries(tier.prices_by_thickness).map(([th, price]) => (
                                    <label key={th} className="flex items-center gap-1">
                                      <span className="text-slate-500">{th}T$</span>
                                      <EnterCommitInput
                                        type="number"
                                        value={price}
                                        onChange={(e) =>
                                          updateFeature(idx, (f) => {
                                            if (f.pricing.mode !== 'matrix_lookup') return f;
                                            const nextTiers = f.pricing.tiers.map((tr, i) =>
                                              i === tIdx
                                                ? {
                                                    ...tr,
                                                    prices_by_thickness: {
                                                      ...tr.prices_by_thickness,
                                                      [th]: Math.max(0, Number(e.target.value) || 0),
                                                    },
                                                  }
                                                : tr,
                                            );
                                            return { ...f, pricing: { ...f.pricing, tiers: nextTiers } };
                                          })
                                        }
                                        className="w-16 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 font-mono text-right text-emerald-300"
                                      />
                                    </label>
                                  ))}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: AUDIT LOGS */}
        {activeTab === 'audit' && (
          <div className="space-y-3 max-w-[960px] mx-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">參數主檔異動紀錄 (SQLite Audit Log)</h3>
              <button
                type="button"
                onClick={() => void loadAuditLogs()}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> 重新讀取
              </button>
            </div>
            {!backendOnline ? (
              <div className="p-8 rounded-lg border border-slate-800 bg-slate-950 text-center text-xs text-slate-400">
                目前後端 API 離線，無法讀取資料庫異動紀錄。請啟動 `apps/api` 後重新整理。
              </div>
            ) : loadingLogs ? (
              <div className="p-8 text-center text-xs text-slate-400">載入紀錄中...</div>
            ) : (
              <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-hidden">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 text-left">
                      <th className="py-2 px-3 w-16">#</th>
                      <th className="py-2 px-3 w-32">模組區塊</th>
                      <th className="py-2 px-3">異動摘要</th>
                      <th className="py-2 px-3 w-48">時間</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-900/50">
                        <td className="py-2 px-3 font-mono text-slate-500">{log.id}</td>
                        <td className="py-2 px-3 font-mono text-sky-300">{log.section}</td>
                        <td className="py-2 px-3 text-slate-200">{log.summary}</td>
                        <td className="py-2 px-3 font-mono text-slate-400">
                          {new Date(log.updatedAt).toLocaleString('zh-TW')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
