import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database } from 'sql.js';
import {
  createDefaultFactoryConfig,
  createDefaultMachiningConfig,
  DEFAULT_EDGE_BANDING,
  DEFAULT_HARDWARE,
  DEFAULT_MATERIALS,
} from './seed.js';
import type {
  ConfigAuditLogEntry,
  EdgeBandingConfig,
  EdgeBandingRule,
  FactoryConfig,
  HardwareAccessoryRule,
  HardwareConfig,
  HardwareDrillingDefaults,
  MachiningConfig,
  MachiningFeatureConfig,
  MaterialConfigItem,
  OutsourcedPresetConfig,
  OversizeRuleParams,
  SawOptimizationParams,
} from './types.js';

export class FactoryConfigDatabase {
  private db: Database;
  private filePath: string | null;

  private constructor(db: Database, filePath: string | null) {
    this.db = db;
    this.filePath = filePath;
  }

  static async open(dbFilePath?: string | null): Promise<FactoryConfigDatabase> {
    const SQL = await initSqlJs();
    const resolvedPath =
      dbFilePath === null
        ? null
        : dbFilePath ?? path.resolve(process.cwd(), 'data/rw_cab_factory.sqlite');

    let db: Database;
    if (resolvedPath && fs.existsSync(resolvedPath)) {
      const buf = fs.readFileSync(resolvedPath);
      db = new SQL.Database(buf);
    } else {
      db = new SQL.Database();
    }

    const instance = new FactoryConfigDatabase(db, resolvedPath);
    instance.initSchema();
    instance.seedIfEmpty();
    return instance;
  }

