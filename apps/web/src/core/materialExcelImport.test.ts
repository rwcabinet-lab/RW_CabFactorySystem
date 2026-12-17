import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { DEFAULT_MATERIALS } from './factoryConfig';
import {
  buildMaterialsTemplateWorkbookBytes,
  mergeImportedMaterials,
  parseMaterialsFromWorkbookBuffer,
} from './materialExcelImport';

describe('materialExcelImport', () => {
  it('builds a valid .xlsx template and parses it back cleanly with 9mm & 36mm thicknesses', () => {
    const bytes = buildMaterialsTemplateWorkbookBytes();
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const parsed = parseMaterialsFromWorkbookBuffer(ab);

    expect(parsed.errors).toHaveLength(0);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].code).toBe('ER708');
    expect(parsed.items[0].supportedThicknesses).toEqual([8, 9, 18, 25, 30, 36, 40]);
    expect(parsed.items[1].code).toBe('ER928');
  });

  it('merges imported materials in upsert and replace modes and skips rows missing code', () => {
    const ws = XLSX.utils.json_to_sheet([
      {
        花色代號: 'ER708',
        壓紋: 'ST9',
        花色名稱: 'ER708 調價後',
        支援厚度: '9/18/36',
        '單價/才': 99,
      },
      {
        花色代號: 'ER888',
        花色名稱: 'ER888 批次匯入新色',
        支援厚度: '8,18,36',
        大板長: 2440,
        大板寬: 1220,
        '單價/才': 115,
        圖片: 'https://example.com/ER888.png',
        啟用: '是',
      },
      {
        花色代號: '',
        花色名稱: '無效列',
      },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsed = parseMaterialsFromWorkbookBuffer(buf);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.errors).toHaveLength(1);

    const upserted = mergeImportedMaterials(DEFAULT_MATERIALS, parsed.items, 'upsert');
    expect(upserted.updated).toBe(1);
    expect(upserted.added).toBe(1);
    expect(upserted.next.length).toBe(DEFAULT_MATERIALS.length + 1);
    expect(upserted.next.find((m) => m.code === 'ER708')?.unitPricePerCai).toBe(99);
    expect(upserted.next.find((m) => m.code === 'ER888')?.supportedThicknesses).toEqual([8, 18, 36]);
    expect(upserted.next.find((m) => m.code === 'ER888')?.imageUrl).toBe(
      'https://example.com/ER888.png',
    );

    const replaced = mergeImportedMaterials(DEFAULT_MATERIALS, parsed.items, 'replace');
    expect(replaced.next).toHaveLength(2);
  });
});
