import * as XLSX from 'xlsx';
import type { FactoryConfig, MaterialConfigItem } from './factoryConfig';

export interface MaterialExcelParseResult {
  items: MaterialConfigItem[];
  errors: string[];
}

function pickCell(row: Record<string, unknown>, keys: string[]): string {
  const normalizedMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    normalizedMap.set(k.trim().toLowerCase(), v);
  }
  for (const k of keys) {
    const val = normalizedMap.get(k.toLowerCase());
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function parseBooleanCell(raw: string, defaultVal: boolean): boolean {
  if (!raw) return defaultVal;
  const s = raw.trim().toLowerCase();
  if (['0', 'n', 'no', 'false', '否', '停用', '無'].includes(s)) return false;
  if (['1', 'y', 'yes', 'true', '是', '啟用', '有'].includes(s)) return true;
  return defaultVal;
}

function parseNumberCell(raw: string, fallback: number, min = 0): number {
  if (!raw) return fallback;
  const n = Number(raw.replace(/,/g, '').trim());
  if (!Number.isFinite(n) || n < min) return fallback;
  return n;
}

function parseThicknessList(raw: string): number[] {
  if (!raw) return [8, 18, 25, 30, 40];
  const nums = raw
    .split(/[,/、;\s|]+/)
    .map((s) => Number(s.replace(/mm|t/gi, '').trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return [8, 18, 25, 30, 40];
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

function normalizeHex(raw: string, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned;
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return `#${cleaned}`;
  return fallback;
}

/**
 * 解析 Excel (.xlsx/.xls) 或 CSV 檔案位元組為板色設定清單
 */
export function parseMaterialsFromWorkbookBuffer(buffer: ArrayBuffer): MaterialExcelParseResult {
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    return { items: [], errors: ['檔案中找不到任何工作表'] };
  }

  const sheet = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rows.length === 0) {
    return { items: [], errors: ['工作表內沒有資料列'] };
  }

  const items: MaterialConfigItem[] = [];
  const errors: string[] = [];

  rows.forEach((row, idx) => {
    const rowNo = idx + 2; // Excel header is row 1
    const code = pickCell(row, ['板色編碼', '花色代號', '板色代號', '代號', '料號', 'code']);
    if (!code) {
      errors.push(`第 ${rowNo} 列缺少「板色編碼」，已略過`);
      return;
    }

    const name = pickCell(row, ['板色名稱', '花色名稱', '名稱', '品名', 'name']) || code;
    const textureCode =
      pickCell(row, ['壓紋', '壓紋碼', '壓紋代號', 'texture', 'textureCode']) || undefined;
    const supportedThicknesses = parseThicknessList(
      pickCell(row, ['支援厚度', '支援厚度 (mm)', '厚度', 'supportedThicknesses']),
    );
    const defaultThicknessMm: 18 | 19 =
      supportedThicknesses.includes(19) && !supportedThicknesses.includes(18) ? 19 : 18;

    const sheetLengthMm = parseNumberCell(
      pickCell(row, ['大板長', '大板長 (mm)', '長', 'sheetLengthMm']),
      2800,
      500,
    );
    const sheetWidthMm = parseNumberCell(
      pickCell(row, ['大板寬', '大板寬 (mm)', '寬', 'sheetWidthMm']),
      2070,
      500,
    );
    const unitPricePerCai = parseNumberCell(
      pickCell(row, ['單價/才', '才單價', '單價', 'unitPricePerCai']),
      85,
      0,
    );
    const weightPerCaiKg = parseNumberCell(
      pickCell(row, ['kg/才', '每才重量', '重量', 'weightPerCaiKg']),
      1.2,
      0.1,
    );
    const colorHex = normalizeHex(pickCell(row, ['底色', '顏色', 'colorHex']), '#d7b892');
    const grainColorHex = normalizeHex(
      pickCell(row, ['木紋色', '紋理色', 'grainColorHex']),
      '#b99368',
    );
    const hasGrain = parseBooleanCell(pickCell(row, ['有木紋', '木紋', 'hasGrain']), true);
    const imageUrl =
      pickCell(row, ['圖片', '圖片網址', '圖片路徑', '板色圖片', 'image', 'imageUrl']) ||
      undefined;
    const active = parseBooleanCell(pickCell(row, ['啟用', '狀態', 'active']), true);

    items.push({
      code,
      name,
      textureCode,
      defaultThicknessMm,
      supportedThicknesses,
      sheetLengthMm,
      sheetWidthMm,
      unitPricePerCai,
      weightPerCaiKg,
      colorHex,
      grainColorHex,
      hasGrain,
      imageUrl,
      active,
    });
  });

  return { items, errors };
}

export function getMaterialUniqueKey(m: Pick<MaterialConfigItem, 'code' | 'textureCode'>): string {
  return `${m.code.trim().toUpperCase()}|${(m.textureCode ?? '').trim().toUpperCase()}`;
}

/**
 * 合併匯入板色至現有清單（以 板色編碼 + 壓紋 作為唯一鍵；upsert: 同鍵更新、新鍵新增；replace: 整批取代）
 */
export function mergeImportedMaterials(
  existing: MaterialConfigItem[],
  imported: MaterialConfigItem[],
  mode: 'upsert' | 'replace' = 'upsert',
): { next: MaterialConfigItem[]; added: number; updated: number } {
  if (mode === 'replace') {
    return { next: imported, added: imported.length, updated: 0 };
  }

  const next = existing.map((m) => ({ ...m }));
  const indexByKey = new Map<string, number>();
  next.forEach((m, idx) => indexByKey.set(getMaterialUniqueKey(m), idx));

  let added = 0;
  let updated = 0;
  for (const item of imported) {
    const key = getMaterialUniqueKey(item);
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      next[existingIdx] = {
        ...next[existingIdx],
        ...item,
      };
      updated += 1;
    } else {
      indexByKey.set(key, next.length);
      next.push(item);
      added += 1;
    }
  }
  return { next, added, updated };
}

/**
 * 產生板色批次匯入 Excel 範本 (.xlsx)
 */
export function buildMaterialsTemplateWorkbookBytes(): Uint8Array {
  const sampleRows = [
    {
      板色編碼: 'ER708',
      壓紋: 'ST9',
      板色名稱: 'ER708 淺灰橡木 (ST9)',
      支援厚度: '8,9,18,25,30,36,40',
      大板長: 2800,
      大板寬: 2070,
      啟用: '是',
    },
    {
      板色編碼: 'ER928',
      壓紋: 'SM',
      板色名稱: 'ER928 優質白 (素色)',
      支援厚度: '8,18,25,30,40',
      大板長: 2800,
      大板寬: 2070,
      啟用: '是',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '板色設定');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

/**
 * 將完整工廠參數資料庫（板色、封邊、五金、外購、加工）匯出為多工作表 Excel (.xlsx)
 */
export function exportFactoryConfigToExcelBytes(config: FactoryConfig): Uint8Array {
  const wb = XLSX.utils.book_new();

  const materialRows = config.materials.map((m) => ({
    板色編碼: m.code,
    壓紋: m.textureCode ?? '',
    板色名稱: m.name,
    支援厚度: m.supportedThicknesses.join(','),
    大板長: m.sheetLengthMm,
    大板寬: m.sheetWidthMm,
    啟用: m.active ? '是' : '否',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(materialRows), '1_板色設定');

  const edgeRows = config.edgeBanding.rules.map((r) => ({
    代號: r.code,
    說明標籤: r.label,
    料號前綴: r.materialPrefix,
    封邊厚mm: r.thicknessMm,
    單邊扣尺mm: r.deductionMm,
    頭尾損耗mm: r.trimWastePerEdgeMm,
    捲長m: r.rollLengthM,
    單價_m: r.pricePerMeter,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(edgeRows), '2_封邊規則');

  const accRows = config.hardware.accessories.map((a) => ({
    五金料號: a.code,
    品名: a.name,
    分類: a.category,
    單位: a.unit,
    備品率: a.spareRate,
    包裝量: a.packSize,
    單價: a.unitPrice,
    備註: a.remark ?? '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(accRows), '3_五金配件');

  const outRows = config.hardware.outsourcedPresets.map((o) => ({
    代號: o.code,
    規格品名範本: o.nameTemplate,
    預設供應商: o.vendor,
    單位: o.unitLabel,
    預估單價: o.unitPrice,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(outRows), '4_外購品範本');

  const featRows = config.machining.features.map((f) => ({
    加工代碼: f.feature_code,
    名稱: f.name,
    類別: f.category,
    支援厚度: f.supported_thickness.join(','),
    計價模式: f.pricing.mode,
    單價: f.pricing.mode === 'matrix_lookup' ? '二維查表' : f.pricing.unit_price,
    基本才: f.pricing.mode === 'per_cai' ? f.pricing.min_cai : '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(featRows), '5_加工造型');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}
