import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CheckSquare, Printer, Square, Tag } from 'lucide-react';
import {
  buildOrderLabels,
  type PanelLabelData,
} from '../core/labelSpec';
import type { WorkOrder } from '../core/types';
import { QrCodeSvg } from './QrCodeSvg';

interface PanelLabelsSheetProps {
  order: WorkOrder;
}

const LabelDiagramSvg: React.FC<{ label: PanelLabelData }> = ({ label }) => {
  const hatchId = useId().replace(/:/g, '_');
  const { diagram } = label;
  const { edges, grooves, holes } = diagram;

  // SVG 画布總寬高 (對應標籤右側約 46mm × 48mm)
  const W = 178;
  const H = 186;
  // 內框板件矩形（依真實長寬比例縮放，置中於最大可用區域內）
  const maxBw = 96;
  const maxBh = 112;
  const topW = Math.max(1, diagram.topDimMm);
  const rightH = Math.max(1, diagram.rightDimMm);
  const scale = Math.min(maxBw / topW, maxBh / rightH);
  const bw = Math.max(14, Math.round(topW * scale));
  const bh = Math.max(14, Math.round(rightH * scale));
  const bx = Math.round(36 + (maxBw - bw) / 2);
  const by = Math.round(40 + (maxBh - bh) / 2);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full select-none overflow-visible">
      <defs>
        <pattern
          id={`hatch_${hatchId}`}
          width="4"
          height="4"
          patternTransform="rotate(45 0 0)"
          patternUnits="userSpaceOnUse"
        >
          <line x1="0" y1="0" x2="0" y2="4" stroke="#111827" strokeWidth="1.2" />
        </pattern>
      </defs>

      {/* 上邊：封邊型號 + 寬度尺寸 */}
      {edges.top.bandText && (
        <text
          x={bx + bw / 2}
          y={11}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight={edges.top.isHandleEdge ? '700' : '500'}
          fill="#0f172a"
        >
          {edges.top.bandText}
        </text>
      )}
      <text x={bx + bw / 2} y={29} textAnchor="middle" fontSize="13" fontWeight="600" fill="#0f172a">
        {diagram.topDimMm}
      </text>

      {/* 下邊：封邊型號 */}
      {edges.bottom.bandText && (
        <text
          x={bx + bw / 2}
          y={by + bh + 18}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight={edges.bottom.isHandleEdge ? '700' : '500'}
          fill="#0f172a"
        >
          {edges.bottom.bandText}
        </text>
      )}

      {/* 左邊：封邊型號（垂直向上書寫） */}
      {edges.left.bandText && (
        <text
          x={bx - 14}
          y={by + bh / 2}
          textAnchor="middle"
          fontSize="10"
          fontWeight={edges.left.isHandleEdge ? '700' : '500'}
          fill="#0f172a"
          transform={`rotate(-90 ${bx - 14} ${by + bh / 2})`}
        >
          {edges.left.bandText}
        </text>
      )}

      {/* 右邊：黑點前邊標記 + 長度尺寸 + 封邊型號 */}
      <text
        x={bx + bw + 14}
        y={by + bh / 2}
        textAnchor="middle"
        fontSize="12"
        fontWeight="600"
        fill="#0f172a"
        transform={`rotate(-90 ${bx + bw + 14} ${by + bh / 2})`}
      >
        •{diagram.rightDimMm}
      </text>
      {edges.right.bandText && (
        <text
          x={bx + bw + 32}
          y={by + bh / 2}
          textAnchor="middle"
          fontSize="10"
          fontWeight={edges.right.isHandleEdge ? '700' : '500'}
          fill="#0f172a"
          transform={`rotate(-90 ${bx + bw + 32} ${by + bh / 2})`}
        >
          {edges.right.bandText}
        </text>
      )}

      {/* 板件矩形主外框 */}
      <rect
        x={bx}
        y={by}
        width={bw}
        height={bh}
        fill="#ffffff"
        stroke="#0f172a"
        strokeWidth="1"
      />

      {/* 把手特殊加工邊紅線提示 */}
      {edges.top.isHandleEdge && (
        <line x1={bx} y1={by} x2={bx + bw} y2={by} stroke="#dc2626" strokeWidth="1.8" />
      )}
      {edges.bottom.isHandleEdge && (
        <line x1={bx} y1={by + bh} x2={bx + bw} y2={by + bh} stroke="#dc2626" strokeWidth="1.8" />
      )}
      {edges.left.isHandleEdge && (
        <line x1={bx} y1={by} x2={bx} y2={by + bh} stroke="#dc2626" strokeWidth="1.8" />
      )}
      {edges.right.isHandleEdge && (
        <line x1={bx + bw} y1={by} x2={bx + bw} y2={by + bh} stroke="#dc2626" strokeWidth="1.8" />
      )}

      {/* 背板洗溝（第5面實線填滿 / 第6面斜線填滿） */}
      {grooves.map((g, i) => {
        const gx = bx + g.x0 * bw;
        const gy = by + g.y0 * bh;
        const gw = Math.max(2.5, (g.x1 - g.x0) * bw);
        const gh = Math.max(2.5, (g.y1 - g.y0) * bh);
        return (
          <rect
            key={i}
            x={gx}
            y={gy}
            width={gw}
            height={gh}
            fill={g.hatched ? `url(#hatch_${hatchId})` : '#334155'}
            stroke="#0f172a"
            strokeWidth="0.6"
          />
        );
      })}

      {/* 五金鑽孔與鉸鍊符號 */}
      {holes.map((h, i) => {
        const cx = bx + h.nx * bw;
        const cy = by + h.ny * bh;
        if (h.kind === 'hinge') {
          const dir = h.hingeSide === 'right' ? -1 : 1;
          const edgeX = h.hingeSide === 'right' ? bx + bw : bx;
          return (
            <g key={i}>
              <circle
                cx={edgeX + dir * 4.5}
                cy={cy}
                r={3.2}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth="0.9"
              />
              <circle
                cx={edgeX + dir * 2.2}
                cy={cy - 4.8}
                r={1.0}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth="0.7"
              />
              <circle
                cx={edgeX + dir * 2.2}
                cy={cy + 4.8}
                r={1.0}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth="0.7"
              />
            </g>
          );
        }
        if (h.kind === 'kd_cup') {
          return (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={2.4}
              fill={h.filled ? '#0f172a' : '#ffffff'}
              stroke="#0f172a"
              strokeWidth="0.9"
            />
          );
        }
        return <circle key={i} cx={cx} cy={cy} r={1.1} fill="#0f172a" />;
      })}

      {/* 右下角基準方向 L 型記號 ⌋ */}
      <path
        d={`M ${W - 14} ${H - 6} L ${W - 5} ${H - 6} L ${W - 5} ${H - 15}`}
        fill="none"
        stroke="#0f172a"
        strokeWidth="1.5"
      />
    </svg>
  );
};

