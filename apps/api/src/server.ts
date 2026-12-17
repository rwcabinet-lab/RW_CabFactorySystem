import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express } from 'express';
import { FactoryConfigDatabase } from './db.js';
import type {
  EdgeBandingConfig,
  FactoryConfig,
  HardwareConfig,
  MachiningConfig,
  MaterialConfigItem,
} from './types.js';

export function createApp(db: FactoryConfigDatabase): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'rw-cab-api', timestamp: new Date().toISOString() });
  });

  app.get('/api/config', (_req, res) => {
    res.json(db.getConfig());
  });

  app.put('/api/config', (req, res) => {
    const body = req.body as FactoryConfig;
    if (!body || !Array.isArray(body.materials) || !body.edgeBanding || !body.hardware || !body.machining) {
      res.status(400).json({ error: '無效的工廠參數格式' });
      return;
    }
    res.json(db.saveFullConfig(body));
  });

  app.put('/api/config/materials', (req, res) => {
    const materials = req.body?.materials as MaterialConfigItem[] | undefined;
    if (!Array.isArray(materials) || materials.length === 0) {
      res.status(400).json({ error: '板色清單不可為空' });
      return;
    }
    res.json(db.saveMaterials(materials));
  });

  app.put('/api/config/edge-banding', (req, res) => {
    const edgeBanding = req.body?.edgeBanding as EdgeBandingConfig | undefined;
    if (!edgeBanding || !Array.isArray(edgeBanding.rules)) {
      res.status(400).json({ error: '無效的封邊設定格式' });
      return;
    }
    res.json(db.saveEdgeBanding(edgeBanding));
  });

  app.put('/api/config/hardware', (req, res) => {
    const hardware = req.body?.hardware as HardwareConfig | undefined;
    if (!hardware || !Array.isArray(hardware.accessories) || !hardware.drillingDefaults) {
      res.status(400).json({ error: '無效的五金設定格式' });
      return;
    }
    res.json(db.saveHardware(hardware));
  });

  app.put('/api/config/machining', (req, res) => {
    const machining = req.body?.machining as MachiningConfig | undefined;
    if (!machining || !Array.isArray(machining.features) || !machining.oversizeRules) {
      res.status(400).json({ error: '無效的加工設定格式' });
      return;
    }
    res.json(db.saveMachining(machining));
  });

  app.post('/api/config/reset', (req, res) => {
    const section = (req.body?.section ?? 'all') as
      | 'all'
      | 'materials'
      | 'edgeBanding'
      | 'hardware'
      | 'machining';
    res.json(db.resetConfig(section));
  });

  app.get('/api/config/audit-logs', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 30));
    res.json({ logs: db.getAuditLogs(limit) });
  });

  app.get('/api/config/export-db', (_req, res) => {
    const bytes = db.exportSqliteBytes();
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.setHeader('Content-Disposition', `attachment; filename="rw_cab_factory_${dateStr}.sqlite"`);
    res.send(Buffer.from(bytes));
  });

  app.get('/api/material-textures', (_req, res) => {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const texturesDir =
      process.env.RW_TEXTURES_DIR ??
      path.resolve(__dirname, '../../web/public/textures/materials');
    const textures: Record<string, string> = {};
    if (fs.existsSync(texturesDir)) {
      const allowed = new Set(['.jpg', '.jpeg', '.png', '.webp']);
      for (const entry of fs.readdirSync(texturesDir)) {
        const ext = path.extname(entry).toLowerCase();
        if (!allowed.has(ext)) continue;
        const stem = path.basename(entry, path.extname(entry));
        textures[stem] = `/textures/materials/${encodeURIComponent(entry)}`;
      }
    }
    res.json({ textures });
  });

  return app;
}

async function start(): Promise<void> {
  const port = Number(process.env.PORT ?? 3001);
  const dbPath = process.env.RW_DB_PATH;
  const db = await FactoryConfigDatabase.open(dbPath);
  const app = createApp(db);

  app.listen(port, () => {
    console.log(`[rw-cab-api] SQLite config server listening on http://localhost:${port}`);
  });
}

if (process.env.NODE_ENV !== 'test') {
  start().catch((err) => {
    console.error('[rw-cab-api] Failed to start:', err);
    process.exit(1);
  });
}
