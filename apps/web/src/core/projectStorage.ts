import { CABINET_PRESETS } from './cabinetBuilder';
import type { WorkOrder } from './types';

export interface ProjectFileEnvelope {
  format: 'rw-cabinet-project';
  version: 1;
  savedAt: string;
  order: WorkOrder;
}

const DRAFT_STORAGE_KEY = 'rw_cabinet_active_draft_v1';

/**
 * 產生新的空白工單（含預設 1 座標準雙門地櫃，方便開新檔後立即在 3D 與明細中編輯）
 */
export function createBlankWorkOrder(opts?: {
  projectName?: string;
  customerName?: string;
  withStarterCabinet?: boolean;
}): WorkOrder {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const seq = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');

  const due = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);
  const dueStr = `${due.getFullYear()}/${due.getMonth() + 1}/${due.getDate()}`;

  const starterCfg = structuredClone(CABINET_PRESETS.base_double_door.config);

  return {
    header: {
      orderId: `${y}${m}${d}-${seq}`,
      projectName: opts?.projectName ?? '新專案案件',
      contactPhone: '',
      splitterStaff: '',
      customerName: opts?.customerName ?? '',
      orderType: '訂單',
      defaultDoorMaterial: 'ER708_18mm_純白',
      dueDate: dueStr,
      defaultCarcassMaterial: 'ER708_18mm_純白',
      shipmentStage: '備料',
      defaultJointMethod: 'K1',
      deliveryAddress: '',
      deliveryContact: '',
      deliveryPhone: '',
      orderRemark: '',
    },
    units:
      opts?.withStarterCabinet === false
        ? []
        : [
            {
              id: `u-${Date.now().toString(36)}`,
              unitIndex: '01',
              title: '基本櫃',
              kind: 'parametric_cabinet',
              widthMm: starterCfg.widthMm,
              depthMm: starterCfg.depthMm,
              heightMm: starterCfg.heightMm,
              unitQty: 1,
              cabinetConfig: starterCfg,
            },
          ],
  };
}

/**
 * 將工單序列化為 `.rwproj.json` 專案檔字串
 */
export function serializeProjectFile(order: WorkOrder): string {
  const envelope: ProjectFileEnvelope = {
    format: 'rw-cabinet-project',
    version: 1,
    savedAt: new Date().toISOString(),
    order,
  };
  return JSON.stringify(envelope, null, 2);
}

/**
 * 解析專案檔 JSON（同時相容 `.rwproj.json` 封裝格式與純 `WorkOrder` JSON）
 */
export function parseProjectFile(
  jsonText: string,
): { ok: true; order: WorkOrder; savedAt?: string } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: '檔案內容不是有效的 JSON 物件' };
    }

    let candidateOrder: unknown = parsed;
    let savedAt: string | undefined;

    if (parsed.format === 'rw-cabinet-project' && 'order' in parsed) {
      candidateOrder = parsed.order;
      if (typeof parsed.savedAt === 'string') {
        savedAt = parsed.savedAt;
      }
    }

    if (!candidateOrder || typeof candidateOrder !== 'object') {
      return { ok: false, error: '找不到工單資料 (order)' };
    }

    const obj = candidateOrder as Partial<WorkOrder>;
    if (!obj.header || typeof obj.header.orderId !== 'string' || !Array.isArray(obj.units)) {
      return { ok: false, error: '工單格式不符（缺少 header.orderId 或 units 陣列）' };
    }

    return { ok: true, order: obj as WorkOrder, savedAt };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `JSON 解析失敗：${err.message}` : 'JSON 解析失敗',
    };
  }
}

export function saveDraftToStorage(order: WorkOrder): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(DRAFT_STORAGE_KEY, serializeProjectFile(order));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadDraftFromStorage(): WorkOrder | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const res = parseProjectFile(raw);
    return res.ok ? res.order : null;
  } catch {
    return null;
  }
}