const SinglePanelLabelCard: React.FC<{
  label: PanelLabelData;
  isLast: boolean;
}> = ({ label, isLast }) => {
  const breakClass = isLast ? '' : 'print-label-break';

  return (
    <div className={`print-label-slot ${breakClass}`}>
      <div
        className="bg-white text-slate-950 border border-slate-400 shadow-md print:shadow-none print:border-none relative box-border overflow-hidden print-label-card-roll"
        style={{
          width: '100mm',
          height: '70mm',
          padding: '2.5mm 3mm 2mm 3mm',
          fontFamily: '"Microsoft JhengHei", "PingFang TC", sans-serif',
        }}
      >
      <div className="w-full h-full flex flex-col justify-between leading-tight">
        {/* 上半部：表頭三行資訊（橫跨整張標籤寬） */}
        <div className="text-[9.5px] leading-[1.32] text-slate-950 space-y-0.5">
          <div className="flex items-center justify-between gap-1">
            <span className="truncate">
              單號:<span className="font-mono">{label.orderId}</span>
            </span>
            <span className="font-mono font-semibold shrink-0">{label.batchNo}</span>
            <span className="shrink-0">{label.orderType}</span>
            <span className="font-semibold shrink-0 pr-1">{label.staffCode}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">客戶:{label.customerName}</span>
            <span className="font-mono shrink-0">交期:{label.dueDate}</span>
          </div>
          <div className="truncate">案名:{label.projectName}</div>
        </div>

        {/* 主體區：左側文字+QR / 右側第五面圖示 */}
        <div className="flex-1 flex items-stretch justify-between gap-1 min-h-0 pt-0.5">
          {/* 左欄 */}
          <div className="w-[51%] flex flex-col justify-between min-h-0">
            <div className="space-y-[1px] text-[9.5px] leading-[1.25]">
              <div className="truncate">櫃號:{label.cabinetLabel}</div>
              <div className="truncate">
                板件:<span className="text-[12px] font-bold">{label.displayPartName}</span>
              </div>
              <div className="truncate">
                色號:<span className="font-mono">{label.materialLabel}</span>
              </div>
              <div className="truncate text-[10.5px] font-bold">
                完成尺寸:<span className="font-mono">{label.finishSizeText}</span>
              </div>
              <div className="truncate text-[9.5px] italic">
                裁切尺寸:<span className="font-mono">{label.cutSizeText}</span>
              </div>
              <div className="text-[8.5px] leading-[1.2] line-clamp-2 break-all text-slate-900">
                備註:{label.remark}
              </div>
            </div>

            {/* 左下 QR Code + 8位條碼 */}
            <div className="flex items-end justify-end pr-1 pt-0.5">
              <div className="flex flex-col items-center">
                <QrCodeSvg text={label.numericId} sizePx={42} />
                <span className="font-mono text-[8px] leading-tight mt-0.5 tracking-tight">
                  {label.numericId}
                </span>
              </div>
            </div>
          </div>

          {/* 右欄：第五面投影圖示 */}
          <div className="w-[49%] h-full flex items-center justify-center">
            <LabelDiagramSvg label={label} />
          </div>
        </div>

        {/* 底部狀態列 */}
        <div className="pt-0.5 flex items-center gap-3 text-[9.5px] leading-none text-slate-950">
          <span>
            洗溝:<span className="font-mono font-semibold">{label.grooveCode}</span>
          </span>
          <span>
            造型:<span className="font-mono font-semibold">{label.shapingFlag}</span>
          </span>
          <span>
            鑽孔:<span className="font-mono font-semibold">{label.drillCode}</span>
          </span>
          <span>
            鉸鍊:<span className="font-mono font-semibold">{label.hingeFlag}</span>
          </span>
        </div>
      </div>
    </div>
    </div>
  );
};

