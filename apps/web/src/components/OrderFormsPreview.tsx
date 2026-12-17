import React, { useMemo, useState } from 'react';
import {
  Archive,
  ClipboardList,
  Cpu,
  FileCode,
  FileSpreadsheet,
  Printer,
} from 'lucide-react';
import { buildCompleteCncPackage } from '../core/cncTranscoder';
import { calculateOrderConsumption } from '../core/consumption';
import {
  exportOrderCutListCsv,
  exportWorkOrderJson,
  type EdgeBorderVisual,
  type SplitPanelRow,
  type SplitWorkOrderResult,
} from '../core/orderSplitter';
import { PRODUCTION_LINE_LABELS } from '../core/productionRouter';
import type { WorkOrderHeader } from '../core/types';
import { buildZipArchive } from '../core/zipBuilder';
import { PanelLabelsSheet } from './PanelLabelsSheet';
import { QrCodeSvg } from './QrCodeSvg';
import { ShopDrawingSvgSheet } from './ShopDrawing2D';
import { EnterCommitInput } from './EnterCommitInput';

type FormTabId =
  | 'cabinet_details'
  | 'eng_doors'
  | 'shaped_doors'
  | 'countertops'
  | 'lamination'
  | 'hardware_outsourced'
  | 'shop_drawings'
  | 'labels'
  | 'cnc_export'
  | 'consumption'
  | 'all_bundle';

interface OrderFormsPreviewProps {
  result: SplitWorkOrderResult;
  onSelectUnitAndPanel: (unitId: string, partId: string, mode: 'panel' | 'drawing2d') => void;
  onUpdateManualRemark: (unitId: string, partId: string, nextRemark: string) => void;
}

/**
 * 依據四邊封邊規格繪製板料名外框（無框 = 不封、1px 細線 = 封P、2.5px 粗黑線 = 封A）＋ 斜把右下實心黑三角 ◣
 */
const PartNameBox: React.FC<{
  name: string;
  borders: EdgeBorderVisual;
  isBevelHandle?: boolean;
  onClick?: () => void;
}> = ({ name, borders, isBevelHandle, onClick }) => {
  const toBorderCss = (code: EdgeBorderVisual['top']) => {
    if (code === 'A') return '2.5px solid #000000';
    if (code === 'P') return '1px solid #111827';
    return '1px solid transparent';
  };

  return (
    <div
      onClick={onClick}
      title={onClick ? '點擊跳轉至此單板 3D/2D 檢視' : undefined}
      style={{
        borderTop: toBorderCss(borders.top),
        borderBottom: toBorderCss(borders.bottom),
        borderLeft: toBorderCss(borders.left),
        borderRight: toBorderCss(borders.right),
      }}
      className={`relative w-[114px] min-h-[22px] px-2 py-0.5 flex items-center justify-end text-[12px] text-slate-950 leading-tight select-none ${
        onClick ? 'cursor-pointer hover:bg-sky-50 print:hover:bg-transparent' : ''
      }`}
    >
      <span className={isBevelHandle ? 'pr-3' : ''}>{name}</span>
      {isBevelHandle && (
        <svg
          width={10}
          height={10}
          viewBox="0 0 10 10"
          className="absolute right-0.5 bottom-0.5"
        >
          <polygon points="0,10 10,10 10,0" fill="#000000" />
        </svg>
      )}
    </div>
  );
};

const SheetHeaderBlock: React.FC<{
  title: string;
  header: WorkOrderHeader;
  showQr?: boolean;
  totalCai?: number;
  totalWeightKg?: number;
}> = ({ title, header, showQr = false, totalCai, totalWeightKg }) => (
  <div className="mb-3 border-b-2 border-slate-900 pb-2 text-[12px] text-slate-950">
    <div className="relative flex items-center justify-center pb-2">
      <h1 className="text-[22px] font-bold tracking-wide text-slate-950">{title}</h1>
      {showQr && (
        <div className="absolute right-0 top-0">
          <QrCodeSvg text={header.orderId} sizePx={66} withBorder />
        </div>
      )}
    </div>

    <div className="grid grid-cols-12 gap-y-1 text-[12px] pr-20">
      <div className="col-span-7">工作單號：{header.orderId}</div>
      <div className="col-span-5">對圖電話：{header.contactPhone}</div>

      <div className="col-span-7">工地名稱：{header.projectName}</div>
      <div className="col-span-5">拆單人員：{header.splitterStaff}</div>

      <div className="col-span-6">客戶名稱：{header.customerName}</div>
      <div className="col-span-6">訂單類型：{header.orderType}</div>

      <div className="col-span-6">門板色號：{header.defaultDoorMaterial}</div>
      <div className="col-span-6">交貨日期：{header.dueDate}</div>

      <div className="col-span-6">桶身材質：{header.defaultCarcassMaterial}</div>
      <div className="col-span-6">出　　貨：{header.shipmentStage}</div>

      <div className="col-span-6" />
      <div className="col-span-6">結合方式：{header.defaultJointMethod}</div>

      <div className="col-span-9">送貨地址：{header.deliveryAddress}</div>
      <div className="col-span-3 text-right font-mono">
        {totalCai !== undefined ? `材:${totalCai.toFixed(2)}` : ''}
      </div>

      <div className="col-span-5">聯絡人員：{header.deliveryContact}</div>
      <div className="col-span-4">送貨電話：{header.deliveryPhone}</div>
      <div className="col-span-3 text-right font-mono">
        {totalWeightKg !== undefined ? `重:${totalWeightKg.toFixed(3)}KG` : ''}
      </div>

      <div className="col-span-12">備註：{header.orderRemark}</div>
    </div>
  </div>
);

