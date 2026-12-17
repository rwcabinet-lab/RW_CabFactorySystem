import { buildCamPanelIr, type CamHoleOp, type CamMillOp, type CamPanelIr, type CamSlotOp } from './camIr';
import { getFactoryConfig } from './factoryConfig';
import {
  PRODUCTION_LINE_LABELS,
  routeWorkOrderToProductionBatch,
  type RoutedProductionBatch,
} from './productionRouter';
import type { WorkOrder } from './types';
import type { ZipEntryInput } from './zipBuilder';

// ============================================================================
// Big5 (CP950) Zero-Dependency Encoder (built lazily via native TextDecoder)
// ============================================================================

let big5MapCache: Map<string, number> | null = null;

function getBig5LookupMap(): Map<string, number> {
  if (big5MapCache) return big5MapCache;
  const map = new Map<string, number>();
  const dec = new TextDecoder('big5');
  const buf = new Uint8Array(2);
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    buf[0] = lead;
    for (let trail = 0x40; trail <= 0xfe; trail++) {
      if (trail >= 0x7f && trail <= 0xa0) continue;
      buf[1] = trail;
      const ch = dec.decode(buf);
      if (ch.length === 1 && ch !== '\uFFFD' && !map.has(ch)) {
        map.set(ch, (lead << 8) | trail);
      }
    }
  }
  big5MapCache = map;
  return map;
}

export function encodeBig5(text: string): Uint8Array {
  const map = getBig5LookupMap();
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code < 0x80) {
      out.push(code);
    } else {
      const b5 = map.get(ch);
      if (b5 !== undefined) {
        out.push((b5 >> 8) & 0xff, b5 & 0xff);
      } else {
        out.push(0x3f); // '?'
      }
    }
  }
  return new Uint8Array(out);
}

// ============================================================================
// Helpers
// ============================================================================

function xmlEsc(v: string | number | undefined): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fmt2(n: number): string {
  return n.toFixed(2);
}

function fmtEdgeThickness(edgeCode: string): number {
  if (!edgeCode) return 0;
  const rules = getFactoryConfig().edgeBanding.rules;
  const matched = rules.find((r) => edgeCode.includes(`_${r.materialPrefix}_`));
  if (matched) return matched.thicknessMm;
  if (edgeCode.includes('_A')) return 1;
  return 0.5;
}

// ============================================================================
// 1. WoodMachine v2.0 XML (*-filter.xml)
// ============================================================================