type LabelPrintLayoutMode = '100x70' | '70x100_rot90';

export const PanelLabelsSheet: React.FC<PanelLabelsSheetProps> = ({ order }) => {
  const labels = useMemo(() => buildOrderLabels(order), [order]);
  const labelsListRef = useRef<HTMLDivElement | null>(null);
  const [printLayoutMode, setPrintLayoutMode] = useState<LabelPrintLayoutMode>(() => {
    try {
      const saved = window.localStorage.getItem('rw_label_print_layout_v1');
      return saved === '70x100_rot90' ? '70x100_rot90' : '100x70';
    } catch {
      return '100x70';
    }
  });
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set(labels.map((l) => l.key)),
  );

  // 工單異動導致標籤列表更新時，預設保留已選並自動納入新增項目
  const labelKeySig = labels.map((l) => l.key).join('|');
  useEffect(() => {
    setSelectedKeys(new Set(labels.map((l) => l.key)));
  }, [labelKeySig]);

  const activeLabels = useMemo(
    () => labels.filter((l) => selectedKeys.has(l.key)),
    [labels, selectedKeys],
  );

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleChangeLayoutMode = (mode: LabelPrintLayoutMode) => {
    setPrintLayoutMode(mode);
    try {
      window.localStorage.setItem('rw_label_print_layout_v1', mode);
    } catch {
      // ignore storage errors
    }
  };

  const selectAll = () => setSelectedKeys(new Set(labels.map((l) => l.key)));
  const clearAll = () => setSelectedKeys(new Set());
  const invertAll = () =>
    setSelectedKeys((prev) => new Set(labels.filter((l) => !prev.has(l.key)).map((l) => l.key)));

  const pageCss =
    printLayoutMode === '100x70'
      ? `
        @page {
          size: 100mm 70mm;
          margin: 0;
        }
        html, body, #root, #root > div, #root > div > div, main, main > div:not(.no-print), main > div > div:not(.no-print) {
          display: block !important;
          margin: 0 !important;
          padding: 0 !important;
          width: 100mm !important;
          min-width: 0 !important;
          height: auto !important;
          min-height: 0 !important;
          overflow: visible !important;
        }
        .print-labels-root, .print-labels-list {
          display: block !important;
          width: 100mm !important;
          max-width: none !important;
          height: auto !important;
          min-height: 0 !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        .print-label-slot {
          display: block !important;
          width: 100mm !important;
          height: 69mm !important;
          position: relative !important;
          overflow: hidden !important;
          margin: 0 !important;
          padding: 0 !important;
          box-sizing: border-box !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
        .print-label-card-roll {
          position: relative !important;
          width: 100mm !important;
          height: 69mm !important;
          padding: 2mm 2.5mm 1.5mm 2.5mm !important;
          margin: 0 !important;
          border: none !important;
          transform: none !important;
        }
        .print-label-break {
          break-after: page !important;
          page-break-after: always !important;
        }
      `
      : `
        @page {
          size: 70mm 100mm;
          margin: 0;
        }
        html, body, #root, #root > div, #root > div > div, main, main > div:not(.no-print), main > div > div:not(.no-print) {
          display: block !important;
          margin: 0 !important;
          padding: 0 !important;
          width: 70mm !important;
          min-width: 0 !important;
          height: auto !important;
          min-height: 0 !important;
          overflow: visible !important;
        }
        .print-labels-root, .print-labels-list {
          display: block !important;
          width: 70mm !important;
          max-width: none !important;
          height: auto !important;
          min-height: 0 !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        .print-label-slot {
          display: block !important;
          width: 70mm !important;
          height: 98mm !important;
          position: relative !important;
          overflow: hidden !important;
          margin: 0 !important;
          padding: 0 !important;
          box-sizing: border-box !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
        .print-label-card-roll {
          position: absolute !important;
          top: 0 !important;
          left: 0 !important;
          width: 98mm !important;
          height: 68mm !important;
          padding: 2mm 2.5mm 1.5mm 2.5mm !important;
          margin: 0 !important;
          border: none !important;
          transform-origin: top left !important;
          transform: translateX(68mm) rotate(90deg) !important;
        }
        .print-label-break {
          break-after: page !important;
          page-break-after: always !important;
        }
      `;

  const handlePrintLabels = () => {
    const listEl = labelsListRef.current;
    if (!listEl || activeLabels.length === 0) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      iframe.remove();
      window.print();
      return;
    }

    const headStyles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .filter((el) => el.getAttribute('media') !== 'print')
      .map((el) => el.outerHTML)
      .join('\n');

    doc.open();
    doc.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>板件標籤列印</title>
  ${headStyles}
  <style>
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      height: auto !important;
      min-height: 0 !important;
      overflow: visible !important;
      background: #ffffff !important;
    }
    ${pageCss}
  </style>