  private persist(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = this.db.export();
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(data));
    fs.renameSync(tmp, this.filePath);
  }

  private initSchema(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS materials (
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        texture_code TEXT NOT NULL DEFAULT '',
        default_thickness_mm INTEGER NOT NULL,
        supported_thicknesses_json TEXT NOT NULL,
        sheet_length_mm REAL NOT NULL,
        sheet_width_mm REAL NOT NULL,
        unit_price_per_cai REAL NOT NULL,
        weight_per_cai_kg REAL NOT NULL,
        color_hex TEXT NOT NULL,
        grain_color_hex TEXT NOT NULL,
        has_grain INTEGER NOT NULL,
        image_url TEXT,
        active INTEGER NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (code, texture_code)
      );

      CREATE TABLE IF NOT EXISTS edge_banding_rules (
        code TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        material_prefix TEXT NOT NULL,
        thickness_mm REAL NOT NULL,
        deduction_mm REAL NOT NULL,
        trim_waste_per_edge_mm REAL NOT NULL,
        roll_length_m REAL NOT NULL,
        price_per_meter REAL NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS hardware_accessories (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        unit TEXT NOT NULL,
        spare_rate REAL NOT NULL,
        pack_size INTEGER NOT NULL,
        unit_price REAL NOT NULL,
        remark TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS outsourced_presets (
        code TEXT PRIMARY KEY,
        name_template TEXT NOT NULL,
        vendor TEXT NOT NULL,
        unit_label TEXT NOT NULL,
        unit_price REAL NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS machining_features (
        feature_code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        supported_thickness_json TEXT NOT NULL,
        geometry_spec_json TEXT,
        ui_params_json TEXT,
        constraints_json TEXT NOT NULL,
        pricing_json TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS factory_kv (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS config_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        section TEXT NOT NULL,
        summary TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    // Migrate existing materials table if image_url column is missing or PK is single-column (code only)
    const cols = this.queryAll<{ name: string; pk: number }>('PRAGMA table_info(materials)');
    if (!cols.some((c) => c.name === 'image_url')) {
      this.db.run('ALTER TABLE materials ADD COLUMN image_url TEXT');
    }
    const pkCount = cols.filter((c) => c.pk > 0).length;
    if (pkCount === 1) {
      this.db.run(`
        CREATE TABLE materials_v2 (
          code TEXT NOT NULL,
          name TEXT NOT NULL,
          texture_code TEXT NOT NULL DEFAULT '',
          default_thickness_mm INTEGER NOT NULL,
          supported_thicknesses_json TEXT NOT NULL,
          sheet_length_mm REAL NOT NULL,
          sheet_width_mm REAL NOT NULL,
          unit_price_per_cai REAL NOT NULL,
          weight_per_cai_kg REAL NOT NULL,
          color_hex TEXT NOT NULL,
          grain_color_hex TEXT NOT NULL,
          has_grain INTEGER NOT NULL,
          image_url TEXT,
          active INTEGER NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (code, texture_code)
        );
        INSERT INTO materials_v2
        SELECT code, name, COALESCE(texture_code, ''), default_thickness_mm, supported_thicknesses_json,
               sheet_length_mm, sheet_width_mm, unit_price_per_cai, weight_per_cai_kg,
               color_hex, grain_color_hex, has_grain, image_url, active, sort_order
        FROM materials;
        DROP TABLE materials;
        ALTER TABLE materials_v2 RENAME TO materials;
      `);
    }
  }

  private getKv<T>(key: string): T | null {
    const stmt = this.db.prepare('SELECT value_json FROM factory_kv WHERE key = ?');
    stmt.bind([key]);
    let result: T | null = null;
    if (stmt.step()) {
      const row = stmt.getAsObject() as { value_json: string };
      result = JSON.parse(row.value_json) as T;
    }
    stmt.free();
    return result;
  }

  private setKv(key: string, value: unknown): void {
    this.db.run(
      'INSERT INTO factory_kv (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
      [key, JSON.stringify(value)],
    );
  }

  private seedIfEmpty(): void {
    const meta = this.getKv<{ version: number; updatedAt: string }>('meta');
    if (meta) return;

    const def = createDefaultFactoryConfig();
    this.db.run('BEGIN TRANSACTION');
    try {
      this.writeMaterialsRows(def.materials);
      this.writeEdgeBandingRows(def.edgeBanding);
      this.writeHardwareRows(def.hardware);
      this.writeMachiningRows(def.machining);
      this.setKv('meta', { version: 1, updatedAt: def.updatedAt });
      this.appendAuditLog('init', '初始化系統預設板色、五金、封邊與加工參數主檔');
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  private appendAuditLog(section: string, summary: string): void {
    this.db.run(
      'INSERT INTO config_audit_logs (section, summary, updated_at) VALUES (?, ?, ?)',
      [section, summary, new Date().toISOString()],
    );
  }

  private bumpVersion(): { version: number; updatedAt: string } {
    const prev = this.getKv<{ version: number; updatedAt: string }>('meta');
    const next = {
      version: (prev?.version ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    this.setKv('meta', next);
    return next;
  }

  private writeMaterialsRows(materials: MaterialConfigItem[]): void {
    this.db.run('DELETE FROM materials');
    const stmt = this.db.prepare(`
      INSERT INTO materials (
        code, name, texture_code, default_thickness_mm, supported_thicknesses_json,
        sheet_length_mm, sheet_width_mm, unit_price_per_cai, weight_per_cai_kg,
        color_hex, grain_color_hex, has_grain, image_url, active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    materials.forEach((m, idx) => {
      stmt.run([
        m.code,
        m.name,
        m.textureCode ?? '',
        m.defaultThicknessMm,
        JSON.stringify(m.supportedThicknesses),
        m.sheetLengthMm,
        m.sheetWidthMm,
        m.unitPricePerCai,
        m.weightPerCaiKg,
        m.colorHex,
        m.grainColorHex,
        m.hasGrain ? 1 : 0,
        m.imageUrl ?? null,
        m.active ? 1 : 0,
        idx,
      ]);
    });
    stmt.free();
  }

  private writeEdgeBandingRows(edgeBanding: EdgeBandingConfig): void {
    this.db.run('DELETE FROM edge_banding_rules');
    const stmt = this.db.prepare(`
      INSERT INTO edge_banding_rules (
        code, label, material_prefix, thickness_mm, deduction_mm,
        trim_waste_per_edge_mm, roll_length_m, price_per_meter, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    edgeBanding.rules.forEach((r, idx) => {
      stmt.run([
        r.code,
        r.label,
        r.materialPrefix,
        r.thicknessMm,
        r.deductionMm,
        r.trimWastePerEdgeMm,
        r.rollLengthM,
        r.pricePerMeter,
        idx,
      ]);
    });
    stmt.free();
    this.setKv('edgeBandingOptions', {
      postMillingWastePerEdgeMm: edgeBanding.postMillingWastePerEdgeMm,
      includeCutFeatureBanding: edgeBanding.includeCutFeatureBanding,
    });
  }

  private writeHardwareRows(hardware: HardwareConfig): void {
    this.db.run('DELETE FROM hardware_accessories');
    const accStmt = this.db.prepare(`
      INSERT INTO hardware_accessories (
        code, name, category, unit, spare_rate, pack_size, unit_price, remark, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    hardware.accessories.forEach((a, idx) => {
      accStmt.run([
        a.code,
        a.name,
        a.category,
        a.unit,
        a.spareRate,
        a.packSize,
        a.unitPrice,
        a.remark ?? null,
        idx,
      ]);
    });
    accStmt.free();

    this.db.run('DELETE FROM outsourced_presets');
    const outStmt = this.db.prepare(`
      INSERT INTO outsourced_presets (
        code, name_template, vendor, unit_label, unit_price, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    hardware.outsourcedPresets.forEach((o, idx) => {
      outStmt.run([o.code, o.nameTemplate, o.vendor, o.unitLabel, o.unitPrice, idx]);
    });
    outStmt.free();

    this.setKv('drillingDefaults', hardware.drillingDefaults);
  }

  private writeMachiningRows(machining: MachiningConfig): void {
    this.db.run('DELETE FROM machining_features');
    const featStmt = this.db.prepare(`
      INSERT INTO machining_features (
        feature_code, name, category, supported_thickness_json,
        geometry_spec_json, ui_params_json, constraints_json, pricing_json, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    machining.features.forEach((f, idx) => {
      featStmt.run([
        f.feature_code,
        f.name,
        f.category,
        JSON.stringify(f.supported_thickness),
        f.geometry_spec ? JSON.stringify(f.geometry_spec) : null,
        f.ui_params ? JSON.stringify(f.ui_params) : null,
        JSON.stringify(f.constraints),
        JSON.stringify(f.pricing),
        idx,
      ]);
    });
    featStmt.free();

    this.setKv('catalogVersion', machining.catalogVersion);
    this.setKv('oversizeRules', machining.oversizeRules);
    this.setKv('sawOptimization', machining.sawOptimization);
  }

  private queryAll<T>(sql: string): T[] {
    const stmt = this.db.prepare(sql);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  getConfig(): FactoryConfig {
    const meta = this.getKv<{ version: number; updatedAt: string }>('meta') ?? {
      version: 1,
      updatedAt: new Date().toISOString(),
    };

    const matRows = this.queryAll<{
      code: string;
      name: string;
      texture_code: string | null;
      default_thickness_mm: number;
      supported_thicknesses_json: string;
      sheet_length_mm: number;
      sheet_width_mm: number;
      unit_price_per_cai: number;
      weight_per_cai_kg: number;
      color_hex: string;
      grain_color_hex: string;
      has_grain: number;
      image_url: string | null;
      active: number;
    }>('SELECT * FROM materials ORDER BY sort_order ASC');

    const materials: MaterialConfigItem[] = matRows.map((r) => ({
      code: r.code,
      name: r.name,
      textureCode: r.texture_code ? r.texture_code : undefined,
      defaultThicknessMm: r.default_thickness_mm === 19 ? 19 : 18,
      supportedThicknesses: JSON.parse(r.supported_thicknesses_json) as number[],
      sheetLengthMm: r.sheet_length_mm,
      sheetWidthMm: r.sheet_width_mm,
      unitPricePerCai: r.unit_price_per_cai,
      weightPerCaiKg: r.weight_per_cai_kg,
      colorHex: r.color_hex,
      grainColorHex: r.grain_color_hex,
      hasGrain: r.has_grain === 1,
      imageUrl: r.image_url ?? undefined,
      active: r.active === 1,
    }));

    const ebRows = this.queryAll<{
      code: string;
      label: string;
      material_prefix: string;
      thickness_mm: number;
      deduction_mm: number;
      trim_waste_per_edge_mm: number;
      roll_length_m: number;
      price_per_meter: number;
    }>('SELECT * FROM edge_banding_rules ORDER BY sort_order ASC');

    const ebOptions = this.getKv<{
      postMillingWastePerEdgeMm: number;
      includeCutFeatureBanding: boolean;
    }>('edgeBandingOptions') ?? {
      postMillingWastePerEdgeMm: DEFAULT_EDGE_BANDING.postMillingWastePerEdgeMm,
      includeCutFeatureBanding: DEFAULT_EDGE_BANDING.includeCutFeatureBanding,
    };

    const edgeBanding: EdgeBandingConfig = {
      rules: ebRows.map((r) => ({
        code: r.code,
        label: r.label,
        materialPrefix: r.material_prefix,
        thicknessMm: r.thickness_mm,
        deductionMm: r.deduction_mm,
        trimWastePerEdgeMm: r.trim_waste_per_edge_mm,
        rollLengthM: r.roll_length_m,
        pricePerMeter: r.price_per_meter,
      })),
      postMillingWastePerEdgeMm: ebOptions.postMillingWastePerEdgeMm,
      includeCutFeatureBanding: ebOptions.includeCutFeatureBanding,
    };

    const accRows = this.queryAll<{
      code: string;
      name: string;
      category: HardwareAccessoryRule['category'];
      unit: string;
      spare_rate: number;
      pack_size: number;
      unit_price: number;
      remark: string | null;
    }>('SELECT * FROM hardware_accessories ORDER BY sort_order ASC');

    const outRows = this.queryAll<{
      code: string;
      name_template: string;
      vendor: string;
      unit_label: string;
      unit_price: number;
    }>('SELECT * FROM outsourced_presets ORDER BY sort_order ASC');

    const drillingDefaults =
      this.getKv<HardwareDrillingDefaults>('drillingDefaults') ??
      structuredClone(DEFAULT_HARDWARE.drillingDefaults);

    const hardware: HardwareConfig = {
      accessories: accRows.map((r) => ({
        code: r.code,
        name: r.name,
        category: r.category,
        unit: r.unit,
        spareRate: r.spare_rate,
        packSize: r.pack_size,
        unitPrice: r.unit_price,
        remark: r.remark ?? undefined,
      })),
      drillingDefaults,
      outsourcedPresets: outRows.map((r) => ({
        code: r.code,
        nameTemplate: r.name_template,
        vendor: r.vendor,
        unitLabel: r.unit_label,
        unitPrice: r.unit_price,
      })),
    };

    const featRows = this.queryAll<{
      feature_code: string;
      name: string;
      category: MachiningFeatureConfig['category'];
      supported_thickness_json: string;
      geometry_spec_json: string | null;
      ui_params_json: string | null;
      constraints_json: string;
      pricing_json: string;
    }>('SELECT * FROM machining_features ORDER BY sort_order ASC');

    const defMachining = createDefaultMachiningConfig();
    const machining: MachiningConfig = {
      catalogVersion: this.getKv<string>('catalogVersion') ?? defMachining.catalogVersion,
      features: featRows.map((r) => ({
        feature_code: r.feature_code,
        name: r.name,
        category: r.category,
        supported_thickness: JSON.parse(r.supported_thickness_json) as number[],
        geometry_spec: r.geometry_spec_json
          ? (JSON.parse(r.geometry_spec_json) as MachiningFeatureConfig['geometry_spec'])
          : undefined,
        ui_params: r.ui_params_json
          ? (JSON.parse(r.ui_params_json) as MachiningFeatureConfig['ui_params'])
          : undefined,
        constraints: JSON.parse(r.constraints_json) as MachiningFeatureConfig['constraints'],
        pricing: JSON.parse(r.pricing_json) as MachiningFeatureConfig['pricing'],
      })),
      oversizeRules:
        this.getKv<OversizeRuleParams>('oversizeRules') ?? defMachining.oversizeRules,
      sawOptimization:
        this.getKv<SawOptimizationParams>('sawOptimization') ?? defMachining.sawOptimization,
    };

    return {
      version: meta.version,
      updatedAt: meta.updatedAt,
      materials,
      edgeBanding,
      hardware,
      machining,
    };
  }

  saveMaterials(materials: MaterialConfigItem[]): FactoryConfig {
    this.db.run('BEGIN TRANSACTION');
    try {
      this.writeMaterialsRows(materials);
      this.bumpVersion();
      this.appendAuditLog('materials', `更新板色主檔（共 ${materials.length} 筆）`);
      this.db.run('COMMIT');
      this.persist();
      return this.getConfig();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  saveEdgeBanding(edgeBanding: EdgeBandingConfig): FactoryConfig {
    this.db.run('BEGIN TRANSACTION');
    try {
      this.writeEdgeBandingRows(edgeBanding);
      this.bumpVersion();
      this.appendAuditLog('edgeBanding', `更新封邊規則與扣尺損耗（${edgeBanding.rules.length} 類）`);
      this.db.run('COMMIT');
      this.persist();
      return this.getConfig();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  saveHardware(hardware: HardwareConfig): FactoryConfig {
    this.db.run('BEGIN TRANSACTION');
    try {
      this.writeHardwareRows(hardware);
      this.bumpVersion();
      this.appendAuditLog(
        'hardware',
        `更新五金參數（配件 ${hardware.accessories.length} 項 / 外購 ${hardware.outsourcedPresets.length} 項）`,
      );
      this.db.run('COMMIT');
      this.persist();
      return this.getConfig();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  saveMachining(machining: MachiningConfig): FactoryConfig {
    this.db.run('BEGIN TRANSACTION');
    try {
      this.writeMachiningRows(machining);
      this.bumpVersion();
      this.appendAuditLog(
        'machining',
        `更新加工參數、加大方案與電子鋸參數（造型 ${machining.features.length} 項）`,
      );
      this.db.run('COMMIT');
      this.persist();
      return this.getConfig();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  saveFullConfig(config: FactoryConfig): FactoryConfig {
    this.db.run('BEGIN TRANSACTION');
    try {
      this.writeMaterialsRows(config.materials);
      this.writeEdgeBandingRows(config.edgeBanding);
      this.writeHardwareRows(config.hardware);
      this.writeMachiningRows(config.machining);
      this.bumpVersion();
      this.appendAuditLog('all', '整批匯入/覆寫工廠參數設定');
      this.db.run('COMMIT');
      this.persist();
      return this.getConfig();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  resetConfig(
    section: 'all' | 'materials' | 'edgeBanding' | 'hardware' | 'machining' = 'all',
  ): FactoryConfig {
    const def = createDefaultFactoryConfig();
    this.db.run('BEGIN TRANSACTION');
    try {
      if (section === 'all' || section === 'materials') {
        this.writeMaterialsRows(structuredClone(DEFAULT_MATERIALS));
      }
      if (section === 'all' || section === 'edgeBanding') {
        this.writeEdgeBandingRows(structuredClone(DEFAULT_EDGE_BANDING));
      }
      if (section === 'all' || section === 'hardware') {
        this.writeHardwareRows(structuredClone(DEFAULT_HARDWARE));
      }
      if (section === 'all' || section === 'machining') {
        this.writeMachiningRows(def.machining);
      }
      this.bumpVersion();
      this.appendAuditLog(section, `還原預設值：${section}`);
      this.db.run('COMMIT');
      this.persist();
      return this.getConfig();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  getAuditLogs(limit = 30): ConfigAuditLogEntry[] {
    const stmt = this.db.prepare(
      'SELECT id, section, summary, updated_at FROM config_audit_logs ORDER BY id DESC LIMIT ?',
    );
    stmt.bind([limit]);
    const rows: ConfigAuditLogEntry[] = [];
    while (stmt.step()) {
      const r = stmt.getAsObject() as {
        id: number;
        section: string;
        summary: string;
        updated_at: string;
      };
      rows.push({
        id: r.id,
        section: r.section,
        summary: r.summary,
        updatedAt: r.updated_at,
      });
    }
    stmt.free();
    return rows;
  }

  exportSqliteBytes(): Uint8Array {
    return this.db.export();
  }

  close(): void {
    this.db.close();
  }
}