export function generateWoodMachineFilterXml(
  batchNo: string,
  order: WorkOrder,
  camPanels: CamPanelIr[],
): string {
  const h = order.header;
  const lines: string[] = [
    '<?xml version="1.0"?>',
    '<Root xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" Application="WoodMachine" ApplicationVersion="2.0">',
    `  <Project Name="${xmlEsc(batchNo)}">`,
    '    <Panels>',
  ];

  for (const p of camPanels) {
    const u = p.instance.unit;
    const eb = p.edgeMaterials;
    lines.push(
      `      <Panel IsProduce="true" Thickness="${p.thicknessMm}" ID="${xmlEsc(p.id)}" Name="${xmlEsc(p.name)}" Material="${xmlEsc(p.materialDisplayName)}" Type="1" Length="${p.lengthMm}" Width="${p.widthMm}" CutLength="${p.cutLengthMm}" CutWidth="${p.cutWidthMm}" Qty="1" MachiningPoint="1" Memo="${xmlEsc(p.instance.remark)}" Grain="${p.grainFlag}" BatchNo="${xmlEsc(batchNo)}" BatchIndex="1-1" OrderNo="${xmlEsc(h.orderId)}" ProdutionNo="${xmlEsc(String(Number(u.unitIndex)))}" ProductionName="${xmlEsc(u.title)}" OrderDescription="${xmlEsc(h.projectName)}" OrderDate="${xmlEsc(h.dueDate)}" DeliveryDate="${xmlEsc(h.dueDate)}" Customer="${xmlEsc(h.customerName)}" AssembleAdress="${xmlEsc(h.deliveryAddress)}" Face5ID="${xmlEsc(p.face5Id)}" Face6ID="${xmlEsc(p.face6Id)}" EBL1="${xmlEsc(eb.top)}" EBL2="${xmlEsc(eb.bottom)}" EBW1="${xmlEsc(eb.left)}" EBW2="${xmlEsc(eb.right)}" PanelNo="${xmlEsc(p.instance.panelNo)}" Info1="${xmlEsc(u.unitIndex)}" Info7="${xmlEsc(h.splitterStaff)}" Info8="${xmlEsc(h.orderType)}" Info9="${p.grainFlag}">`,
    );

    if (p.ops.length > 0) {
      lines.push('        <Machines>');
      for (const op of p.ops) {
        if (op.kind === 'drill_vertical') {
          lines.push(
            `          <Machining ID="${op.id}" Type="2" IsArea="false" AreaType="0" IsGenCode="2" Face="${op.face}" X="${op.x}" Y="${op.y}" Diameter="${op.diameter}" Depth="${op.depth}" ToolName="" ToolOffset="中" />`,
          );
        } else if (op.kind === 'drill_side') {
          lines.push(
            `          <Machining ID="${op.id}" Type="1" IsArea="false" AreaType="0" IsGenCode="2" Face="${op.face}" X="${op.x}" Y="${op.y}" Z="${op.z}" Diameter="${op.diameter}" Depth="${op.depth}" ToolName="" ToolOffset="中" />`,
          );
        } else if (op.kind === 'slot') {
          lines.push(
            `          <Machining ID="${op.id}" Type="4" IsArea="false" AreaType="0" IsGenCode="2" Face="${op.face}" X="${op.x0}" Y="${op.y0}" Z="${p.thicknessMm - op.depth}" Diameter="${op.width}" Depth="${op.depth}" Width="${op.width.toFixed(4)}" ToolName="${xmlEsc(op.toolName)}" ToolOffset="左" EndX="${op.x1}" EndY="${op.y1}" EndZ="${p.thicknessMm - op.depth}" />`,
          );
        } else if (op.kind === 'mill_contour') {
          lines.push(
            `          <Machining ID="${op.id}" Type="3" IsArea="false" AreaType="0" IsGenCode="2" Face="${op.face}" X="${op.startX}" Y="${op.startY}" Z="-1" Depth="${op.depth}" ToolName="${xmlEsc(op.toolName)}" ToolOffset="${xmlEsc(op.toolOffset)}">`,
          );
          lines.push('            <Lines>');
          op.segments.forEach((seg, idx) => {
            lines.push(
              `              <Line LineID="${idx + 1}" EndX="${seg.endX}" EndY="${seg.endY}" EndZ="${seg.endZ}" Angle="${seg.angleDeg}" />`,
            );
          });
          lines.push('            </Lines>');
          lines.push('          </Machining>');
        }
      }
      lines.push('        </Machines>');
    }

    lines.push('        <EdgeGroup X1="0" Y1="0">');
    lines.push(
      `          <Edge Face="1" Thickness="${fmtEdgeThickness(eb.top)}" Pre_Milling="0" X="0" Y="0" CentralAngle="0" />`,
    );
    lines.push(
      `          <Edge Face="2" Thickness="${fmtEdgeThickness(eb.bottom)}" Pre_Milling="0" X="0" Y="0" CentralAngle="0" />`,
    );
    lines.push(
      `          <Edge Face="3" Thickness="${fmtEdgeThickness(eb.left)}" Pre_Milling="0" X="0" Y="0" CentralAngle="0" />`,
    );
    lines.push(
      `          <Edge Face="4" Thickness="${fmtEdgeThickness(eb.right)}" Pre_Milling="0" X="0" Y="0" CentralAngle="0" />`,
    );
    lines.push('        </EdgeGroup>');
    lines.push('      </Panel>');
  }

  lines.push('    </Panels>', '  </Project>', '</Root>');
  return lines.join('\r\n');
}

// ============================================================================
// 2. 33-Column Factory Master / Sub-Batch CSV (Big5 compatible)
// ============================================================================

