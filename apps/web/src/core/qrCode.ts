/**
 * 純 TypeScript ISO/IEC 18004 QR Code 編碼器（Version 1–6，ECC Level M，支援 Numeric 與 Byte 模式）
 * 供工單右上角與 70×100mm 板件標籤輸出真實可掃描 QR Code SVG。
 */

interface QrVersionInfo {
  version: number;
  size: number;
  totalCodewords: number;
  eccCodewordsPerBlock: number;
  numBlocks: number;
  alignmentCenters: number[];
}

// ISO/IEC 18004 Level M (15% ECC) 規格表（Version 1–6，單群組等長區塊）
const QR_VERSIONS_M: QrVersionInfo[] = [
  { version: 1, size: 21, totalCodewords: 26, eccCodewordsPerBlock: 10, numBlocks: 1, alignmentCenters: [] },
  { version: 2, size: 25, totalCodewords: 44, eccCodewordsPerBlock: 16, numBlocks: 1, alignmentCenters: [6, 18] },
  { version: 3, size: 29, totalCodewords: 70, eccCodewordsPerBlock: 26, numBlocks: 1, alignmentCenters: [6, 22] },
  { version: 4, size: 33, totalCodewords: 100, eccCodewordsPerBlock: 18, numBlocks: 2, alignmentCenters: [6, 26] },
  { version: 5, size: 37, totalCodewords: 134, eccCodewordsPerBlock: 24, numBlocks: 2, alignmentCenters: [6, 30] },
  { version: 6, size: 41, totalCodewords: 172, eccCodewordsPerBlock: 16, numBlocks: 4, alignmentCenters: [6, 34] },
];

// GF(256) 指數與對數表（本原多項式 0x11D）
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function computeRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: Uint8Array, eccCount: number): Uint8Array {
  const gen = computeRsGenerator(eccCount);
  const work = new Uint8Array(data.length + eccCount);
  work.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = work[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        work[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return work.slice(data.length);
}

class BitBuffer {
  private bits: number[] = [];

  append(val: number, len: number): void {
    for (let i = len - 1; i >= 0; i--) {
      this.bits.push((val >>> i) & 1);
    }
  }

  get length(): number {
    return this.bits.length;
  }

  toCodewords(capacityBytes: number): Uint8Array {
    const totalBits = capacityBytes * 8;
    const terminatorLen = Math.min(4, Math.max(0, totalBits - this.bits.length));
    this.append(0, terminatorLen);
    while (this.bits.length % 8 !== 0) {
      this.bits.push(0);
    }
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (this.bits.length < totalBits) {
      this.append(padBytes[padIdx % 2], 8);
      padIdx += 1;
    }
    const out = new Uint8Array(capacityBytes);
    for (let i = 0; i < capacityBytes; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) {
        b = (b << 1) | (this.bits[i * 8 + j] ?? 0);
      }
      out[i] = b;
    }
    return out;
  }
}

function encodePayloadBits(text: string): {
  mode: 'numeric' | 'byte';
  bytes: Uint8Array;
  bitCountForVersion: (v: number) => number;
} {
  const isNumeric = /^[0-9]+$/.test(text) && text.length > 0;
  const utf8 = new TextEncoder().encode(text);
  if (isNumeric) {
    const groups = Math.floor(text.length / 3);
    const rem = text.length % 3;
    const payloadBits = groups * 10 + (rem === 2 ? 7 : rem === 1 ? 4 : 0);
    return {
      mode: 'numeric',
      bytes: utf8,
      bitCountForVersion: () => 4 + 10 + payloadBits, // V1-9 char count = 10 bits
    };
  }
  return {
    mode: 'byte',
    bytes: utf8,
    bitCountForVersion: () => 4 + 8 + utf8.length * 8, // V1-9 char count = 8 bits
  };
}

function buildDataStream(text: string): { info: QrVersionInfo; codewords: Uint8Array } {
  const encoded = encodePayloadBits(text);
  let chosen: QrVersionInfo | null = null;
  for (const v of QR_VERSIONS_M) {
    const dataCapBytes = v.totalCodewords - v.eccCodewordsPerBlock * v.numBlocks;
    if (encoded.bitCountForVersion(v.version) <= dataCapBytes * 8) {
      chosen = v;
      break;
    }
  }
  if (!chosen) {
    // 若字串過長則截斷至 Version 6 容量上限
    chosen = QR_VERSIONS_M[QR_VERSIONS_M.length - 1];
  }

  const dataCapBytes = chosen.totalCodewords - chosen.eccCodewordsPerBlock * chosen.numBlocks;
  const buf = new BitBuffer();
  if (encoded.mode === 'numeric') {
    buf.append(0b0001, 4);
    buf.append(text.length, 10);
    for (let i = 0; i < text.length; i += 3) {
      const chunk = text.slice(i, i + 3);
      const val = Number(chunk);
      buf.append(val, chunk.length === 3 ? 10 : chunk.length === 2 ? 7 : 4);
    }
  } else {
    const maxBytes = dataCapBytes - 2;
    const slice = encoded.bytes.slice(0, maxBytes);
    buf.append(0b0100, 4);
    buf.append(slice.length, 8);
    for (const b of slice) {
      buf.append(b, 8);
    }
  }

  const dataBytes = buf.toCodewords(dataCapBytes);
  const blockSize = Math.floor(dataCapBytes / chosen.numBlocks);
  const blocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];

  for (let b = 0; b < chosen.numBlocks; b++) {
    const start = b * blockSize;
    const slice = dataBytes.slice(start, start + blockSize);
    blocks.push(slice);
    eccBlocks.push(computeRsRemainder(slice, chosen.eccCodewordsPerBlock));
  }

  const finalBytes = new Uint8Array(chosen.totalCodewords);
  let idx = 0;
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < chosen.numBlocks; b++) {
      finalBytes[idx++] = blocks[b][i];
    }
  }
  for (let i = 0; i < chosen.eccCodewordsPerBlock; i++) {
    for (let b = 0; b < chosen.numBlocks; b++) {
      finalBytes[idx++] = eccBlocks[b][i];
    }
  }

  return { info: chosen, codewords: finalBytes };
}