export const OrderFormsPreview: React.FC<OrderFormsPreviewProps> = ({
  result,
  onSelectUnitAndPanel,
  onUpdateManualRemark,
}) => {
  const [activeTab, setActiveTab] = useState<FormTabId>('cabinet_details');
  const [previewSampleKind, setPreviewSampleKind] = useState<'tcn' | 'mpr' | 'xml' | 'csv'>('tcn');
  const [selectedSampleIdx, setSelectedSampleIdx] = useState<number>(0);

  const cncBundle = useMemo(
    () => (activeTab === 'cnc_export' ? buildCompleteCncPackage(result.order) : null),
    [activeTab, result.order],
  );

  const consumptionReport = useMemo(
    () => (activeTab === 'consumption' ? calculateOrderConsumption(result.order) : null),
    [activeTab, result],
  );

  const handleDownloadBlob = (data: BlobPart, filename: string, mimeType: string) => {
    const blob = new Blob([data], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const csv = exportOrderCutListCsv(result);
    handleDownloadBlob(
      csv,
      `${result.order.header.orderId}_拆單與開料裁切清冊.csv`,
      'text/csv;charset=utf-8',
    );
  };

  const handleExportJson = () => {
    const json = exportWorkOrderJson(result.order);
    handleDownloadBlob(
      json,
      `${result.order.header.orderId}_訂單結構配方.json`,
      'application/json;charset=utf-8',
    );
  };

  const handleExportCncZip = () => {
    const pkg = cncBundle ?? buildCompleteCncPackage(result.order);
    const zipBytes = buildZipArchive(pkg.zipEntries);
    const ab = zipBytes.buffer.slice(
      zipBytes.byteOffset,
      zipBytes.byteOffset + zipBytes.byteLength,
    ) as ArrayBuffer;
    handleDownloadBlob(
      ab,
      `${pkg.batch.batchNo}_${result.order.header.projectName || result.order.header.orderId}_加工檔.zip`,
      'application/zip',
    );
  };

  const renderDoorTable = (title: string, rows: SplitPanelRow[]) => (
    <section className="bg-white text-slate-950 p-7 shadow-xl rounded-sm w-full max-w-[880px] mx-auto mb-6 print-sheet">
      <SheetHeaderBlock title={title} header={result.order.header} />
      {rows.length === 0 ? (
        <div className="py-10 text-center text-slate-400 text-sm">此工單無符合條件之門板項目</div>
      ) : (
        <table className="w-full text-[12px] border-collapse">
          <thead>
            <tr className="border-b border-slate-900 text-slate-800">
              <th className="py-1.5 px-1 text-left w-12">項</th>
              <th className="py-1.5 px-1 text-center w-32">板料名</th>
              <th className="py-1.5 px-1 text-center w-7">紋</th>
              <th className="py-1.5 px-1 text-center w-14">高</th>
              <th className="py-1.5 px-1 text-center w-14">寬</th>
              <th className="py-1.5 px-1 text-center w-10">厚度</th>
              <th className="py-1.5 px-1 text-center w-10">數量</th>
              <th className="py-1.5 px-1 text-center w-16">材質</th>
              <th className="py-1.5 px-1 text-center w-8">鉸鍊</th>
              <th className="py-1.5 px-1 text-center w-8">鑽孔</th>
              <th className="py-1.5 px-1 text-center w-8">對花</th>
              <th className="py-1.5 px-1 text-center w-8">造型</th>
              <th className="py-1.5 px-2 text-left">備註</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((r) => (
              <tr key={r.rowKey} className="align-middle">
                <td className="py-1.5 px-1 font-mono">{r.sheetItemCode}</td>
                <td className="py-1.5 px-1">
                  <PartNameBox
                    name={r.partName}
                    borders={r.edgeBorders}
                    isBevelHandle={r.isBevelHandle}
                    onClick={() => onSelectUnitAndPanel(r.unitId, r.partId, 'panel')}
                  />
                </td>
                <td className="py-1.5 px-1 text-center">{r.grainMark}</td>
                <td className="py-1.5 px-1 text-center font-mono">{r.grainLen}</td>
                <td className="py-1.5 px-1 text-center font-mono">{r.crossWid}</td>
                <td className="py-1.5 px-1 text-center font-mono">{r.thickness}</td>
                <td className="py-1.5 px-1 text-center font-mono">{r.qty}</td>
                <td className="py-1.5 px-1 text-center font-mono">{r.materialCode}</td>
                <td className="py-1.5 px-1 text-center">{r.hingeFlag}</td>
                <td className="py-1.5 px-1 text-center">{r.drillFlag}</td>
                <td className="py-1.5 px-1 text-center">{r.patternMatchFlag}</td>
                <td className="py-1.5 px-1 text-center">{r.shapingFlag}</td>
                <td className="py-1.5 px-2 text-[11px] leading-snug">{r.remark}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );

  const tabs: Array<{ id: FormTabId; label: string; badge?: string | number }> = [
    { id: 'cabinet_details', label: '組立單 & 櫃體明細', badge: `${result.totalUnitsCount}台` },
    { id: 'eng_doors', label: '工程門板單', badge: result.engineeringDoorRows.length },
    { id: 'shaped_doors', label: '造型門板單 (ZD)', badge: result.shapedDoorRows.length },
    { id: 'countertops', label: '檯面單', badge: result.countertopRows.length },
    { id: 'lamination', label: '貼合單 (≥25T)', badge: result.laminationEntries.length },
    {
      id: 'hardware_outsourced',
      label: '零配件 & 外購品',
      badge: `${result.accessoriesRows.length}+${result.outsourcedRows.length}`,
    },
    { id: 'shop_drawings', label: '加工附圖 (如圖1~N)', badge: result.shopDrawings.length },
    { id: 'labels', label: '板件標籤 (70×100)' },
    { id: 'cnc_export', label: '可加工檔 (TCN/MPR/XML/CSV)' },
    { id: 'consumption', label: '原物料與加工耗用' },
    { id: 'all_bundle', label: '全套列印總覽' },
  ];

  const showSection = (
    id: Exclude<FormTabId, 'all_bundle' | 'cnc_export' | 'labels' | 'consumption'>,
  ) => activeTab === 'all_bundle' || activeTab === id;

  return (
    <div className="w-full h-full bg-slate-900 overflow-y-auto flex flex-col">
      {/* Top Non-Printing Control Bar */}
      <div className="no-print sticky top-0 z-20 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-wrap">
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-2.5 py-1.5 rounded text-xs font-medium transition flex items-center gap-1.5 border ${
                  active
                    ? 'bg-sky-500 text-slate-950 border-sky-400 font-semibold'
                    : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                <span>{t.label}</span>
                {t.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                      active ? 'bg-slate-950/25 text-slate-950' : 'bg-slate-950 text-sky-300'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={handleExportCncZip}
            className="px-2.5 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center gap-1.5 transition"
          >
            <Archive className="w-3.5 h-3.5" />
            一鍵打包下載加工檔 (.zip)
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium flex items-center gap-1.5 transition"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            匯出開料 CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5 transition"
          >
            <FileCode className="w-3.5 h-3.5" />
            匯出 JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold flex items-center gap-1.5 transition"
          >
            <Printer className="w-3.5 h-3.5" />
            列印 / 另存 A4 PDF
          </button>
        </div>
      </div>

      {/* Printable A4 Sheets Container */}
      <div className="p-6 print:p-0 space-y-6">
        {/* 1. 組立單封面 + 櫃體組成明細表 */}
        {showSection('cabinet_details') && (
          <>
            {/* Page 1: 櫃體組成明細表_組立單 */}
            <section className="bg-white text-slate-950 p-8 shadow-xl rounded-sm w-full max-w-[880px] mx-auto print-sheet">
              <SheetHeaderBlock
                title="櫃體組成明細表_組立單"
                header={result.order.header}
                showQr
              />

              <div className="py-2 space-y-2 text-[13px] font-mono">
                {result.order.units.map((u) => (
                  <div key={u.id} className="grid grid-cols-12 items-center">
                    <div className="col-span-4 font-sans font-medium">
                      {u.unitIndex}_{u.title}
                    </div>
                    <div className="col-span-8">
                      W{u.widthMm} x D{u.depthMm} x H{u.heightMm} = {u.unitQty}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 pt-2 border-t-2 border-slate-900 flex items-center justify-between text-[13px] font-semibold">
                <div className="w-1/3" />
                <div className="w-1/3 text-center">共 {result.totalUnitsCount} 台</div>
                <div className="w-1/3 text-right font-mono">
                  材:{result.totalCai.toFixed(2)}/重:{result.totalWeightKg.toFixed(3)}KG
                </div>
              </div>
            </section>

            {/* Page 2+: 櫃體組成明細表 */}
            <section className="bg-white text-slate-950 p-8 shadow-xl rounded-sm w-full max-w-[880px] mx-auto print-sheet print-page-break">
              <SheetHeaderBlock
                title="櫃體組成明細表"
                header={result.order.header}
                totalCai={result.totalCai}
                totalWeightKg={result.totalWeightKg}
              />

              <div className="space-y-5">
                {result.cabinetGroups.map((grp) => (
                  <div key={grp.unit.id} className="border-b border-slate-900 pb-3">
                    <div className="bg-slate-100 px-3 py-1.5 flex items-center gap-8 text-[13px] font-semibold border-t border-slate-900">
                      <span className="w-40">{grp.fullTitle}</span>
                      <span className="font-mono">{grp.sizeSummaryText}</span>
                      {grp.unit.unitRemark && (
                        <span className="text-slate-600 font-normal text-xs">
                          備註：{grp.unit.unitRemark}
                        </span>
                      )}
                    </div>

                    <table className="w-full text-[12px] border-collapse mt-1">
                      <thead>
                        <tr className="border-b border-slate-700 text-slate-800">
                          <th className="py-1 px-1 text-left w-8">項</th>
                          <th className="py-1 px-1 text-center w-32">板料名</th>
                          <th className="py-1 px-1 text-center w-7">紋</th>
                          <th className="py-1 px-1 text-center w-14">高/寬</th>
                          <th className="py-1 px-1 text-center w-14">深</th>
                          <th className="py-1 px-1 text-center w-10">厚</th>
                          <th className="py-1 px-1 text-center w-10">數量</th>
                          <th className="py-1 px-1 text-center w-16">材質</th>
                          <th className="py-1 px-1 text-center w-8">鉸鍊</th>
                          <th className="py-1 px-1 text-center w-8">鑽孔</th>
                          <th className="py-1 px-1 text-center w-10">洗溝</th>
                          <th className="py-1 px-1 text-center w-8">造型</th>
                          <th className="py-1 px-2 text-left">備註</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70">
                        {grp.rows.map((r) => (
                          <tr key={r.rowKey} className="align-middle">
                            <td className="py-1.5 px-1 font-mono">{r.cabinetItemNo}</td>
                            <td className="py-1.5 px-1">
                              <PartNameBox
                                name={r.partName}
                                borders={r.edgeBorders}
                                isBevelHandle={r.isBevelHandle}
                                onClick={() =>
                                  onSelectUnitAndPanel(
                                    r.unitId,
                                    r.partId,
                                    r.drawingRef ? 'drawing2d' : 'panel',
                                  )
                                }
                              />
                            </td>
                            <td className="py-1.5 px-1 text-center">{r.grainMark}</td>
                            <td className="py-1.5 px-1 text-center font-mono">{r.grainLen}</td>
                            <td className="py-1.5 px-1 text-center font-mono">{r.crossWid}</td>
                            <td className="py-1.5 px-1 text-center font-mono">{r.thickness}</td>
                            <td className="py-1.5 px-1 text-center font-mono">{r.qty}</td>
                            <td className="py-1.5 px-1 text-center font-mono">{r.materialCode}</td>
                            <td className="py-1.5 px-1 text-center">{r.hingeFlag}</td>
                            <td className="py-1.5 px-1 text-center">{r.drillFlag}</td>
                            <td className="py-1.5 px-1 text-center font-mono">{r.grooveCode}</td>
                            <td className="py-1.5 px-1 text-center">{r.shapingFlag}</td>
                            <td className="py-1.5 px-2">
                              <div className="flex items-center gap-1">
                                <EnterCommitInput
                                  type="text"
                                  value={r.remark}
                                  onChange={(e) =>
                                    onUpdateManualRemark(r.unitId, r.partId, e.target.value)
                                  }
                                  title="可直接點擊微調審單備註（列印時自動隱藏輸入框線）"
                                  className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:border-sky-500 rounded px-1 py-0.5 text-[11px] text-slate-950 outline-none print:border-none print:p-0"
                                />
                                {r.drawingRef && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectUnitAndPanel(r.unitId, r.partId, 'drawing2d')
                                    }
                                    className="no-print shrink-0 px-1.5 py-0.5 rounded bg-sky-100 hover:bg-sky-200 text-sky-800 text-[10px] font-semibold"
                                  >
                                    {r.drawingRef}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {/* 2. 工程門板單（無造型） */}
        {showSection('eng_doors') && (
          <div className={activeTab === 'all_bundle' ? 'print-page-break' : ''}>
            {renderDoorTable('工程門板單（無造型）', result.engineeringDoorRows)}
          </div>
        )}

        {/* 3. 造型門板單（含造型把手 / ZD） */}
        {showSection('shaped_doors') && (
          <div className={activeTab === 'all_bundle' ? 'print-page-break' : ''}>
            {renderDoorTable('造型門板單（含造型把手）', result.shapedDoorRows)}
          </div>
        )}

        {/* 4. 檯面單 */}
        {showSection('countertops') && (
          <section
            className={`bg-white text-slate-950 p-8 shadow-xl rounded-sm w-full max-w-[880px] mx-auto print-sheet ${
              activeTab === 'all_bundle' ? 'print-page-break' : ''
            }`}
          >
            <SheetHeaderBlock title="檯面單" header={result.order.header} />
            {result.countertopRows.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-sm">此工單無檯面項目</div>
            ) : (
              <table className="w-full text-[12px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-900 text-slate-800">
                    <th className="py-1.5 px-1 text-left w-12">項</th>
                    <th className="py-1.5 px-1 text-center w-32">板料名</th>
                    <th className="py-1.5 px-1 text-center w-7">紋</th>
                    <th className="py-1.5 px-1 text-center w-14">高/寬</th>
                    <th className="py-1.5 px-1 text-center w-14">深</th>
                    <th className="py-1.5 px-1 text-center w-10">厚</th>
                    <th className="py-1.5 px-1 text-center w-10">數量</th>
                    <th className="py-1.5 px-1 text-center w-16">材質</th>
                    <th className="py-1.5 px-1 text-center w-8">鑽孔</th>
                    <th className="py-1.5 px-1 text-center w-10">洗溝</th>
                    <th className="py-1.5 px-1 text-center w-8">造型</th>
                    <th className="py-1.5 px-2 text-left">備註</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {result.countertopRows.map((r) => (
                    <tr key={r.rowKey}>
                      <td className="py-1.5 px-1 font-mono">{r.sheetItemCode}</td>
                      <td className="py-1.5 px-1">
                        <PartNameBox
                          name={r.partName}
                          borders={r.edgeBorders}
                          onClick={() => onSelectUnitAndPanel(r.unitId, r.partId, 'panel')}
                        />
                      </td>
                      <td className="py-1.5 px-1 text-center">{r.grainMark}</td>
                      <td className="py-1.5 px-1 text-center font-mono">{r.grainLen}</td>
                      <td className="py-1.5 px-1 text-center font-mono">{r.crossWid}</td>
                      <td className="py-1.5 px-1 text-center font-mono">{r.thickness}</td>
                      <td className="py-1.5 px-1 text-center font-mono">{r.qty}</td>
                      <td className="py-1.5 px-1 text-center font-mono">{r.materialCode}</td>
                      <td className="py-1.5 px-1 text-center">{r.drillFlag}</td>
                      <td className="py-1.5 px-1 text-center font-mono">{r.grooveCode}</td>
                      <td className="py-1.5 px-1 text-center">{r.shapingFlag}</td>
                      <td className="py-1.5 px-2 text-[11px]">{r.remark}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        {/* 5. 貼合單（板厚 >= 25mm 一律列入，子件上下各1片8mm主色，備註一律套板） */}
        {showSection('lamination') && (
          <section
            className={`bg-white text-slate-950 p-8 shadow-xl rounded-sm w-full max-w-[880px] mx-auto print-sheet ${
              activeTab === 'all_bundle' ? 'print-page-break' : ''
            }`}
          >
            <SheetHeaderBlock title="貼合單" header={result.order.header} />
            {result.laminationEntries.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-sm">
                此工單無板厚 ≥ 25mm 之貼合板件
              </div>
            ) : (
              <table className="w-full text-[12px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-900 text-slate-800">
                    <th className="py-1.5 px-1 text-left w-12">項</th>
                    <th className="py-1.5 px-1 text-center w-32">板料名</th>
                    <th className="py-1.5 px-1 text-center w-7">紋</th>
                    <th className="py-1.5 px-1 text-center w-14">高</th>
                    <th className="py-1.5 px-1 text-center w-14">寬</th>
                    <th className="py-1.5 px-1 text-center w-10">厚度</th>
                    <th className="py-1.5 px-1 text-center w-10">數量</th>
                    <th className="py-1.5 px-1 text-center w-16">材質</th>
                    <th className="py-1.5 px-1 text-center w-10">對花</th>
                    <th className="py-1.5 px-2 text-left">備註</th>
                  </tr>
                </thead>
                <tbody>
                  {result.laminationEntries.map((entry) => {
                    const p = entry.parentRow;
                    const c = entry.childRow;
                    return (
                      <React.Fragment key={entry.sheetItemCode}>
                        <tr className="border-t border-slate-300 align-middle">
                          <td className="py-2 px-1 font-mono font-semibold">
                            {entry.sheetItemCode}
                          </td>
                          <td className="py-2 px-1">
                            <PartNameBox
                              name={p.partName}
                              borders={p.edgeBorders}
                              onClick={() => onSelectUnitAndPanel(p.unitId, p.partId, 'panel')}
                            />
                          </td>
                          <td className="py-2 px-1 text-center">{p.grainMark}</td>
                          <td className="py-2 px-1 text-center font-mono">{p.grainLen}</td>
                          <td className="py-2 px-1 text-center font-mono">{p.crossWid}</td>
                          <td className="py-2 px-1 text-center font-mono">{p.thickness}</td>
                          <td className="py-2 px-1 text-center font-mono">{p.qty}</td>
                          <td className="py-2 px-1 text-center font-mono">{p.materialCode}</td>
                          <td className="py-2 px-1 text-center">{p.patternMatchFlag}</td>
                          <td className="py-2 px-2 text-[11px]">{p.remark}</td>
                        </tr>
                        <tr className="bg-slate-50/70 text-slate-800">
                          <td className="py-1.5 px-1" />
                          <td className="py-1.5 px-3 text-right font-medium">{c.partName}</td>
                          <td className="py-1.5 px-1" />
                          <td className="py-1.5 px-1 text-center font-mono">{c.grainLen}</td>
                          <td className="py-1.5 px-1 text-center font-mono">{c.crossWid}</td>
                          <td className="py-1.5 px-1 text-center font-mono">{c.thickness}</td>
                          <td className="py-1.5 px-1 text-center font-mono">{c.qty}</td>
                          <td className="py-1.5 px-1 text-center font-mono">{c.materialCode}</td>
                          <td className="py-1.5 px-1" />
                          <td className="py-1.5 px-2 text-[11px] font-medium">{c.remark}</td>
                        </tr>
                        {entry.scrapCoreRow && (
                          <tr className="bg-amber-50/80 text-amber-950">
                            <td className="py-1.5 px-1 text-[10px] font-mono text-amber-700">25T芯</td>
                            <td className="py-1.5 px-3 text-right font-medium">
                              {entry.scrapCoreRow.partName}
                            </td>
                            <td className="py-1.5 px-1" />
                            <td className="py-1.5 px-1 text-center font-mono">
                              {entry.scrapCoreRow.grainLen}
                            </td>
                            <td className="py-1.5 px-1 text-center font-mono">
                              {entry.scrapCoreRow.crossWid}
                            </td>
                            <td className="py-1.5 px-1 text-center font-mono">
                              {entry.scrapCoreRow.thickness}
                            </td>
                            <td className="py-1.5 px-1 text-center font-mono">
                              {entry.scrapCoreRow.qty}
                            </td>
                            <td className="py-1.5 px-1 text-center font-mono font-semibold">
                              {entry.scrapCoreRow.materialCode}
                            </td>
                            <td className="py-1.5 px-1" />
                            <td className="py-1.5 px-2 text-[11px] font-medium">
                              {entry.scrapCoreRow.remark}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        )}

        {/* 6. 零配件 & 外購品 */}
        {showSection('hardware_outsourced') && (
          <>
            <section
              className={`bg-white text-slate-950 p-8 shadow-xl rounded-sm w-full max-w-[880px] mx-auto print-sheet ${
                activeTab === 'all_bundle' ? 'print-page-break' : ''
              }`}
            >
              <SheetHeaderBlock title="零配件清單" header={result.order.header} />
              <table className="w-full text-[12px] border-collapse">
                <thead>
                  <tr className="border-b-2 border-slate-900 text-left">
                    <th className="py-1.5 px-2 w-10">項次</th>
                    <th className="py-1.5 px-2 w-48">五金代號</th>
                    <th className="py-1.5 px-2">品名</th>
                    <th className="py-1.5 px-2 w-24">數量</th>
                    <th className="py-1.5 px-2 w-32">備註</th>
                    <th className="py-1.5 px-1 w-12 text-center border-l border-slate-400">撿料</th>
                    <th className="py-1.5 px-1 w-12 text-center border-l border-slate-400">缺貨</th>
                    <th className="py-1.5 px-1 w-12 text-center border-l border-slate-400">出貨</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-400 border-b-2 border-slate-900">
                  {result.accessoriesRows.map((acc, idx) => (
                    <tr key={`${acc.code}-${idx}`}>
                      <td className="py-1.5 px-2 font-mono">{idx + 1}</td>
                      <td className="py-1.5 px-2 font-mono">{acc.code}</td>
                      <td className="py-1.5 px-2">{acc.name}</td>
                      <td className="py-1.5 px-2 font-mono">{acc.displayFormula}</td>
                      <td className="py-1.5 px-2 text-[11px]">{acc.remark ?? ''}</td>
                      <td className="py-1.5 px-1 border-l border-slate-400" />
                      <td className="py-1.5 px-1 border-l border-slate-400" />
                      <td className="py-1.5 px-1 border-l border-slate-400" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="bg-white text-slate-950 p-8 shadow-xl rounded-sm w-full max-w-[880px] mx-auto print-sheet print-page-break">
              <SheetHeaderBlock title="外購品清單" header={result.order.header} />
              {result.outsourcedRows.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-sm">此工單無外購訂製品</div>
              ) : (
                <table className="w-full text-[12px] border-collapse">
                  <thead>
                    <tr className="border-b-2 border-slate-900 text-left">
                      <th className="py-1.5 px-2 w-36">五金代號</th>
                      <th className="py-1.5 px-2">品名</th>
                      <th className="py-1.5 px-2 w-16">數量</th>
                      <th className="py-1.5 px-2 w-40">備註</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-400 border-b-2 border-slate-900">
                    {result.outsourcedRows.map((out, idx) => (
                      <tr key={`${out.code}-${idx}`}>
                        <td className="py-2 px-2 font-mono">{out.code}</td>
                        <td className="py-2 px-2">{out.name}</td>
                        <td className="py-2 px-2 font-mono">{out.qty}</td>
                        <td className="py-2 px-2">{out.remark}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}

        {/* 7. 批次加工附圖（如圖1 ~ 如圖N） */}
        {showSection('shop_drawings') && (
          <div className="space-y-6">
            {result.shopDrawings.length === 0 ? (
              <div className="bg-white text-slate-500 p-10 rounded-sm max-w-[820px] mx-auto text-center">
                <ClipboardList className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                目前訂單無需附平面加工圖之異形板件
              </div>
            ) : (
              result.shopDrawings.map((entry, idx) => (
                <div
                  key={entry.drawingRef}
                  className={`flex justify-center ${
                    idx > 0 || activeTab === 'all_bundle' ? 'print-page-break' : ''
                  }`}
                >
                  <ShopDrawingSvgSheet recipe={entry.recipe} />
                </div>
              ))
            )}
          </div>
        )}

        {/* 7.5 板件標籤 (70×100mm) */}
        {activeTab === 'labels' && <PanelLabelsSheet order={result.order} />}

        {/* 8. CNC 產線分流、揀料與可加工檔匯出 (TCN / ABDMPR / WoodMachine XML / 33欄 CSV) */}
        {activeTab === 'cnc_export' && cncBundle && (
          <div className="max-w-[1060px] mx-auto space-y-5 text-slate-100">
            <section className="p-5 rounded-lg bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-lg bg-indigo-500/15 border border-indigo-500/40 text-indigo-300">
                  <Cpu className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-100">
                    CNC 可加工檔批次打包 — {cncBundle.batch.batchNo}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    實體板件 {cncBundle.camPanels.length} 片 · 生成 TCN {cncBundle.tcnFiles.length} 檔 · ABDMPR{' '}
                    {cncBundle.mprFiles.length} 檔 · ZIP 合計 {cncBundle.zipEntries.length} 個檔案（CSV / TCN / MPR 自動編碼 Big5/CP950）
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportCncZip}
                className="px-4 py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-2 shadow-lg transition"
              >
                <Archive className="w-4 h-4" />
                一鍵打包下載加工檔 (.zip)
              </button>
            </section>

            {/* 5產線揀料與花色分批彙總 */}
            <section className="rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-semibold text-sky-300">
                五條產線分流與花色揀料統計（含 25mm LR000 廢料板芯自動展開）
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900/60 text-slate-400 border-b border-slate-800 text-left">
                    <th className="py-2 px-3">產線分流</th>
                    <th className="py-2 px-3">完整料號</th>
                    <th className="py-2 px-3">厚度</th>
                    <th className="py-2 px-3 text-right">片數</th>
                    <th className="py-2 px-3 text-right">面積 (m²)</th>
                    <th className="py-2 px-3 text-right">預估 4×8 尺大板數</th>
                    <th className="py-2 px-3 text-right">預估利用率</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {cncBundle.batch.pickingSummary.map((line, i) => (
                    <tr key={`${line.productionLine}-${line.materialFullCode}-${i}`} className="hover:bg-slate-900/60">
                      <td className="py-2 px-3">
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 font-mono text-[11px]">
                          {line.productionLine}
                        </span>
                        <span className="ml-2 text-slate-400 text-[11px]">
                          {PRODUCTION_LINE_LABELS[line.productionLine]}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-200">{line.materialFullCode}</td>
                      <td className="py-2 px-3 font-mono text-slate-300">{line.thickness}mm</td>
                      <td className="py-2 px-3 font-mono text-right text-amber-300">{line.panelCount}</td>
                      <td className="py-2 px-3 font-mono text-right">{line.totalAreaM2.toFixed(2)}</td>
                      <td className="py-2 px-3 font-mono text-right">{line.estimatedSheets}</td>
                      <td className="py-2 px-3 font-mono text-right text-emerald-300">
                        {line.utilizationPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* 即時 G-Code / CAM 代碼預覽 */}
            <section className="rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs">
                  {(['tcn', 'mpr', 'xml', 'csv'] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        setPreviewSampleKind(kind);
                        setSelectedSampleIdx(0);
                      }}
                      className={`px-2.5 py-1 rounded font-mono uppercase border text-[11px] ${
                        previewSampleKind === kind
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-semibold'
                          : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {kind === 'tcn'
                        ? `TCN (${cncBundle.tcnFiles.length})`
                        : kind === 'mpr'
                          ? `ABDMPR (${cncBundle.mprFiles.length})`
                          : kind === 'xml'
                            ? 'WoodMachine filter.xml'
                            : '33欄開料主表 CSV'}
                    </button>
                  ))}
                </div>

                {(previewSampleKind === 'tcn' || previewSampleKind === 'mpr') && (
                  <select
                    value={selectedSampleIdx}
                    onChange={(e) => setSelectedSampleIdx(Number(e.target.value))}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200 max-w-xs"
                  >
                    {(previewSampleKind === 'tcn' ? cncBundle.tcnFiles : cncBundle.mprFiles).map(
                      (f, idx) => (
                        <option key={f.filename} value={idx}>
                          {f.filename}
                        </option>
                      ),
                    )}
                  </select>
                )}
              </div>

              <pre className="p-4 text-[11px] font-mono text-emerald-300 bg-slate-950 overflow-auto max-h-[380px] leading-relaxed whitespace-pre">
                {previewSampleKind === 'tcn'
                  ? cncBundle.tcnFiles[selectedSampleIdx]?.text ?? '無可輸出之 TCN 檔案'
                  : previewSampleKind === 'mpr'
                    ? cncBundle.mprFiles[selectedSampleIdx]?.text ?? '無可輸出之 ABDMPR 檔案'
                    : previewSampleKind === 'xml'
                      ? cncBundle.filterXml.slice(0, 12000)
                      : cncBundle.masterCsvText.slice(0, 12000)}
              </pre>
            </section>
          </div>
        )}

        {/* 9. 原物料、封邊、五金與加工耗用精算表 */}
        {activeTab === 'consumption' && consumptionReport && (
          <div className="max-w-[1060px] mx-auto space-y-5 text-slate-100">
            {/* Summary KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="p-4 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">板材開料才數 / 張數</div>
                <div className="text-lg font-mono font-bold text-sky-300 mt-1">
                  {consumptionReport.totals.totalCutCai} 才 /{' '}
                  {consumptionReport.totals.totalSheetsEstimated} 張
                </div>
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                  成品 {consumptionReport.totals.totalFinishedCai} 才 · $
                  {consumptionReport.totals.totalMaterialCost.toLocaleString()}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">封邊帶耗用總長</div>
                <div className="text-lg font-mono font-bold text-amber-300 mt-1">
                  {consumptionReport.totals.totalEdgeMeters} m
                </div>
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                  共 {consumptionReport.edgeBandingLines.length} 種封邊料號 · $
                  {consumptionReport.totals.totalEdgeBandingCost.toLocaleString()}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">五金 & 外購成本</div>
                <div className="text-lg font-mono font-bold text-indigo-300 mt-1">
                  $
                  {(
                    consumptionReport.totals.totalHardwareCost +
                    consumptionReport.totals.totalOutsourcedCost
                  ).toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                  五金 ${consumptionReport.totals.totalHardwareCost.toLocaleString()} · 外購 $
                  {consumptionReport.totals.totalOutsourcedCost.toLocaleString()}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">CNC 鑽孔 / 造型加工</div>
                <div className="text-lg font-mono font-bold text-purple-300 mt-1">
                  {consumptionReport.totals.totalDrillHoles} 孔 /{' '}
                  {consumptionReport.machiningSummary.totalGrooveMeters}m 溝
                </div>
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                  造型加工費 ${consumptionReport.totals.totalMachiningCost.toLocaleString()}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-emerald-950/30 border border-emerald-500/40">
                <div className="text-[11px] text-emerald-300">原物料＋加工總計</div>
                <div className="text-xl font-mono font-bold text-emerald-300 mt-1">
                  ${consumptionReport.totals.grandTotalCost.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                  參數主檔 v{consumptionReport.configVersion}
                </div>
              </div>
            </div>

            {/* 1. 板材原物料耗用 */}
            <section className="rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-semibold text-sky-300">
                1. 板材原物料耗用明細（含 8mm 貼合套板展開與加大方案實切面積）
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900/60 text-slate-400 border-b border-slate-800 text-left">
                    <th className="py-2 px-3">料號</th>
                    <th className="py-2 px-3">板色名稱</th>
                    <th className="py-2 px-3">厚度</th>
                    <th className="py-2 px-3">大板規格</th>
                    <th className="py-2 px-3 text-right">片數</th>
                    <th className="py-2 px-3 text-right">成品才</th>
                    <th className="py-2 px-3 text-right">開料才</th>
                    <th className="py-2 px-3 text-right">預估張數</th>
                    <th className="py-2 px-3 text-right">利用率</th>
                    <th className="py-2 px-3 text-right">$/才</th>
                    <th className="py-2 px-3 text-right">小計</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {consumptionReport.materialLines.map((m) => (
                    <tr key={`${m.materialFullCode}-${m.thickness}`} className="hover:bg-slate-900/50">
                      <td className="py-2 px-3 font-mono text-sky-300">{m.materialFullCode}</td>
                      <td className="py-2 px-3">{m.materialName}</td>
                      <td className="py-2 px-3 font-mono">{m.thickness}mm</td>
                      <td className="py-2 px-3 font-mono text-slate-400">{m.sheetSpecText}</td>
                      <td className="py-2 px-3 font-mono text-right">{m.panelCount}</td>
                      <td className="py-2 px-3 font-mono text-right">{m.finishedCai}</td>
                      <td className="py-2 px-3 font-mono text-right text-amber-300">{m.cutCai}</td>
                      <td className="py-2 px-3 font-mono text-right font-semibold">
                        {m.estimatedSheets}
                      </td>
                      <td className="py-2 px-3 font-mono text-right text-emerald-300">
                        {m.estimatedUtilizationPct}%
                      </td>
                      <td className="py-2 px-3 font-mono text-right">{m.unitPricePerCai}</td>
                      <td className="py-2 px-3 font-mono text-right text-emerald-300">
                        ${m.totalCost.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* 2. 封邊帶耗用明細 */}
            <section className="rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-semibold text-amber-300">
                2. 封邊帶耗用明細（含四邊封邊、異形切口封邊與頭尾截斷損耗）
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900/60 text-slate-400 border-b border-slate-800 text-left">
                    <th className="py-2 px-3">封邊料號</th>
                    <th className="py-2 px-3">規格</th>
                    <th className="py-2 px-3 text-right">邊數</th>
                    <th className="py-2 px-3 text-right">淨封邊長 (m)</th>
                    <th className="py-2 px-3 text-right">損耗 (m)</th>
                    <th className="py-2 px-3 text-right">總耗用 (m)</th>
                    <th className="py-2 px-3 text-right">捲長 (m)</th>
                    <th className="py-2 px-3 text-right">預估捲數</th>
                    <th className="py-2 px-3 text-right">$/m</th>
                    <th className="py-2 px-3 text-right">小計</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {consumptionReport.edgeBandingLines.map((eb) => (
                    <tr key={eb.edgeMaterialCode} className="hover:bg-slate-900/50">
                      <td className="py-2 px-3 font-mono text-amber-300">{eb.edgeMaterialCode}</td>
                      <td className="py-2 px-3 font-mono">
                        {eb.ruleCode} ({eb.thicknessMm}mm)
                      </td>
                      <td className="py-2 px-3 font-mono text-right">{eb.edgeCount}</td>
                      <td className="py-2 px-3 font-mono text-right">{eb.netLengthM}</td>
                      <td className="py-2 px-3 font-mono text-right text-slate-400">
                        {eb.wasteLengthM}
                      </td>
                      <td className="py-2 px-3 font-mono text-right font-semibold text-sky-300">
                        {eb.totalLengthM}
                      </td>
                      <td className="py-2 px-3 font-mono text-right text-slate-400">
                        {eb.rollLengthM}
                      </td>
                      <td className="py-2 px-3 font-mono text-right">{eb.estimatedRolls}</td>
                      <td className="py-2 px-3 font-mono text-right">{eb.pricePerMeter}</td>
                      <td className="py-2 px-3 font-mono text-right text-emerald-300">
                        ${eb.totalCost.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* 3. 五金 & 加工統計雙欄 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-semibold text-indigo-300">
                  3. 五金零配件耗用與成本明細
                </div>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900/60 text-slate-400 border-b border-slate-800 text-left">
                      <th className="py-2 px-2.5">品名</th>
                      <th className="py-2 px-2.5 text-right">基本</th>
                      <th className="py-2 px-2.5 text-right">備品</th>
                      <th className="py-2 px-2.5 text-right">總計</th>
                      <th className="py-2 px-2.5 text-right">單價</th>
                      <th className="py-2 px-2.5 text-right">小計</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {consumptionReport.hardwareLines.map((h) => (
                      <tr key={h.code} className="hover:bg-slate-900/50">
                        <td className="py-1.5 px-2.5">
                          <div>{h.name}</div>
                          <div className="text-[10px] font-mono text-slate-500">{h.code}</div>
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-right">{h.baseQty}</td>
                        <td className="py-1.5 px-2.5 font-mono text-right text-amber-300">
                          {h.spareQty}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-right font-semibold">
                          {h.totalQty}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-right">{h.unitPrice}</td>
                        <td className="py-1.5 px-2.5 font-mono text-right text-emerald-300">
                          ${h.totalCost.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-semibold text-purple-300">
                  4. 加工造型計價 & 六面鑽孔統計
                </div>
                <div className="p-3 space-y-4">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-300 mb-1.5">
                      造型加工計價明細（觸發加大剖再封件：
                      {consumptionReport.machiningSummary.oversizedPanelsCount} 片）
                    </div>
                    {consumptionReport.machiningSummary.featureLines.length === 0 ? (
                      <div className="text-xs text-slate-500 py-2">無額外客製造型加價</div>
                    ) : (
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="text-slate-400 border-b border-slate-800 text-left">
                            <th className="py-1">加工項目</th>
                            <th className="py-1">模式</th>
                            <th className="py-1 text-right">片數</th>
                            <th className="py-1 text-right">金額</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                          {consumptionReport.machiningSummary.featureLines.map((fl) => (
                            <tr key={fl.featureCode}>
                              <td className="py-1.5">{fl.label}</td>
                              <td className="py-1.5 text-slate-400">{fl.mode}</td>
                              <td className="py-1.5 font-mono text-right">{fl.panelCount}</td>
                              <td className="py-1.5 font-mono text-right text-emerald-300">
                                ${fl.totalAmount.toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold text-slate-300 mb-1.5">
                      CNC 鑽孔規格彙總（合計 {consumptionReport.machiningSummary.totalDrillHoles}{' '}
                      孔 · 洗溝 {consumptionReport.machiningSummary.totalGrooveMeters} m）
                    </div>
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="text-slate-400 border-b border-slate-800 text-left">
                          <th className="py-1">鑽孔方向</th>
                          <th className="py-1 text-right">孔徑 Ø (mm)</th>
                          <th className="py-1 text-right">總孔數</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80">
                        {consumptionReport.machiningSummary.drillHoleStats.map((ds) => (
                          <tr key={`${ds.direction}-${ds.diameterMm}`}>
                            <td className="py-1.5">{ds.direction}</td>
                            <td className="py-1.5 font-mono text-right text-sky-300">
                              Ø{ds.diameterMm}
                            </td>
                            <td className="py-1.5 font-mono text-right font-semibold">
                              {ds.holeCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