export function generateFactoryCsvText(
  order: WorkOrder,
  camPanels: CamPanelIr[],
): string {
  const h = order.header;
  const header =
    '條型碼,板件代號,輸出名稱,材料編碼,長,寬,開料長,開料寬,厚,數量,前封邊,後封邊,左封邊,右封邊,紋路,客戶名稱,合同號,交貨日期,基準點,訂單描述,產品名稱,加工程序,面6加工程序,材料,是否生成異方加工文件';
  const rows: string[] = [header];

  for (const p of camPanels) {
    const eb = p.edgeMaterials;
    const cols = [
      p.barcode,
      p.instance.recipe.part_id,
      p.name,
      p.materialFullCode,
      p.lengthMm,
      p.widthMm,
      p.cutLengthMm,
      p.cutWidthMm,
      p.thicknessMm,
      1,
      eb.top,
      eb.bottom,
      eb.left,
      eb.right,
      p.grainFlag === 'L' ? 1 : 0,
      h.customerName,
      h.orderId,
      h.dueDate,
      3,
      h.projectName,
      p.instance.unit.title,
      p.face5Id,
      p.face6Id,
      p.materialDisplayName,
      0,
      eb.top,
      eb.bottom,
      eb.left,
      eb.right,
      PRODUCTION_LINE_LABELS[p.instance.productionLine],
      'False',
      'False',
      0,
    ];
    rows.push(cols.join(','));
  }

  return rows.join('\r\n');
}

// ============================================================================
// 3. TPA Albatros / EdiCAD v2.8.9 TCN Generator (六面鑽 / CNC 加工中心)
// ============================================================================

const TCN_HEADER_OPTI = [
  'OPTI{',
  ':: OPTIMIZE=%;0 SEQSIDE11=%;1 SEQSIDE12=%;3 SEQSIDE13=%;4 SEQSIDE14=%;5 SEQSIDE15=%;6 SEQSIDE16=%;0 SEQCODE11=%;3 SEQCODE12=%;1 SEQCODE13=%;0 SEQCODE14=%;0 MINCHTOOL=%;0 ORDX11=%;0',
  '}OPTI',
  'LINK{',
  '}LINK',
  '::DX=0 XY=1',
].join('\r\n');

function buildTcnHeader(lengthMm: number, widthMm: number, thicknessMm: number): string {
  return [
    'TPA\\ALBATROS\\EDICAD\\02.00:1311:r0w0h0s1',
    '::SIDE=1;5;',
    `::UNm DL=${lengthMm} DH=${widthMm} DS=${thicknessMm}`,
    "'tcn version=2.8.9",
    "'code=unicode",
    'EXE{\r\n#0=0\r\n#1=0\r\n#2=0\r\n#3=0\r\n#4=0\r\n}EXE',
    'OFFS{\r\n#0=0|0\r\n#1=0|0\r\n#2=0|0\r\n#3=0|0\r\n#4=0|0\r\n#5=0|0\r\n#6=0|0\r\n#7=0|0\r\n}OFFS',
    'VARV{\r\n#0=0|0\r\n#1=0|0\r\n#2=0|0\r\n#3=0|0\r\n#4=0|0\r\n#5=0|0\r\n#6=0|0\r\n#7=0|0\r\n}VARV',
    'VAR{\r\n}VAR',
    'SPEC{\r\n}SPEC',
    'INFO{\r\n}INFO',
    TCN_HEADER_OPTI,
  ].join('\r\n');
}

function formatTcnDrillBlock(op: CamHoleOp, wsIndex: number, isSideEdge: boolean): string {
  const x = isSideEdge
    ? op.face === 3 || op.face === 4
      ? op.y
      : op.x
    : op.x;
  const y = isSideEdge ? op.z : op.y;
  const label = isSideEdge ? `Side face ID=${op.id}` : `Upper face ID=${op.id}`;
  return [
    `$=${label}`,
    `W#81{ ::WTp WS=${wsIndex}  #8015=0 #1=${fmt2(x)} #2=${fmt2(y)}  #3=-${fmt2(op.depth)}  #1002=${fmt2(op.diameter)}  #201=1 #203=ifcase[face;=;1;0;ifcase[face;=;4;ifcase[prgn;=;1;2;1];ifcase[face;=;6;ifcase[prgx;=;1;2;1];0]]] #1001=1 }W`,
  ].join('\r\n');
}