</head>
<body>
  <div class="print-labels-list">${listEl.innerHTML}</div>
</body>
</html>`);
    doc.close();

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      iframe.remove();
    };
    win.addEventListener('afterprint', cleanup, { once: true });

    const triggerPrint = () => {
      win.focus();
      win.print();
      setTimeout(cleanup, 60_000);
    };

    const links = Array.from(doc.querySelectorAll('link[rel="stylesheet"]'));
    if (links.length === 0) {
      setTimeout(triggerPrint, 60);
    } else {
      let pending = links.length;
      let fired = false;
      const onDone = () => {
        pending -= 1;
        if (pending <= 0 && !fired) {
          fired = true;
          setTimeout(triggerPrint, 60);
        }
      };
      links.forEach((lnk) => {
        lnk.addEventListener('load', onDone, { once: true });
        lnk.addEventListener('error', onDone, { once: true });
      });
      setTimeout(() => {
        if (!fired) {
          fired = true;
          triggerPrint();
        }
      }, 800);
    }
  };

  return (
    <div className="w-full max-w-[1180px] mx-auto print-labels-root">
      {/* 動態列印 CSS：明確指定 @page 尺寸（100×70mm 或 70×100mm），避免瀏覽器誤套 A4 造成方向須手動切換 */}
      <style media="print">{pageCss}</style>

      {/* 列印控制列 */}
      <div className="no-print mb-4 p-3 rounded-lg bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-200">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 text-amber-300 font-semibold">
            <Tag className="w-4 h-4" />
            板件標籤列印（100×70mm）
          </div>

          <select
            value={printLayoutMode}
            onChange={(e) => handleChangeLayoutMode(e.target.value as LabelPrintLayoutMode)}
            title="依條碼機卷紙設定選擇對應排版"
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
          >
            <option value="100x70">紙張 100×70mm（配合驅動 100×70 縱向）</option>
            <option value="70x100_rot90">紙張 70×100mm 旋轉90°（配合驅動 70×100 縱向）</option>
          </select>

          <span className="text-[11px] text-slate-400">
            已勾選 <span className="font-mono text-emerald-300 font-semibold">{activeLabels.length}</span> /{' '}
            <span className="font-mono">{labels.length}</span> 張（含展開片數、貼合套板與 LR000 廢料芯）
          </span>
        </div>

        <button
          type="button"
          onClick={handlePrintLabels}
          disabled={activeLabels.length === 0}
          className="px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold flex items-center gap-1.5 transition"
        >
          <Printer className="w-3.5 h-3.5" />
          列印已選標籤 ({activeLabels.length})
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start print:block">
        {/* 左側：板件勾選清單（列印時自動隱藏） */}
        <aside className="no-print lg:col-span-5 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
          <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-200">勾選要列印的板件</span>
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={selectAll}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              >
                全選
              </button>
              <button
                type="button"
                onClick={clearAll}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
              >
                全不選
              </button>
              <button
                type="button"
                onClick={invertAll}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
              >
                反選
              </button>
            </div>
          </div>

          <div className="max-h-[640px] overflow-y-auto divide-y divide-slate-800/70 text-[11px]">
            {labels.map((l) => {
              const checked = selectedKeys.has(l.key);
              return (
                <button
                  key={l.key}
                  type="button"
                  onClick={() => toggleKey(l.key)}
                  className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition ${
                    checked ? 'bg-slate-900/80 hover:bg-slate-900' : 'opacity-55 hover:opacity-90'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {checked ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-sky-300 text-[10px]">{l.unitIndex}</span>
                        <span className="font-semibold text-slate-100">{l.displayPartName}</span>
                        {l.isScrapCore ? (
                          <span className="px-1 py-0 rounded bg-amber-500/20 text-amber-300 text-[9px]">
                            LR000廢料芯
                          </span>
                        ) : l.isLaminationChild ? (
                          <span className="px-1 py-0 rounded bg-purple-500/20 text-purple-300 text-[9px]">
                            貼合套板
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono truncate">
                        {l.finishSizeText} · {l.materialLabel}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono text-[10px] text-slate-300">
                    <div>{l.numericId}</div>
                    <div className="text-[9px] text-slate-500">
                      {l.drillCode} · 造:{l.shapingFlag}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* 右側 / 列印本體：標籤預覽與輸出區 */}
        <div
          ref={labelsListRef}
          className="lg:col-span-7 print:col-span-12 print-labels-list flex flex-col items-center gap-2 print:block print:gap-0"
        >
          {activeLabels.length === 0 ? (
            <div className="no-print w-full py-16 text-center rounded-lg border border-dashed border-slate-700 text-slate-400 text-xs">
              請於左側勾選至少一張板件標籤以進行預覽與列印
            </div>
          ) : (
            activeLabels.map((label, idx) => (
              <SinglePanelLabelCard
                key={label.key}
                label={label}
                isLast={idx === activeLabels.length - 1}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
};
