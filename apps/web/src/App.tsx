import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowLeft,
  Box,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Expand,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Layers,
  Redo2,
  Ruler,
  Settings,
  Undo2,
} from 'lucide-react';
import { CabinetPanel } from './components/CabinetPanel';
import { FactorySettingsView } from './components/FactorySettingsView';
import { LoosePartsTableEditor } from './components/LoosePartsTableEditor';
import { MachiningInspector } from './components/MachiningInspector';
import { OrderFormsPreview } from './components/OrderFormsPreview';
import { OrderSidebar } from './components/OrderSidebar';
import { ShopDrawing2D } from './components/ShopDrawing2D';
import {
  Viewport3D,
  type HotspotSelection,
  type MachiningHighlightTarget,
  type ViewportRenderMode,
} from './components/Viewport3D';
import {
  buildCabinetPanels,
  createAuxiliaryPanelSpec,
  isAuxiliaryPartId,
  isRemovableCabinetPartId,
  removePartFromCabinetConfig,
  syncMatingHardwareForCabinet,
} from './core/cabinetBuilder';
import {
  fetchFactoryConfigFromApi,
  fetchMaterialTexturesFromApi,
  getFactoryConfig,
  subscribeFactoryConfig,
  type FactoryConfig,
} from './core/factoryConfig';
import {
  applyOrderMaterialCascade,
  applyUnitMaterialChange,
  isDoorOrCountertopRole,
  resolveOrderMaterialCodes,
} from './core/materialCascade';
import { getUnitRawPanels, splitWorkOrder } from './core/orderSplitter';
import {
  createBlankWorkOrder,
  loadDraftFromStorage,
  parseProjectFile,
  saveDraftToStorage,
  serializeProjectFile,
} from './core/projectStorage';
import type {
  AccessoryBomLine,
  CabinetConfig,
  CabinetPanelNode,
  EdgeSide,
  OrderUnit,
  PanelRecipe,
  WorkOrder,
  WorkOrderHeader,
} from './core/types';

type WorkspaceViewMode = 'cabinet' | 'table' | 'panel' | 'drawing2d' | 'forms' | 'settings';
type CabinetSceneScope = 'all_order' | 'single_unit';