function formatTcnSlotBlock(op: CamSlotOp, wsIndex: number): string {
  const cx = (op.x0 + op.x1) / 2;
  const cy = (op.y0 + op.y1) / 2;
  const span = Math.max(Math.abs(op.x1 - op.x0), Math.abs(op.y1 - op.y0));
  return [
    `$=Up Slot ID=${op.id}`,
    `W#1030{ ::WT2 WS=${wsIndex}  #8098=rect.tmcr #6=1 #8015=0 #8020=${fmt2(cx)} #8021=${fmt2(cy)} #8101=0 #8103=0 #8104=0 #8140=1 #8149=1 #8141=0 #8142=0 #8169=1 #8143=${op.width} #8144=-${fmt2(op.depth)} #8148=0 #8147=1 #8131=89 #8150=1 #8151=1 #8152=0 #8153=1001 #8154=100 #8174=0 #8175=0 #8500=1 #8509=${fmt2(span)} #8510=${fmt2(op.width)} #8511=0 #8512=0 #8513=0 #8530=0 }W`,
  ].join('\r\n');
}

function formatTcnMillBlock(op: CamMillOp): string {
  const toolNum = op.toolName === 'Q12' ? '1002' : '1015';
  const blocks: string[] = [
    `$=Up Mill face ID=${op.id}`,
    `W#89{ ::WTs WS=1  #8015=0 #1=${fmt2(op.startX)} #2=${fmt2(op.startY)} #3=${fmt2(op.startZ)} #201=1 #203=1 #204=0 #205=${toolNum} #1001=100 #8101=0 #8096=0 #8095=0 #8094=0 #50=0 #37=0 #40=2 #39=0 #46=0 #8135=0 #8136=0 #38=0 #8180=0 #8181=0 #8128=1 #8185=0 #8186=0 #8129=1 }W`,
  ];

  let prevX = op.startX;
  let prevY = op.startY;
  for (const seg of op.segments) {
    if (Math.abs(seg.angleDeg) < 0.01) {
      blocks.push(
        `W#2201{ ::WTl #8015=0 #1=${fmt2(seg.endX)} #2=${fmt2(seg.endY)} #3=${fmt2(seg.endZ)} #42=0 #49=0 }W`,
      );
    } else {
      const mx = (prevX + seg.endX) / 2;
      const my = (prevY + seg.endY) / 2;
      const dx = seg.endX - prevX;
      const dy = seg.endY - prevY;
      const rad = (seg.angleDeg * Math.PI) / 180;
      const halfChord = Math.hypot(dx, dy) / 2;
      const sagitta =
        Math.abs(Math.sin(rad / 2)) > 1e-4
          ? (halfChord * (1 - Math.cos(rad / 2))) / Math.sin(rad / 2)
          : 0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const viaX = mx + nx * sagitta * (seg.angleDeg > 0 ? -1 : 1);
      const viaY = my + ny * sagitta * (seg.angleDeg > 0 ? -1 : 1);
      blocks.push(
        `W#2104{ ::WTa  #8015=0 #1=${fmt2(seg.endX)} #2=${fmt2(seg.endY)} #8019=0 #8020=${fmt2(viaX)} #8021=${fmt2(viaY)} #42=0 #49=0 }W`,
      );
    }
    prevX = seg.endX;
    prevY = seg.endY;
  }

  return blocks.join('\r\n');
}