function createFunctionGrid(info: QrVersionInfo): {
  modules: boolean[][];
  isFunc: boolean[][];
} {
  const n = info.size;
  const modules = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const isFunc = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setFunc = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < n && c >= 0 && c < n) {
      modules[r][c] = val;
      isFunc[r][c] = true;
    }
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        const inPattern = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        setFunc(r, c, inPattern && (inBorder || inCenter));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns (V2+)
  const centers = info.alignmentCenters;
  for (const cr of centers) {
    for (const cc of centers) {
      const overlapsFinder =
        (cr <= 8 && cc <= 8) || (cr <= 8 && cc >= n - 9) || (cr >= n - 9 && cc <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(cr + dr, cc + dc, dark);
        }
      }
    }
  }

  // Dark module + reserved format info slots
  setFunc(n - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8][n - 1 - i] = true;
    isFunc[n - 1 - i][8] = true;
  }

  return { modules, isFunc };
}

function computeFormatBits(eccLevelM: number, maskIdx: number): number {
  const data = (eccLevelM << 3) | maskIdx; // ECC M = 0b00
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function drawFormatInfo(modules: boolean[][], maskIdx: number): void {
  const n = modules.length;
  const bits = computeFormatBits(0b00, maskIdx); // 0b00 = Level M
  for (let i = 0; i < 15; i++) {
    const bit = ((bits >>> i) & 1) === 1;
    // Around top-left finder
    if (i < 6) modules[i][8] = bit;
    else if (i < 8) modules[i + 1][8] = bit;
    else modules[8][14 - i] = bit;

    // Around top-right & bottom-left finders
    if (i < 8) modules[8][n - 1 - i] = bit;
    else modules[n - 15 + i][8] = bit;
  }
}

function maskCondition(maskIdx: number, r: number, c: number): boolean {
  switch (maskIdx) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function evaluatePenalty(modules: boolean[][]): number {
  const n = modules.length;
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in row or col
  for (let r = 0; r < n; r++) {
    let runRow = 1;
    let runCol = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r][c] === modules[r][c - 1]) runRow += 1;
      else {
        if (runRow >= 5) penalty += 3 + (runRow - 5);
        runRow = 1;
      }
      if (modules[c][r] === modules[c - 1][r]) runCol += 1;
      else {
        if (runCol >= 5) penalty += 3 + (runCol - 5);
        runCol = 1;
      }
    }
    if (runRow >= 5) penalty += 3 + (runRow - 5);
    if (runCol >= 5) penalty += 3 + (runCol - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = modules[r][c];
      if (modules[r][c + 1] === v && modules[r + 1][c] === v && modules[r + 1][c + 1] === v) {
        penalty += 3;
      }
    }
  }

  // Rule 4: dark ratio balance
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const pct = (darkCount * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

/**
 * 將任意字串編碼為標準可掃描 QR Code 矩陣（true = 黑格，false = 白格）
 */
export function encodeQrMatrix(text: string): boolean[][] {
  const safeText = text || '00000000';
  const { info, codewords } = buildDataStream(safeText);
  const { modules: base, isFunc } = createFunctionGrid(info);
  const n = info.size;

  // Place data bits in zig-zag columns
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? n - 1 - vert : vert;
        if (!isFunc[r][c] && bitIdx < totalBits) {
          const byteVal = codewords[bitIdx >>> 3];
          base[r][c] = ((byteVal >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
      }
    }
  }

  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = base;

  for (let m = 0; m < 8; m++) {
    const candidate = base.map((row, r) =>
      row.map((val, c) => (isFunc[r][c] ? val : val !== maskCondition(m, r, c))),
    );
    drawFormatInfo(candidate, m);
    const score = evaluatePenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = m;
      bestGrid = candidate;
    }
  }

  void bestMask;
  return bestGrid;
}