interface BrowserFileWritable {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface BrowserSaveFileHandle {
  name: string;
  createWritable: () => Promise<BrowserFileWritable>;
}

export function App() {
  const [order, setOrder] = useState<WorkOrder>(
    () => loadDraftFromStorage() ?? createBlankWorkOrder(),
  );
  const orderRef = useRef<WorkOrder>(order);
  orderRef.current = order;
  const undoStackRef = useRef<WorkOrder[]>([]);
  const redoStackRef = useRef<WorkOrder[]>([]);
  const historyTransactionRef = useRef<WorkOrder | null>(null);
  const [historyCounts, setHistoryCounts] = useState<{ undo: number; redo: number }>({
    undo: 0,
    redo: 0,
  });
  const resetHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    historyTransactionRef.current = null;
    setHistoryCounts({ undo: 0, redo: 0 });
  }, []);

  const beginHistoryTransaction = useCallback(() => {
    if (historyTransactionRef.current === null) {
      historyTransactionRef.current = orderRef.current;
    }
  }, []);

  const commitHistoryTransaction = useCallback(() => {
    const startOrder = historyTransactionRef.current;
    historyTransactionRef.current = null;
    if (startOrder && startOrder !== orderRef.current) {
      undoStackRef.current = [...undoStackRef.current.slice(-49), startOrder];
      redoStackRef.current = [];
      setHistoryCounts({ undo: undoStackRef.current.length, redo: 0 });
    }
  }, []);
  const [selectedUnitId, setSelectedUnitId] = useState<string>(() => order.units[0]?.id ?? 'u-01');
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('cabinet');
  const [cabinetSceneScope, setCabinetSceneScope] = useState<CabinetSceneScope>('all_order');
  const [selectedPartId, setSelectedPartId] = useState<string>('02-T');
  const [explodedFactor, setExplodedFactor] = useState<number>(0);
  const [renderMode, setRenderMode] = useState<ViewportRenderMode>('solid');
  const [hideDoors, setHideDoors] = useState<boolean>(false);
  const [measureMode, setMeasureMode] = useState<boolean>(false);
  const [orderSidebarCollapsed, setOrderSidebarCollapsed] = useState<boolean>(false);
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState<boolean>(false);
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState<boolean>(false);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const saveHandleRef = useRef<BrowserSaveFileHandle | null>(null);
  const [hotspot, setHotspot] = useState<HotspotSelection>({
    kind: 'edge',
    edge: 'top',
  });
  const [highlightTarget, setHighlightTarget] = useState<MachiningHighlightTarget>(null);
  const [defaultCabinetTemplate, setDefaultCabinetTemplate] = useState<{
    cabinetConfig: CabinetConfig;
    panelOverrides?: Record<string, PanelRecipe>;
  } | null>(() => {
    try {
      const raw = localStorage.getItem('rw_cabinet_default_template_v1');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [factoryConfig, setFactoryConfigState] = useState<FactoryConfig>(() => getFactoryConfig());
  const [backendOnline, setBackendOnline] = useState<boolean>(false);

  const refreshFactoryConfig = useCallback(async () => {
    try {
      const [cfg] = await Promise.all([
        fetchFactoryConfigFromApi(),
        fetchMaterialTexturesFromApi().catch(() => ({})),
      ]);
      setFactoryConfigState(cfg);
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeFactoryConfig((next) => setFactoryConfigState(next));
    void refreshFactoryConfig();
    return unsub;
  }, [refreshFactoryConfig]);

  useEffect(() => {
    setHighlightTarget(null);
  }, [selectedPartId, selectedUnitId]);

  useEffect(() => {
    saveDraftToStorage(order);
  }, [order]);

  useEffect(() => {
    if (!fileNotice) return;
    const t = window.setTimeout(() => setFileNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [fileNotice]);

  const splitResult = useMemo(() => splitWorkOrder(order), [order, factoryConfig]);

  const activeUnit =
    order.units.find((u) => u.id === selectedUnitId) ?? order.units[0];

  const isParametricUnit =
    activeUnit?.kind === 'parametric_cabinet' && Boolean(activeUnit.cabinetConfig);

  // Build 3D nodes for the active unit (either from 3D parametric builder or synthesized from directPanels)
  const unitPanelNodes: CabinetPanelNode[] = useMemo(() => {
    if (!activeUnit) return [];

    if (activeUnit.kind === 'parametric_cabinet' && activeUnit.cabinetConfig) {
      const ovMap = activeUnit.panelOverrides
        ? new Map(Object.entries(activeUnit.panelOverrides))
        : undefined;
      const built3D = buildCabinetPanels(activeUnit.cabinetConfig, ovMap).map((node) => ({
        ...node,
        unitId: activeUnit.id,
        unitTitle: `${activeUnit.unitIndex}_${activeUnit.title}`,
      }));

      // 若此參數櫃同時掛有審單鎖定之 directPanels，於單板聚焦/2D圖選單補入 directPanels 以便檢視如圖1/2/5/6
      if (activeUnit.directPanels && (viewMode === 'panel' || viewMode === 'drawing2d')) {
        return activeUnit.directPanels.map((p, idx) => ({
          unitId: activeUnit.id,
          unitTitle: `${activeUnit.unitIndex}_${activeUnit.title}`,
          recipe: p,
          label: p.part_name,
          positionMm: [0, idx * 40, 0] as [number, number, number],
          rotationRad: [0, 0, 0] as [number, number, number],
        }));
      }
      return built3D;
    }

    const raw = getUnitRawPanels(activeUnit);
    let cursorX = 0;
    return raw.map((p) => {
      const w = Math.max(80, p.dimensions.width);
      const l = Math.max(80, p.dimensions.length);
      const off = p.position_offset_mm;
      const node: CabinetPanelNode = {
        unitId: activeUnit.id,
        unitTitle: `${activeUnit.unitIndex}_${activeUnit.title}`,
        recipe: p,
        label: p.part_name,
        positionMm: [
          cursorX + w / 2 + (off ? off[0] : 0),
          l / 2 + (off ? off[1] : 0),
          off ? off[2] : 0,
        ] as [number, number, number],
        rotationRad: [0, 0, 0] as [number, number, number],
      };
      cursorX += w + 80;
      return node;
    });
  }, [activeUnit, viewMode]);

  // Full-order 3D layout across all cabinets and board groups in the active order
  const allOrderSceneNodes: CabinetPanelNode[] = useMemo(() => {
    const nodes: CabinetPanelNode[] = [];
    const ROW_WRAP_WIDTH = 3400;
    const UNIT_GAP = 140;
    const ROW_GAP_Z = 1450;

    let cursorX = -1500;
    let cursorZ = -700;

    for (const u of order.units) {
      if (u.kind === 'hardware_bundle' || u.kind === 'outsourced_bundle') continue;

      if (u.kind === 'parametric_cabinet' && u.cabinetConfig) {
        const w = Math.max(120, u.cabinetConfig.widthMm);
        if (cursorX + w > ROW_WRAP_WIDTH - 1500) {
          cursorX = -1500;
          cursorZ += ROW_GAP_Z;
        }
        const ovMap = u.panelOverrides ? new Map(Object.entries(u.panelOverrides)) : undefined;
        const built = buildCabinetPanels(u.cabinetConfig, ovMap);
        const elevationY =
          u.cabinetConfig.isWallHung && u.cabinetConfig.heightMm <= 900 ? 1250 : 0;
        const unitCenterX = cursorX + w / 2;

        for (const n of built) {
          nodes.push({
            ...n,
            unitId: u.id,
            unitTitle: `${u.unitIndex}_${u.title}`,
            positionMm: [
              n.positionMm[0] + unitCenterX,
              n.positionMm[1] + elevationY,
              n.positionMm[2] + cursorZ,
            ],
          });
        }
        cursorX += w + UNIT_GAP;
        continue;
      }

      const raw = getUnitRawPanels(u).filter((p) => p.is_produce !== false && p.part_role !== 'outsourced');
      if (raw.length === 0) continue;

      const estGroupWidth = raw.reduce((s, p) => s + Math.min(900, Math.max(140, p.dimensions.width)) + 50, 0);
      if (cursorX + Math.min(1800, estGroupWidth) > ROW_WRAP_WIDTH - 1500) {
        cursorX = -1500;
        cursorZ += ROW_GAP_Z;
      }

      let localX = cursorX;
      for (const p of raw) {
        const w = Math.max(80, p.dimensions.width);
        const l = Math.max(80, p.dimensions.length);
        const off = p.position_offset_mm;
        nodes.push({
          unitId: u.id,
          unitTitle: `${u.unitIndex}_${u.title}`,
          recipe: p,
          label: p.part_name,
          positionMm: [
            localX + w / 2 + (off ? off[0] : 0),
            l / 2 + (off ? off[1] : 0),
            cursorZ + (off ? off[2] : 0),
          ],
          rotationRad: [0, 0, 0],
        });
        localX += w + 50;
      }
      cursorX = localX + UNIT_GAP;
    }

    return nodes;
  }, [order.units]);

  const viewportPanels =
    viewMode === 'cabinet' && cabinetSceneScope === 'all_order'
      ? allOrderSceneNodes
      : unitPanelNodes;

  const selectedNode =
    unitPanelNodes.find((p) => p.recipe.part_id === selectedPartId) ?? unitPanelNodes[0];

  const mutateOrder = (updater: (prev: WorkOrder) => WorkOrder) => {
    setOrder((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      if (historyTransactionRef.current === null) {
        undoStackRef.current = [...undoStackRef.current.slice(-49), prev];
        redoStackRef.current = [];
        setHistoryCounts({ undo: undoStackRef.current.length, redo: 0 });
      }
      return next;
    });
    setIsDirty(true);
  };

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const prevOrder = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    setOrder((curr) => {
      redoStackRef.current = [...redoStackRef.current.slice(-49), curr];
      return prevOrder;
    });
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    setIsDirty(true);
  }, []);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const nextOrder = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    setOrder((curr) => {
      undoStackRef.current = [...undoStackRef.current.slice(-49), curr];
      return nextOrder;
    });
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    setIsDirty(true);
  }, []);

  const updateUnitById = (unitId: string, updater: (prev: OrderUnit) => OrderUnit) => {
    mutateOrder((prev) => ({
      ...prev,
      units: prev.units.map((u) => (u.id === unitId ? updater(u) : u)),
    }));
  };

  const handleSelectUnit = (unitId: string) => {
    const targetUnit = order.units.find((u) => u.id === unitId);
    setSelectedUnitId(unitId);
    if (!targetUnit) return;

    if (targetUnit.kind === 'parametric_cabinet' && targetUnit.cabinetConfig) {
      const built = buildCabinetPanels(targetUnit.cabinetConfig);
      if (built.length > 0) {
        setSelectedPartId(built[0].recipe.part_id);
      }
    } else {
      const raw = getUnitRawPanels(targetUnit);
      if (raw.length > 0) {
        setSelectedPartId(raw[0].part_id);
      }
    }

    if (viewMode === 'table' && targetUnit.kind === 'parametric_cabinet' && targetUnit.cabinetConfig && !targetUnit.directPanels) {
      setViewMode('cabinet');
    } else if (
      viewMode === 'cabinet' &&
      (targetUnit.kind === 'hardware_bundle' || targetUnit.kind === 'outsourced_bundle')
    ) {
      setViewMode('table');
    }
  };

  const handleUpdateHeader = (header: WorkOrderHeader) => {
    mutateOrder((prev) => ({ ...prev, header }));
  };

  const handleApplyOrderMaterial = (opts: {
    carcassMaterialCode?: string;
    doorMaterialCode?: string;
    mode: 'inherit_only' | 'override_all';
  }) => {
    mutateOrder((prev) => applyOrderMaterialCascade(prev, opts));
  };

  const handleAddUnit = (newUnit: OrderUnit) => {
    const resolvedUnit: OrderUnit =
      newUnit.kind === 'parametric_cabinet' && defaultCabinetTemplate
        ? {
            ...newUnit,
            widthMm: defaultCabinetTemplate.cabinetConfig.widthMm,
            depthMm: defaultCabinetTemplate.cabinetConfig.depthMm,
            heightMm: defaultCabinetTemplate.cabinetConfig.heightMm,
            cabinetConfig: structuredClone(defaultCabinetTemplate.cabinetConfig),
            panelOverrides: defaultCabinetTemplate.panelOverrides
              ? structuredClone(defaultCabinetTemplate.panelOverrides)
              : undefined,
          }
        : newUnit;
    mutateOrder((prev) => ({ ...prev, units: [...prev.units, resolvedUnit] }));
    setSelectedUnitId(resolvedUnit.id);
    if (resolvedUnit.kind === 'parametric_cabinet') {
      setViewMode('cabinet');
    } else {
      setViewMode('table');
    }
  };

  const handleSetCurrentAsDefault = () => {
    if (!activeUnit?.cabinetConfig) return;
    const tpl = {
      cabinetConfig: structuredClone(activeUnit.cabinetConfig),
      panelOverrides: activeUnit.panelOverrides
        ? structuredClone(activeUnit.panelOverrides)
        : undefined,
    };
    setDefaultCabinetTemplate(tpl);
    try {
      localStorage.setItem('rw_cabinet_default_template_v1', JSON.stringify(tpl));
    } catch {
      // ignore quota errors
    }
  };

  const handleResetDefaultTemplate = () => {
    setDefaultCabinetTemplate(null);
    try {
      localStorage.removeItem('rw_cabinet_default_template_v1');
    } catch {
      // ignore
    }
  };

  const handleDeleteUnit = (unitId: string) => {
    mutateOrder((prev) => {
      const filtered = prev.units
        .filter((u) => u.id !== unitId)
        .map((u, i) => ({ ...u, unitIndex: String(i + 1).padStart(2, '0') }));
      if (selectedUnitId === unitId && filtered.length > 0) {
        setSelectedUnitId(filtered[0].id);
      }
      return { ...prev, units: filtered };
    });
  };

  const handleNewProject = () => {
    if (isDirty && !window.confirm('目前專案尚有未儲存變更，確定要開新檔嗎？')) {
      return;
    }
    const blank = createBlankWorkOrder();
    setOrder(blank);
    resetHistory();
    setSelectedUnitId(blank.units[0]?.id ?? '');
    setSelectedPartId('02-T');
    setCabinetSceneScope('all_order');
    setViewMode('cabinet');
    saveHandleRef.current = null;
    setActiveFileName(null);
    setIsDirty(false);
    setFileNotice('已建立新專案檔案');
  };

  const handleOpenProjectFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseProjectFile(text);
      if (!parsed.ok) {
        window.alert(`無法開啟檔案：${parsed.error}`);
        return;
      }
      setOrder(parsed.order);
      resetHistory();
      const firstUnit = parsed.order.units[0];
      setSelectedUnitId(firstUnit?.id ?? '');
      if (firstUnit?.cabinetConfig) {
        const built = buildCabinetPanels(firstUnit.cabinetConfig);
        setSelectedPartId(built[0]?.recipe.part_id ?? '');
      } else {
        setSelectedPartId(firstUnit?.directPanels?.[0]?.part_id ?? '');
      }
      setCabinetSceneScope('all_order');
      setViewMode('cabinet');
      saveHandleRef.current = null;
      setActiveFileName(file.name);
      setIsDirty(false);
      setFileNotice(`已載入專案：${file.name}`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '讀取檔案失敗');
    }
  };

  const handleSaveProject = useCallback(
    async (saveAs = false) => {
      const content = serializeProjectFile(order);
      const safeName = `${order.header.orderId}_${order.header.projectName || '專案'}`
        .replace(/[\\/:*?"<>|]/g, '_')
        .slice(0, 80);
      const suggestedName = `${safeName}.rwproj.json`;

      const winWithPicker = window as unknown as {
        showSaveFilePicker?: (opts: {
          suggestedName: string;
          types: Array<{ description: string; accept: Record<string, string[]> }>;
        }) => Promise<BrowserSaveFileHandle>;
      };

      try {
        if (typeof winWithPicker.showSaveFilePicker === 'function') {
          const handle =
            !saveAs && saveHandleRef.current
              ? saveHandleRef.current
              : await winWithPicker.showSaveFilePicker({
                  suggestedName,
                  types: [
                    {
                      description: 'RW 系統櫃專案檔 (.rwproj.json)',
                      accept: { 'application/json': ['.json', '.rwproj.json'] },
                    },
                  ],
                });
          const writable = await handle.createWritable();
          await writable.write(content);
          await writable.close();
          saveHandleRef.current = handle;
          setActiveFileName(handle.name);
          setIsDirty(false);
          saveDraftToStorage(order);
          setFileNotice(`已存檔至 ${handle.name}`);
          return;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }

      // Fallback browser download
      const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = suggestedName;
      a.click();
      URL.revokeObjectURL(url);
      setActiveFileName(suggestedName);
      setIsDirty(false);
      saveDraftToStorage(order);
      setFileNotice(`已匯出存檔 ${suggestedName}`);
    },
    [order],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveProject(false);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key.toLowerCase() === 'm') {
        setMeasureMode((v) => !v);
      } else if (e.key === 'Escape') {
        setMeasureMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSaveProject, handleUndo, handleRedo]);

  const applyMatingHardwareUpdates = (
    cfg: CabinetConfig,
    nextOverrides: Record<string, PanelRecipe>,
    editedPartId: string,
    prevEditedGroups?: PanelRecipe['hardware_groups'],
  ) => {
    const built = buildCabinetPanels(cfg, new Map(Object.entries(nextOverrides)));
    const matingUpdates = syncMatingHardwareForCabinet(editedPartId, built, prevEditedGroups);
    for (const [matingPartId, groups] of Object.entries(matingUpdates)) {
      const targetNode = built.find((n) => n.recipe.part_id === matingPartId);
      if (!targetNode) continue;
      nextOverrides[matingPartId] = {
        ...(nextOverrides[matingPartId] ?? targetNode.recipe),
        has_drilling: groups.length > 0,
        hardware_groups: groups,
      };
    }
  };

  const handleUpdateRecipe = (next: PanelRecipe) => {
    if (!activeUnit) return;
    updateUnitById(activeUnit.id, (u) => {
      if (u.directPanels && u.directPanels.some((p) => p.part_id === next.part_id)) {
        return {
          ...u,
          directPanels: u.directPanels.map((p) => (p.part_id === next.part_id ? next : p)),
        };
      }
      const prevBuilt = u.cabinetConfig
        ? buildCabinetPanels(
            u.cabinetConfig,
            u.panelOverrides ? new Map(Object.entries(u.panelOverrides)) : undefined,
          ).find((n) => n.recipe.part_id === next.part_id)?.recipe
        : undefined;
      const hwOrSizeChanged =
        JSON.stringify(prevBuilt?.hardware_groups ?? []) !==
          JSON.stringify(next.hardware_groups ?? []) ||
        JSON.stringify(prevBuilt?.dimensions) !== JSON.stringify(next.dimensions);

      const thicknessChanged =
        prevBuilt?.dimensions.thickness !== next.dimensions.thickness &&
        (next.part_id === '01-L' ||
          next.part_id === '01-R' ||
          next.part_id === '02-T' ||
          next.part_id === '02-B');

      const nextOverrides: Record<string, PanelRecipe> = {
        ...(u.panelOverrides ?? {}),
        [next.part_id]: next,
      };

      if (thicknessChanged) {
        for (const k of Object.keys(nextOverrides)) {
          if (
            k === '01-L' ||
            k === '01-R' ||
            k === '02-T' ||
            k === '02-B' ||
            k.startsWith('02-M') ||
            k.startsWith('02-Z') ||
            k.startsWith('03-Z')
          ) {
            nextOverrides[k] = {
              ...nextOverrides[k],
              hardware_groups: undefined,
            };
          }
        }
      }

      if (hwOrSizeChanged && u.cabinetConfig) {
        applyMatingHardwareUpdates(
          u.cabinetConfig,
          nextOverrides,
          next.part_id,
          prevBuilt?.hardware_groups,
        );
      }

      return {
        ...u,
        panelOverrides: nextOverrides,
      };
    });
  };

  const handleResizePanelFromEdge = (
    partId: string,
    edge: EdgeSide,
    nextSizeMm: number,
    stepDeltaMm: number,
    unitId?: string,
  ) => {
    const targetUnitId = unitId ?? activeUnit?.id;
    if (!targetUnitId) return;
    const isLengthEdge = edge === 'top' || edge === 'bottom';

    const addOffset = (
      prevOff: [number, number, number] | undefined,
      rotRad: [number, number, number],
    ): [number, number, number] | undefined => {
      if (Math.abs(stepDeltaMm) <= 0.001) return prevOff;
      const localOut = new THREE.Vector3(
        edge === 'right' ? 1 : edge === 'left' ? -1 : 0,
        edge === 'top' ? 1 : edge === 'bottom' ? -1 : 0,
        0,
      );
      localOut.applyEuler(new THREE.Euler(...rotRad));
      localOut.multiplyScalar(stepDeltaMm / 2);
      const cur = prevOff ?? [0, 0, 0];
      return [
        Math.round((cur[0] + localOut.x) * 100) / 100,
        Math.round((cur[1] + localOut.y) * 100) / 100,
        Math.round((cur[2] + localOut.z) * 100) / 100,
      ];
    };

    updateUnitById(targetUnitId, (u) => {
      if (u.directPanels && u.directPanels.some((p) => p.part_id === partId)) {
        return {
          ...u,
          directPanels: u.directPanels.map((p) =>
            p.part_id === partId
              ? {
                  ...p,
                  dimensions: isLengthEdge
                    ? { ...p.dimensions, length: nextSizeMm }
                    : { ...p.dimensions, width: nextSizeMm },
                  custom_dimensions: true,
                  position_offset_mm: addOffset(p.position_offset_mm, [0, 0, 0]),
                }
              : p,
          ),
        };
      }
      const builtNode = u.cabinetConfig
        ? buildCabinetPanels(
            u.cabinetConfig,
            u.panelOverrides ? new Map(Object.entries(u.panelOverrides)) : undefined,
          ).find((n) => n.recipe.part_id === partId)
        : undefined;
      if (!builtNode) return u;
      const auxMatch = u.cabinetConfig?.auxiliaryPanels?.find((a) => a.id === partId);
      if (u.cabinetConfig && auxMatch) {
        return {
          ...u,
          cabinetConfig: {
            ...u.cabinetConfig,
            auxiliaryPanels: u.cabinetConfig.auxiliaryPanels?.map((a) =>
              a.id === partId
                ? {
                    ...a,
                    widthMode: isLengthEdge ? a.widthMode : 'fixed',
                    widthMm: isLengthEdge ? a.widthMm : nextSizeMm,
                    lengthMm: isLengthEdge ? nextSizeMm : a.lengthMm,
                    offsetMm: addOffset(a.offsetMm, builtNode.rotationRad),
                  }
                : a,
            ),
          },
        };
      }
      if (
        u.cabinetConfig &&
        u.cabinetConfig.cabinetShape === 'standard' &&
        (partId === '01-L' || partId === '01-R') &&
        edge === 'bottom'
      ) {
        const extKey = partId === '01-L' ? 'leftSideBottom' : 'rightSideBottom';
        const curExt = u.cabinetConfig.extensions?.[extKey] ?? 0;
        const nextExt = Math.max(0, Math.round((curExt + stepDeltaMm) * 10) / 10);
        const nextOv = u.panelOverrides ? { ...u.panelOverrides } : undefined;
        if (nextOv?.[partId]) {
          nextOv[partId] = {
            ...nextOv[partId],
            custom_dimensions: false,
            position_offset_mm: undefined,
            hardware_groups: undefined,
          };
        }
        return {
          ...u,
          cabinetConfig: {
            ...u.cabinetConfig,
            extensions: {
              ...(u.cabinetConfig.extensions ?? {}),
              [extKey]: nextExt,
            },
          },
          panelOverrides: nextOv,
        };
      }
      const existingOv = u.panelOverrides?.[partId];
      const prevOv = existingOv ?? builtNode.recipe;
      return {
        ...u,
        panelOverrides: {
          ...(u.panelOverrides ?? {}),
          [partId]: {
            ...prevOv,
            hardware_groups: existingOv?.hardware_groups,
            dimensions: isLengthEdge
              ? { ...prevOv.dimensions, length: nextSizeMm }
              : { ...prevOv.dimensions, width: nextSizeMm },
            custom_dimensions: true,
            position_offset_mm: addOffset(prevOv.position_offset_mm, builtNode.rotationRad),
          },
        },
      };
    });
  };

  const handleMovePanelDelta = (
    partId: string,
    unitId: string | undefined,
    deltaWorld: [number, number, number],
  ) => {
    const targetUnitId = unitId ?? activeUnit?.id;
    if (!targetUnitId) return;

    const shiftOffset = (cur?: [number, number, number]): [number, number, number] => {
      const c = cur ?? [0, 0, 0];
      return [
        Math.round((c[0] + deltaWorld[0]) * 10) / 10,
        Math.round((c[1] + deltaWorld[1]) * 10) / 10,
        Math.round((c[2] + deltaWorld[2]) * 10) / 10,
      ];
    };

    updateUnitById(targetUnitId, (u) => {
      if (u.directPanels && u.directPanels.some((p) => p.part_id === partId)) {
        return {
          ...u,
          directPanels: u.directPanels.map((p) =>
            p.part_id === partId
              ? { ...p, position_offset_mm: shiftOffset(p.position_offset_mm) }
              : p,
          ),
        };
      }
      const builtNode = u.cabinetConfig
        ? buildCabinetPanels(
            u.cabinetConfig,
            u.panelOverrides ? new Map(Object.entries(u.panelOverrides)) : undefined,
          ).find((n) => n.recipe.part_id === partId)
        : undefined;
      if (!builtNode) return u;
      if (u.cabinetConfig && (partId === '04-BK' || partId === '04-BKT')) {
        const backMode =
          u.cabinetConfig.backPanelMode ??
          (u.cabinetConfig.hasBackPanel ? 'grooved_8mm' : 'none');
        const curOff =
          u.cabinetConfig.backPanelRearOffsetMm ??
          (backMode === 'thick_flush' ? 0 : 18);
        const backT =
          u.cabinetConfig.backPanelThicknessMm ??
          (backMode === 'thick_flush' ? u.cabinetConfig.carcassThicknessMm : 8);
        const maxOff = Math.max(0, u.cabinetConfig.depthMm - backT - 40);
        const nextOff = Math.round(
          Math.max(0, Math.min(maxOff, curOff + deltaWorld[2])) * 10,
        ) / 10;
        const nextOv = u.panelOverrides ? { ...u.panelOverrides } : undefined;
        if (nextOv && nextOv[partId]) {
          nextOv[partId] = { ...nextOv[partId], position_offset_mm: undefined };
        }
        return {
          ...u,
          cabinetConfig: {
            ...u.cabinetConfig,
            backPanelRearOffsetMm: nextOff,
          },
          panelOverrides: nextOv,
        };
      }
      const auxMatch = u.cabinetConfig?.auxiliaryPanels?.find((a) => a.id === partId);
      if (u.cabinetConfig && auxMatch) {
        return {
          ...u,
          cabinetConfig: {
            ...u.cabinetConfig,
            auxiliaryPanels: u.cabinetConfig.auxiliaryPanels?.map((a) =>
              a.id === partId ? { ...a, offsetMm: shiftOffset(a.offsetMm) } : a,
            ),
          },
        };
      }
      const prevOv = u.panelOverrides?.[partId] ?? builtNode.recipe;
      const nextOverrides: Record<string, PanelRecipe> = {
        ...(u.panelOverrides ?? {}),
        [partId]: {
          ...prevOv,
          position_offset_mm: shiftOffset(prevOv.position_offset_mm),
        },
      };
      if (u.cabinetConfig) {
        applyMatingHardwareUpdates(u.cabinetConfig, nextOverrides, partId);
      }
      return {
        ...u,
        panelOverrides: nextOverrides,
      };
    });
  };

  const handleChangeCabinetConfig = (nextCfg: CabinetConfig) => {
    if (!activeUnit) return;
    updateUnitById(activeUnit.id, (u) => {
      const prevCfg = u.cabinetConfig;
      const structureOrSizeChanged =
        !prevCfg ||
        nextCfg.preset !== prevCfg.preset ||
        nextCfg.widthMm !== prevCfg.widthMm ||
        nextCfg.heightMm !== prevCfg.heightMm ||
        nextCfg.depthMm !== prevCfg.depthMm ||
        nextCfg.plinthHeightMm !== prevCfg.plinthHeightMm ||
        nextCfg.carcassThicknessMm !== prevCfg.carcassThicknessMm ||
        nextCfg.topThicknessOverrideMm !== prevCfg.topThicknessOverrideMm ||
        nextCfg.assemblyMode !== prevCfg.assemblyMode ||
        JSON.stringify(nextCfg.cornerJoints) !== JSON.stringify(prevCfg.cornerJoints) ||
        nextCfg.hasCountertop !== prevCfg.hasCountertop ||
        nextCfg.countertopThicknessMm !== prevCfg.countertopThicknessMm ||
        nextCfg.isWallHung !== prevCfg.isWallHung ||
        JSON.stringify(nextCfg.extensions) !== JSON.stringify(prevCfg.extensions);

      let nextOverrides =
        nextCfg.preset !== prevCfg?.preset ? undefined : u.panelOverrides;

      const zonesChanged =
        JSON.stringify(nextCfg.zones) !== JSON.stringify(prevCfg?.zones);
      if (nextOverrides && (structureOrSizeChanged || zonesChanged)) {
        const cleaned: Record<string, PanelRecipe> = {};
        for (const [k, v] of Object.entries(nextOverrides)) {
          const isZoneAffectedPart =
            (zonesChanged || structureOrSizeChanged) &&
            (k === '01-L' ||
              k === '01-R' ||
              k.startsWith('02-M') ||
              k.startsWith('02-Z') ||
              k.startsWith('03-Z') ||
              k.startsWith('06-Z') ||
              k.startsWith('08-Z'));
          cleaned[k] = {
            ...v,
            ...(structureOrSizeChanged
              ? { custom_dimensions: false, position_offset_mm: undefined }
              : {}),
            ...(isZoneAffectedPart ? { hardware_groups: undefined } : {}),
          };
        }
        nextOverrides = cleaned;
      }

      if (nextOverrides && prevCfg?.auxiliaryPanels) {
        const nextAuxMap = new Map((nextCfg.auxiliaryPanels ?? []).map((a) => [a.id, a]));
        const cleaned: Record<string, PanelRecipe> = { ...nextOverrides };
        for (const prevAux of prevCfg.auxiliaryPanels) {
          const nextAux = nextAuxMap.get(prevAux.id);
          if (!nextAux) {
            delete cleaned[prevAux.id];
          } else if (
            (nextAux.joinToSides !== prevAux.joinToSides || nextAux.camFace !== prevAux.camFace) &&
            cleaned[prevAux.id]
          ) {
            cleaned[prevAux.id] = {
              ...cleaned[prevAux.id],
              hardware_groups: undefined,
            };
          }
        }
        nextOverrides = Object.keys(cleaned).length > 0 ? cleaned : undefined;
      }

      const matChanged =
        Boolean(prevCfg) &&
        (nextCfg.carcassMaterialCode !== prevCfg!.carcassMaterialCode ||
          nextCfg.doorMaterialCode !== prevCfg!.doorMaterialCode);

      if (matChanged) {
        const updatedUnit = applyUnitMaterialChange(
          {
            ...u,
            cabinetConfig: nextCfg,
            panelOverrides: nextOverrides,
          },
          {
            carcassMaterialCode: nextCfg.carcassMaterialCode,
            doorMaterialCode: nextCfg.doorMaterialCode,
          },
        );
        return {
          ...updatedUnit,
          widthMm: nextCfg.widthMm,
          depthMm: nextCfg.depthMm,
          heightMm: nextCfg.heightMm,
          directPanels: undefined,
        };
      }

      return {
        ...u,
        widthMm: nextCfg.widthMm,
        depthMm: nextCfg.depthMm,
        heightMm: nextCfg.heightMm,
        cabinetConfig: nextCfg,
        // 當使用者在 3D 櫃體面板調整尺寸或結構時，切換為即時動態拆單
        directPanels: undefined,
        panelOverrides: nextOverrides,
      };
    });
  };

  const handleFocusPanel = (partId: string, unitId?: string) => {
    if (unitId && unitId !== selectedUnitId) {
      setSelectedUnitId(unitId);
    }
    setSelectedPartId(partId);
    setViewMode('panel');
  };

  const handleSelectPanel3D = (partId: string, unitId?: string) => {
    if (unitId && unitId !== selectedUnitId) {
      setSelectedUnitId(unitId);
    }
    setSelectedPartId(partId);
  };

  const handleSelectUnitAndPanelFromForm = (
    unitId: string,
    partId: string,
    mode: 'panel' | 'drawing2d',
  ) => {
    setSelectedUnitId(unitId);
    setSelectedPartId(partId);
    setViewMode(mode);
  };

  const handleUpdateManualRemarkFromForm = (
    unitId: string,
    partId: string,
    nextRemark: string,
  ) => {
    updateUnitById(unitId, (u) => {
      if (u.directPanels && u.directPanels.some((p) => p.part_id === partId)) {
        return {
          ...u,
          directPanels: u.directPanels.map((p) =>
            p.part_id === partId
              ? { ...p, remarks: { ...p.remarks, manual_override_remark: nextRemark } }
              : p,
          ),
        };
      }
      const raw = getUnitRawPanels(u).find((p) => p.part_id === partId);
      if (!raw) return u;
      return {
        ...u,
        panelOverrides: {
          ...(u.panelOverrides ?? {}),
          [partId]: {
            ...raw,
            remarks: { ...raw.remarks, manual_override_remark: nextRemark },
          },
        },
      };
    });
  };

  const handleUpdateAccessoriesOverride = (next: AccessoryBomLine[] | undefined) => {
    setOrder((prev) => ({ ...prev, accessoriesOverride: next }));
  };

  return (
    <div className="h-screen w-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
      {/* Top Toolbar */}
      <header className="no-print h-12 shrink-0 bg-slate-900 border-b border-slate-800 px-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-sky-500/20 border border-sky-500/40 flex items-center justify-center">
              <Box className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-slate-100">
                RW 系統櫃拆單與工單分流工作台
              </h1>
            </div>
          </div>

          <div className="h-4 w-px bg-slate-700 mx-1" />

          {/* Workspace Mode Switcher */}
          <div className="flex items-center bg-slate-950 rounded-md p-0.5 border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('forms')}
              className={`px-3 py-1 rounded transition flex items-center gap-1.5 ${
                viewMode === 'forms'
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              櫃體明細 & 輸出表單
            </button>

            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1 rounded transition flex items-center gap-1.5 ${
                viewMode === 'table'
                  ? 'bg-purple-500 text-white font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              雙模明細快編
            </button>

            <button
              type="button"
              onClick={() => setViewMode('cabinet')}
              className={`px-3 py-1 rounded transition flex items-center gap-1.5 ${
                viewMode === 'cabinet'
                  ? 'bg-sky-500 text-white font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              整櫃 3D 佈局
            </button>

            <button
              type="button"
              disabled={!selectedNode}
              onClick={() => setViewMode('panel')}
              className={`px-3 py-1 rounded transition flex items-center gap-1.5 ${
                viewMode === 'panel'
                  ? 'bg-amber-500 text-slate-950 font-medium'
                  : !selectedNode
                    ? 'text-slate-600 cursor-not-allowed'
                    : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Expand className="w-3.5 h-3.5" />
              單板 3D 聚焦加工
            </button>

            <button
              type="button"
              disabled={!selectedNode}
              onClick={() => setViewMode('drawing2d')}
              className={`px-3 py-1 rounded transition flex items-center gap-1.5 ${
                viewMode === 'drawing2d'
                  ? 'bg-teal-400 text-slate-950 font-medium'
                  : !selectedNode
                    ? 'text-slate-600 cursor-not-allowed'
                    : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              2D 加工圖
            </button>

            <button
              type="button"
              onClick={() => setViewMode('settings')}
              className={`px-3 py-1 rounded transition flex items-center gap-1.5 ${
                viewMode === 'settings'
                  ? 'bg-indigo-500 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              參數設定
            </button>
          </div>

          {(viewMode === 'cabinet' || viewMode === 'panel') && (
            <>
              <button
                type="button"
                onClick={() =>
                  setRenderMode((m) =>
                    m === 'solid'
                      ? 'solid_wireframe'
                      : m === 'solid_wireframe'
                        ? 'xray'
                        : 'solid',
                  )
                }
                title="點擊切換顯示模式：預設實體 → 預設實體+線框 → X-Ray 孔位"
                className={`px-2.5 py-1 rounded text-xs border transition flex items-center gap-1.5 ${
                  renderMode === 'xray'
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-200 font-medium'
                    : renderMode === 'solid_wireframe'
                      ? 'bg-sky-500/20 border-sky-500 text-sky-200 font-medium'
                      : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-600'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                {renderMode === 'solid'
                  ? '預設實體'
                  : renderMode === 'solid_wireframe'
                    ? '預設實體+線框'
                    : 'X-Ray 孔位'}
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={historyCounts.undo === 0}
                  title="復原上一步 (Ctrl+Z)"
                  className="px-2 py-1 rounded text-xs border border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  復原
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={historyCounts.redo === 0}
                  title="重做下一步 (Ctrl+Y / Ctrl+Shift+Z)"
                  className="px-2 py-1 rounded text-xs border border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                  重做
                </button>
              </div>

              <button
                type="button"
                onClick={() => setMeasureMode((m) => !m)}
                title="鎖點測量兩點於世界 X/Y/Z 軸距離 (快捷鍵 M / Esc 結束)"
                className={`px-2.5 py-1 rounded text-xs border transition flex items-center gap-1.5 ${
                  measureMode
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 font-semibold'
                    : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-600'
                }`}
              >
                <Ruler className="w-3.5 h-3.5" />
                鎖點測距 (M)
              </button>

              {viewMode === 'cabinet' && (
                <>
                  <div className="flex items-center bg-slate-950 rounded-md p-0.5 border border-slate-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setCabinetSceneScope('all_order')}
                      className={`px-2 py-0.5 rounded transition ${
                        cabinetSceneScope === 'all_order'
                          ? 'bg-sky-500/30 text-sky-200 font-semibold border border-sky-400/50'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      全案多櫃 3D
                    </button>
                    <button
                      type="button"
                      onClick={() => setCabinetSceneScope('single_unit')}
                      className={`px-2 py-0.5 rounded transition ${
                        cabinetSceneScope === 'single_unit'
                          ? 'bg-sky-500/30 text-sky-200 font-semibold border border-sky-400/50'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      僅看選取單櫃 ({activeUnit?.unitIndex})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setHideDoors((h) => !h)}
                    className={`px-2.5 py-1 rounded text-xs border transition flex items-center gap-1.5 ${
                      hideDoors
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-medium'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {hideDoors ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {hideDoors ? '已隱藏門板' : '隱藏門板'}
                  </button>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          {fileNotice && (
            <span className="px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-[11px]">
              {fileNotice}
            </span>
          )}
          {viewMode === 'cabinet' && (
            <label className="flex items-center gap-2 text-slate-300">
              <span>爆炸檢視</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={explodedFactor}
                onChange={(e) => setExplodedFactor(Number(e.target.value))}
                className="w-24 accent-sky-500"
              />
            </label>
          )}
          {(viewMode === 'panel' || viewMode === 'drawing2d') && (
            <button
              type="button"
              onClick={() => setViewMode('forms')}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              返回輸出表單
            </button>
          )}
        </div>
      </header>

      {/* Main Multi-Pane Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* Leftmost WorkOrder 20-Unit Navigator */}
        {orderSidebarCollapsed ? (
          <button
            type="button"
            onClick={() => setOrderSidebarCollapsed(false)}
            title="展開訂單工作台"
            className="no-print w-7 shrink-0 bg-slate-900 border-r border-slate-800 hover:bg-slate-800/80 flex flex-col items-center py-3 gap-2 text-slate-400 hover:text-emerald-300 transition"
          >
            <ChevronRight className="w-4 h-4 shrink-0" />
            <span className="text-[11px] font-medium [writing-mode:vertical-rl] tracking-wider">
              訂單工作台
            </span>
          </button>
        ) : (
          <div className="no-print relative flex shrink-0 h-full">
            <OrderSidebar
              order={order}
          totalUnitsCount={splitResult.totalUnitsCount}
          totalCai={splitResult.totalCai}
          totalWeightKg={splitResult.totalWeightKg}
          selectedUnitId={activeUnit?.id ?? ''}
          isDirty={isDirty}
          activeFileName={activeFileName}
          onSelectUnit={handleSelectUnit}
          onUpdateHeader={handleUpdateHeader}
          onAddUnit={handleAddUnit}
          onDeleteUnit={handleDeleteUnit}
          onNewProject={handleNewProject}
          onOpenProjectFile={handleOpenProjectFile}
          onSaveProject={handleSaveProject}
          onOpenFormsPreview={() => setViewMode('forms')}
          onApplyOrderMaterial={handleApplyOrderMaterial}
        />
            <button
              type="button"
              onClick={() => setOrderSidebarCollapsed(true)}
              title="最小化訂單工作台"
              className="absolute top-2.5 right-2 z-10 p-1 rounded bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Conditional Parametric 3D Structure Inspector */}
        {viewMode === 'cabinet' && isParametricUnit && activeUnit.cabinetConfig && (
          leftPanelCollapsed ? (
            <button
              type="button"
              onClick={() => setLeftPanelCollapsed(false)}
              title="展開櫃體結構與五金規格"
              className="no-print w-7 shrink-0 bg-slate-900 border-r border-slate-800 hover:bg-slate-800/80 flex flex-col items-center py-3 gap-2 text-slate-400 hover:text-sky-300 transition"
            >
              <ChevronRight className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-medium [writing-mode:vertical-rl] tracking-wider">
                櫃體結構
              </span>
            </button>
          ) : (
            <div className="no-print relative flex shrink-0 h-full">
              <CabinetPanel
                config={activeUnit.cabinetConfig}
                panels={unitPanelNodes}
                selectedPartId={selectedNode?.recipe.part_id ?? ''}
                onChangeConfig={handleChangeCabinetConfig}
                onSelectPanel={setSelectedPartId}
                onFocusPanel={handleFocusPanel}
                highlightTarget={highlightTarget}
                onSelectHighlight={setHighlightTarget}
                onSetAsDefault={handleSetCurrentAsDefault}
                hasCustomDefault={Boolean(defaultCabinetTemplate)}
                onResetDefault={handleResetDefaultTemplate}
                unitCustomMaterial={Boolean(activeUnit.customMaterial)}
                hasPanelMaterialOverrides={Boolean(
                  activeUnit.panelOverrides &&
                    Object.values(activeUnit.panelOverrides).some((p) => p.custom_material),
                )}
                orderMaterialDefaults={resolveOrderMaterialCodes(order.header)}
                onResetUnitMaterialToOrder={() =>
                  updateUnitById(activeUnit.id, (u) =>
                    applyUnitMaterialChange(u, {
                      resetToOrderDefaults: resolveOrderMaterialCodes(order.header),
                    }),
                  )
                }
                onClearPanelMaterialOverrides={() =>
                  updateUnitById(activeUnit.id, (u) =>
                    applyUnitMaterialChange(u, { clearPanelOverrides: true }),
                  )
                }
              />
              <button
                type="button"
                onClick={() => setLeftPanelCollapsed(true)}
                title="最小化左側面板"
                className="absolute top-2.5 right-2 z-10 p-1 rounded bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          )
        )}

        {/* Center Main Stage */}
        <main className="flex-1 relative min-w-0">
          {viewMode === 'settings' ? (
            <FactorySettingsView
              config={factoryConfig}
              backendOnline={backendOnline}
              currentOrder={order}
              onRefreshFromBackend={refreshFactoryConfig}
            />
          ) : viewMode === 'forms' ? (
            <OrderFormsPreview
              result={splitResult}
              onSelectUnitAndPanel={handleSelectUnitAndPanelFromForm}
              onUpdateManualRemark={handleUpdateManualRemarkFromForm}
            />
          ) : viewMode === 'table' && activeUnit ? (
            <LoosePartsTableEditor
              unit={activeUnit}
              computedAccessories={splitResult.accessoriesRows}
              hasAccessoriesOverride={Boolean(order.accessoriesOverride)}
              onUpdateUnit={(nextU) => updateUnitById(activeUnit.id, () => nextU)}
              onUpdateAccessoriesOverride={handleUpdateAccessoriesOverride}
              onFocusSinglePanel3D={(partId) => {
                setSelectedPartId(partId);
                setViewMode('panel');
              }}
              onOpenSinglePanel2D={(partId) => {
                setSelectedPartId(partId);
                setViewMode('drawing2d');
              }}
            />
          ) : viewMode === 'drawing2d' && selectedNode ? (
            <ShopDrawing2D
              recipe={selectedNode.recipe}
              panels={unitPanelNodes}
              onSelectPanel={setSelectedPartId}
            />
          ) : (viewMode === 'cabinet' && viewportPanels.length > 0) || selectedNode ? (
            <>
              <Viewport3D
                viewMode={viewMode === 'panel' ? 'panel' : 'cabinet'}
                panels={viewMode === 'panel' ? unitPanelNodes : viewportPanels}
                selectedPartId={selectedNode?.recipe.part_id ?? ''}
                selectedUnitId={activeUnit?.id}
                cameraFitKey={`${viewMode}:${cabinetSceneScope}:${
                  cabinetSceneScope === 'single_unit' ? activeUnit?.id ?? '' : order.header.orderId
                }`}
                explodedFactor={explodedFactor}
                xrayMode={renderMode === 'xray'}
                renderMode={renderMode}
                hideDoors={hideDoors}
                measureMode={measureMode}
                hotspot={hotspot}
                highlightTarget={highlightTarget}
                onSelectPanel={handleSelectPanel3D}
                onFocusPanel={handleFocusPanel}
                onSelectHotspot={setHotspot}
                onResizePanelFromEdge={handleResizePanelFromEdge}
                onMovePanelDelta={handleMovePanelDelta}
                onDragStart={beginHistoryTransaction}
                onDragEnd={commitHistoryTransaction}
                onExitMeasureMode={() => setMeasureMode(false)}
              />

              <div className="no-print pointer-events-none absolute top-3 left-3 flex flex-wrap gap-2 px-3 py-1.5 rounded-md bg-slate-900/85 backdrop-blur border border-slate-800 text-[11px] text-slate-300">
                <span className="font-mono text-sky-300 font-semibold">
                  {cabinetSceneScope === 'all_order' && viewMode === 'cabinet'
                    ? `${order.header.projectName} · 全案 3D 總覽（選中 ${activeUnit?.unitIndex}_${activeUnit?.title}）`
                    : `${activeUnit?.unitIndex}_${activeUnit?.title}`}
                </span>
                <span className="text-slate-600">|</span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                  橘邊：可拖曳改尺寸
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
                  紅邊：🔒固定基準邊
                </span>
              </div>
            </>
          ) : null}
        </main>

        {/* Right Single-Panel Machining & Hardware Inspector (shown in 3D cabinet or single-panel focus mode) */}
        {(viewMode === 'cabinet' || viewMode === 'panel') && selectedNode && (
          rightPanelCollapsed ? (
            <button
              type="button"
              onClick={() => setRightPanelCollapsed(false)}
              title="展開單板造型加工、五金與 DRC"
              className="no-print w-7 shrink-0 bg-slate-900 border-l border-slate-800 hover:bg-slate-800/80 flex flex-col items-center py-3 gap-2 text-slate-400 hover:text-amber-300 transition"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-medium [writing-mode:vertical-rl] tracking-wider">
                造型與五金
              </span>
            </button>
          ) : (
            <div className="no-print relative flex shrink-0 h-full">
              <button
                type="button"
                onClick={() => setRightPanelCollapsed(true)}
                title="最小化右側面板"
                className="absolute top-2.5 left-2 z-10 p-1 rounded bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <MachiningInspector
            recipe={selectedNode.recipe}
            hotspot={hotspot}
            onSelectHotspot={setHotspot}
            onUpdateRecipe={handleUpdateRecipe}
            cabinetDefaultMaterialCode={(() => {
              const ordMats = resolveOrderMaterialCodes(order.header);
              return isDoorOrCountertopRole(selectedNode.recipe.part_role)
                ? activeUnit?.cabinetConfig?.doorMaterialCode ??
                    activeUnit?.doorMaterialCode ??
                    ordMats.doorMaterialCode
                : activeUnit?.cabinetConfig?.carcassMaterialCode ??
                    activeUnit?.carcassMaterialCode ??
                    ordMats.carcassMaterialCode;
            })()}
            highlightTarget={highlightTarget}
            onSelectHighlight={setHighlightTarget}
            isAuxiliary={Boolean(
              isParametricUnit &&
                activeUnit?.cabinetConfig &&
                isAuxiliaryPartId(activeUnit.cabinetConfig, selectedNode.recipe.part_id),
            )}
            hasAuxiliaryOffset={Boolean(
              activeUnit?.cabinetConfig?.auxiliaryPanels
                ?.find((a) => a.id === selectedNode.recipe.part_id)
                ?.offsetMm?.some((v) => Math.abs(v) > 0.01),
            )}
            isRemovable={Boolean(
              isParametricUnit &&
                activeUnit?.cabinetConfig &&
                isRemovableCabinetPartId(activeUnit.cabinetConfig, selectedNode.recipe.part_id),
            )}
            onResetAuxiliaryOffset={() => {
              if (!activeUnit?.cabinetConfig) return;
              const pid = selectedNode.recipe.part_id;
              handleChangeCabinetConfig({
                ...activeUnit.cabinetConfig,
                auxiliaryPanels: activeUnit.cabinetConfig.auxiliaryPanels?.map((a) =>
                  a.id === pid ? { ...a, offsetMm: [0, 0, 0] } : a,
                ),
              });
            }}
            onDuplicateAuxiliary={() => {
              if (!activeUnit?.cabinetConfig) return;
              const existing = activeUnit.cabinetConfig.auxiliaryPanels ?? [];
              const src = existing.find((a) => a.id === selectedNode.recipe.part_id);
              if (!src) return;
              const baseNew = createAuxiliaryPanelSpec(src.preset, existing);
              const cloned = {
                ...src,
                id: baseNew.id,
                offsetMm: [
                  src.offsetMm?.[0] ?? 0,
                  (src.offsetMm?.[1] ?? 0) - 40,
                  src.offsetMm?.[2] ?? 0,
                ] as [number, number, number],
              };
              handleChangeCabinetConfig({
                ...activeUnit.cabinetConfig,
                auxiliaryPanels: [...existing, cloned],
              });
              setSelectedPartId(cloned.id);
            }}
            onRemoveFromCabinet={() => {
              if (!activeUnit?.cabinetConfig) return;
              const pid = selectedNode.recipe.part_id;
              const nextCfg = removePartFromCabinetConfig(activeUnit.cabinetConfig, pid);
              handleChangeCabinetConfig(nextCfg);
              const fallback = unitPanelNodes.find((n) => n.recipe.part_id !== pid);
              if (fallback) setSelectedPartId(fallback.recipe.part_id);
            }}
          />
            </div>
          )
        )}
      </div>
    </div>
  );
}

export default App;