export function generateTcnPrograms(panel: CamPanelIr): Array<{ filename: string; text: string }> {
  const out: Array<{ filename: string; text: string }> = [];

  const buildForFace = (targetFace: 5 | 6, filename: string) => {
    const includeSideOps =
      targetFace === 5 ? true : !panel.face5Id;
    const faceOps = panel.ops.filter((o) =>
      targetFace === 5
        ? o.face === 5 || o.face <= 4
        : o.face === 6 || (includeSideOps && o.face <= 4),
    );
    if (faceOps.length === 0) return;

    const side1Blocks: string[] = [];
    const side3Blocks: string[] = [];
    const side4Blocks: string[] = [];
    const side5Blocks: string[] = [];
    const side6Blocks: string[] = [];
    let ws = 1;

    for (const op of faceOps) {
      if (op.kind === 'drill_vertical') {
        side1Blocks.push(formatTcnDrillBlock(op, ws++, false));
      } else if (op.kind === 'slot') {
        side1Blocks.push(formatTcnSlotBlock(op, ws++));
      } else if (op.kind === 'mill_contour') {
        side1Blocks.push(formatTcnMillBlock(op));
      } else if (op.kind === 'drill_side') {
        const blk = formatTcnDrillBlock(op, ws++, true);
        if (op.face === 1) side5Blocks.push(blk);
        else if (op.face === 2) side3Blocks.push(blk);
        else if (op.face === 3) side4Blocks.push(blk);
        else if (op.face === 4) side6Blocks.push(blk);
      }
    }

    const parts: string[] = [
      buildTcnHeader(panel.lengthMm, panel.widthMm, panel.thicknessMm),
      '',
      'SIDE#1{ ',
      ...side1Blocks,
      '}SIDE',
    ];

    if (targetFace === 5 || includeSideOps) {
      parts.push(
        '',
        'SIDE#5{ ',
        ...side5Blocks,
        '}SIDE',
        '',
        'SIDE#3{ ',
        ...side3Blocks,
        '}SIDE',
        '',
        'SIDE#4{ ',
        ...side4Blocks,
        '}SIDE',
        '',
        'SIDE#6{ ',
        ...side6Blocks,
        '}SIDE',
      );
    }

    out.push({ filename, text: parts.join('\r\n') + '\r\n' });
  };

  if (panel.face5Id) buildForFace(5, `${panel.id}5.tcn`);
  if (panel.face6Id) buildForFace(6, `${panel.id}6.tcn`);
  return out;
}

// ============================================================================
// 4. Homag woodWOP 4.0 Alpha MPR Generator (ABDMPR 端面鑽孔打木榫機)
// ============================================================================

export function generateAbdMprPrograms(panel: CamPanelIr): Array<{ filename: string; text: string }> {
  const abdOps = panel.ops.filter(
    (o): o is CamHoleOp => (o.kind === 'drill_vertical' || o.kind === 'drill_side') && Boolean(o.isAbdEndJoint),
  );
  if (abdOps.length === 0) return [];

  const bsx = panel.widthMm;
  const bsy = panel.lengthMm;
  const bsz = panel.thicknessMm;

  const buildMpr = (mirrored: boolean, _filename: string): string => {
    const blocks: string[] = [
      '[H',
      'VERSION="4.0 Alpha"',
      'HP="1"',
      'IN="0"',
      'GX="0"',
      'BFS="1"',
      'GY="1"',
      'GXY="0"',
      'UP="0"',
      'FM="1"',
      'FW="800"',
      'HS="0"',
      'OP="1"',
      'MAT="WEEKE"',
      'INCH="0"',
      'View = "NOMIRROR"',
      'ANZ="1"',
      'BES="0"',
      'ENT="0"',
      `_BSX=${fmt2(bsx)}`,
      `_BSY=${fmt2(bsy)}`,
      `_BSZ=${bsz}`,
      `_RX=${fmt2(bsx)}`,
      `_RY=${fmt2(bsy)}`,
      '',
      '[001',
      `L="${fmt2(bsx)}"`,
      'KM="length"',
      `W="${fmt2(bsy)}"`,
      'KM="width"',
      `T="${fmt2(bsz)}"`,
      'KM="thickness"',
      '',
      '<100 \\WerkStck\\',
      'LA="L"',
      'BR="W"',
      'DI="T"',
      'AX="0"',
      'AY="0"',
      'FNX="0"',
      'FNY="0"',
      '<101 \\Kommentar\\',
      `KM="${panel.name}${fmt2(bsx)}*${fmt2(bsy)}*${fmt2(bsz)}"`,
      '',
    ];

    // Pick ops near left/bottom end (x < 100 or y < 100) for face5, or opposite end mirrored for face6
    for (const op of abdOps) {
      const xa = mirrored ? Math.max(0, bsx - op.y) : op.y;
      if (op.kind === 'drill_vertical') {
        const ya = op.x < 120 ? op.x : Math.max(0, panel.lengthMm - op.x);
        if (ya > 120) continue;
        blocks.push(
          '<102\\ Vertical Drilling\\',
          `XA="${fmt2(xa)}"`,
          `YA="${fmt2(ya)}"`,
          `TI="${op.depth}"`,
          `DU="${op.diameter}"`,
          'AN="1"',
          'MI="0"',
          'S_="1"',
          'AB="32"',
          'WI="0"',
          'KO="00"',
          '??="_C1"',
          '',
        );
      } else if (op.kind === 'drill_side' && (op.face === 4 || (!mirrored && op.face === 3))) {
        blocks.push(
          '<103\\  Edge Horizontal Drilling\\',
          `XA="${fmt2(xa)}"`,
          'YA="0.00"',
          `ZA="${fmt2(op.z)}"`,
          `DU="${op.diameter}"`,
          `TI="${op.depth}"`,
          'BM="YP"',
          'AN="1"',
          'ANA="10"',
          'EN="1"',
          '',
        );
      }
    }

    blocks.push('!');
    return blocks.join('\r\n');
  };

  return [
    { filename: `${panel.id}5.mpr`, text: buildMpr(false, `${panel.id}5.mpr`) },
    { filename: `${panel.id}6.mpr`, text: buildMpr(true, `${panel.id}6.mpr`) },
  ];
}

