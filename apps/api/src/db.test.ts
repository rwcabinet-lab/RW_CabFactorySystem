import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FactoryConfigDatabase } from './db.js';

describe('FactoryConfigDatabase (SQLite)', () => {
  it('seeds default materials, edgeBanding, hardware, and machining on first open and persists across reopen', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-cab-db-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');

    const db1 = await FactoryConfigDatabase.open(dbPath);
    const cfg1 = db1.getConfig();
    expect(cfg1.materials.length).toBe(9);
    expect(cfg1.edgeBanding.rules.map((r) => r.code)).toEqual(['P', 'A', 'A29', 'P55']);
    expect(cfg1.hardware.accessories.length).toBeGreaterThan(10);
    expect(cfg1.machining.features.length).toBeGreaterThan(10);
    expect(cfg1.version).toBe(1);

    // Modify edge banding deduction and add a new material
    const nextMaterials = [
      ...cfg1.materials,
      {
        code: 'ER999',
        name: 'ER999 測試新花色',
        textureCode: 'ST12',
        defaultThicknessMm: 18 as const,
        supportedThicknesses: [8, 18, 25],
        sheetLengthMm: 2800,
        sheetWidthMm: 2070,
        unitPricePerCai: 110,
        weightPerCaiKg: 1.2,
        colorHex: '#cccccc',
        grainColorHex: '#aaaaaa',
        hasGrain: false,
        active: true,
      },
    ];
    db1.saveMaterials(nextMaterials);

    const nextEb = {
      ...cfg1.edgeBanding,
      rules: cfg1.edgeBanding.rules.map((r) =>
        r.code === 'A' ? { ...r, deductionMm: 1.0, pricePerMeter: 25 } : r,
      ),
    };
    db1.saveEdgeBanding(nextEb);
    db1.close();

    // Reopen from disk and verify persistence
    const db2 = await FactoryConfigDatabase.open(dbPath);
    const cfg2 = db2.getConfig();
    expect(cfg2.version).toBe(3);
    expect(cfg2.materials.some((m) => m.code === 'ER999')).toBe(true);
    expect(cfg2.edgeBanding.rules.find((r) => r.code === 'A')?.deductionMm).toBe(1.0);
    expect(cfg2.edgeBanding.rules.find((r) => r.code === 'A')?.pricePerMeter).toBe(25);

    const logs = db2.getAuditLogs();
    expect(logs.length).toBeGreaterThanOrEqual(3);
    expect(logs[0].section).toBe('edgeBanding');

    // Reset edgeBanding only
    const afterReset = db2.resetConfig('edgeBanding');
    expect(afterReset.edgeBanding.rules.find((r) => r.code === 'A')?.deductionMm).toBe(0.5);
    expect(afterReset.materials.some((m) => m.code === 'ER999')).toBe(true);

    db2.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