// ============================================================================
// 5. Complete Package Exporter (XML + CSV + TCN + MPR + Saw Part Lists)
// ============================================================================

export interface GeneratedCncBundle {
  batch: RoutedProductionBatch;
  camPanels: CamPanelIr[];
  filterXml: string;
  masterCsvText: string;
  tcnFiles: Array<{ filename: string; text: string }>;
  mprFiles: Array<{ filename: string; text: string }>;
  zipEntries: ZipEntryInput[];
}

export function buildCompleteCncPackage(order: WorkOrder): GeneratedCncBundle {
  const batch = routeWorkOrderToProductionBatch(order);
  const opSeed = { next: 28633700 };
  const camPanels = batch.instances.map((inst) => buildCamPanelIr(inst, opSeed));

  const filterXml = generateWoodMachineFilterXml(batch.batchNo, order, camPanels);
  const masterCsvText = generateFactoryCsvText(order, camPanels);

  const tcnFiles: Array<{ filename: string; text: string }> = [];
  const mprFiles: Array<{ filename: string; text: string }> = [];

  for (const cp of camPanels) {
    tcnFiles.push(...generateTcnPrograms(cp));
    mprFiles.push(...generateAbdMprPrograms(cp));
  }

  const utf8 = new TextEncoder();
  const baseDir = `01_加工程序/${batch.batchNo}`;
  const zipEntries: ZipEntryInput[] = [
    { path: `${baseDir}/${batch.batchNo}-filter.xml`, data: utf8.encode(filterXml) },
    { path: `${baseDir}/${batch.batchNo}.csv`, data: encodeBig5(masterCsvText) },
  ];

  for (const sub of batch.materialSubBatches) {
    const subCams = camPanels.filter((c) => sub.instances.some((i) => i.barcode === c.barcode));
    zipEntries.push({
      path: `${baseDir}/CSV/${batch.batchNo}-${sub.subBatchIndex}.csv`,
      data: encodeBig5(generateFactoryCsvText(order, subCams)),
    });
    zipEntries.push({
      path: `${baseDir}/XML/${batch.batchNo}-${sub.subBatchIndex}-filter.xml`,
      data: utf8.encode(generateWoodMachineFilterXml(batch.batchNo, order, subCams)),
    });
  }

  for (const t of tcnFiles) {
    zipEntries.push({ path: `${baseDir}/TCN/${t.filename}`, data: encodeBig5(t.text) });
  }
  for (const m of mprFiles) {
    zipEntries.push({ path: `${baseDir}/ABDMPR/${m.filename}`, data: encodeBig5(m.text) });
  }

  // 電子鋸單板裁切清冊 (UTF-8 BOM CSV 按產線×花色匯出，供電子鋸/邰展軟體直接匯入)
  for (const pick of batch.pickingSummary) {
    const lineCams = camPanels.filter(
      (c) =>
        c.instance.productionLine === pick.productionLine &&
        c.materialFullCode === pick.materialFullCode,
    );
    const sawCsv = '\uFEFF' + generateFactoryCsvText(order, lineCams);
    zipEntries.push({
      path: `02_產線單板分流清單/${batch.batchNo}-${pick.productionLine}-${pick.materialFullCode}.csv`,
      data: utf8.encode(sawCsv),
    });
  }

  return {
    batch,
    camPanels,
    filterXml,
    masterCsvText,
    tcnFiles,
    mprFiles,
    zipEntries,
  };
}
