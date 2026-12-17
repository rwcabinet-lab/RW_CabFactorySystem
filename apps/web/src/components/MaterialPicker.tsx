import { EnterCommitInput } from './EnterCommitInput';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Image as ImageIcon, Search, X } from 'lucide-react';
import {
  getFactoryConfig,
  getMaterialTextureUrl,
  subscribeFactoryConfig,
  type MaterialConfigItem,
} from '../core/factoryConfig';

const THICKNESS_FILTER_OPTIONS = [8, 9, 18, 19, 25, 30, 36, 40, 50];

interface MaterialPickerProps {
  value: string;
  onChange: (materialCode: string) => void;
  title?: string;
  compact?: boolean;
  requiredThicknessMm?: number;
  className?: string;
}

export const MaterialPicker: React.FC<MaterialPickerProps> = ({
  value,
  onChange,
  title = '選擇板材花色',
  compact = false,
  requiredThicknessMm,
  className = '',
}) => {
  const [materials, setMaterials] = useState<MaterialConfigItem[]>(() =>
    getFactoryConfig().materials.filter((m) => m.active),
  );
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [thicknessFilter, setThicknessFilter] = useState<'all' | number>('all');
  const [imageFilter, setImageFilter] = useState<'all' | 'with_image' | 'no_image'>('all');

  useEffect(() => {
    const sync = () => {
      setMaterials(getFactoryConfig().materials.filter((m) => m.active));
    };
    sync();
    return subscribeFactoryConfig(sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const currentItem =
    materials.find((m) => m.code === value) ??
    getFactoryConfig().materials.find((m) => m.code === value);

  const unsupportedThickness =
    requiredThicknessMm !== undefined &&
    currentItem !== undefined &&
    !(currentItem.supportedThicknesses ?? []).includes(requiredThicknessMm);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((m) => {
      if (q && !m.code.toLowerCase().includes(q) && !m.name.toLowerCase().includes(q)) {
        return false;
      }
      if (
        thicknessFilter !== 'all' &&
        !(m.supportedThicknesses ?? []).includes(thicknessFilter)
      ) {
        return false;
      }
      const hasTex = Boolean(getMaterialTextureUrl(m.code) ?? m.imageUrl);
      if (imageFilter === 'with_image' && !hasTex) return false;
      if (imageFilter === 'no_image' && hasTex) return false;
      return true;
    });
  }, [materials, search, thicknessFilter, imageFilter]);

  const openModal = () => {
    setSearch('');
    setThicknessFilter('all');
    setImageFilter('all');
    setOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        title={`${title}（點擊開啟篩選搜尋）`}
        className={`w-full flex items-center justify-between gap-1.5 rounded border border-slate-700 bg-slate-800 hover:bg-slate-750 hover:border-sky-500/60 px-2 py-1.5 text-left transition ${className}`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="w-4 h-4 rounded-sm border border-slate-600 shrink-0 overflow-hidden flex items-center justify-center bg-slate-900">
            {(getMaterialTextureUrl(value) ?? currentItem?.imageUrl) ? (
              <img
                src={getMaterialTextureUrl(value) ?? currentItem?.imageUrl}
                alt={value}
                className="w-full h-full object-cover"
              />
            ) : (
              <span
                className="w-full h-full block"
                style={{ backgroundColor: currentItem?.colorHex ?? '#64748b' }}
              />
            )}
          </span>
          <span className="truncate text-[11px] font-mono text-slate-100">
            {compact ? value : currentItem ? currentItem.name : value}
          </span>
          {unsupportedThickness && (
            <span className="shrink-0 px-1 py-0.2 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[9px] font-mono">
              無{requiredThicknessMm}T
            </span>
          )}
        </div>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setOpen(false)}
          >
            <div
              className="w-full max-w-3xl max-h-[82vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-100">{title}</h3>
                  <p className="text-[11px] text-slate-400">
                    資料來源：「參數設定 ➔ 1. 板色與大板規格」已啟用板色（共 {materials.length} 種）
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Filter Bar */}
              <div className="p-3 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <EnterCommitInput
                    live
                    type="text"
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="搜尋板色編碼或名稱..."
                    className="w-full bg-slate-900 border border-slate-700 rounded pl-8 pr-2.5 py-1.5 text-slate-100 placeholder:text-slate-500 focus:border-sky-500 outline-none"
                  />
                </div>

                <select
                  value={thicknessFilter}
                  onChange={(e) =>
                    setThicknessFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                  className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 font-mono"
                >
                  <option value="all">支援厚度：全部</option>
                  {THICKNESS_FILTER_OPTIONS.map((th) => (
                    <option key={th} value={th}>
                      含 {th}mm
                    </option>
                  ))}
                </select>

                <select
                  value={imageFilter}
                  onChange={(e) =>
                    setImageFilter(e.target.value as 'all' | 'with_image' | 'no_image')
                  }
                  className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                >
                  <option value="all">圖片：全部</option>
                  <option value="with_image">已有圖片</option>
                  <option value="no_image">未設定圖片</option>
                </select>

                {requiredThicknessMm !== undefined && (
                  <button
                    type="button"
                    onClick={() =>
                      setThicknessFilter((prev) =>
                        prev === requiredThicknessMm ? 'all' : requiredThicknessMm,
                      )
                    }
                    className={`px-2.5 py-1.5 rounded border font-mono ${
                      thicknessFilter === requiredThicknessMm
                        ? 'bg-sky-500/20 border-sky-500 text-sky-200'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    僅看支援 {requiredThicknessMm}mm
                  </button>
                )}

                <span className="ml-auto font-mono text-[11px] text-slate-400">
                  {filtered.length} / {materials.length}
                </span>
              </div>

              {/* Material Cards Grid */}
              <div className="flex-1 overflow-y-auto p-3">
                {filtered.length === 0 ? (
                  <div className="py-12 text-center text-slate-500">
                    無符合條件的啟用板色，請調整搜尋或篩選條件。
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {filtered.map((m) => {
                      const isSelected = m.code === value;
                      const missingReqThickness =
                        requiredThicknessMm !== undefined &&
                        !(m.supportedThicknesses ?? []).includes(requiredThicknessMm);
                      return (
                        <button
                          key={`${m.code}-${m.textureCode ?? ''}`}
                          type="button"
                          onClick={() => {
                            onChange(m.code);
                            setOpen(false);
                          }}
                          className={`p-2.5 rounded-lg border text-left transition flex items-start gap-2.5 ${
                            isSelected
                              ? 'bg-sky-500/15 border-sky-500 ring-1 ring-sky-500/40'
                              : 'bg-slate-950/70 border-slate-800 hover:border-slate-600 hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="w-12 h-12 rounded border border-slate-700 bg-slate-900 shrink-0 overflow-hidden flex items-center justify-center">
                            {(getMaterialTextureUrl(m.code) ?? m.imageUrl) ? (
                              <img
                                src={getMaterialTextureUrl(m.code) ?? m.imageUrl}
                                alt={m.code}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div
                                className="w-full h-full flex items-center justify-center"
                                style={{ backgroundColor: m.colorHex }}
                              >
                                <ImageIcon className="w-4 h-4 text-slate-900/40" />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono font-bold text-sky-300 truncate">
                                {m.code}
                              </span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                            </div>
                            <div className="text-[11px] text-slate-200 truncate" title={m.name}>
                              {m.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              {(m.supportedThicknesses ?? []).map((th) => (
                                <span
                                  key={th}
                                  className={`px-1 py-0.2 rounded text-[9px] font-mono border ${
                                    requiredThicknessMm === th
                                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                                      : 'bg-slate-900 border-slate-800 text-slate-400'
                                  }`}
                                >
                                  {th}
                                </span>
                              ))}
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                              <span>
                                {m.sheetLengthMm}×{m.sheetWidthMm}
                              </span>
                              {missingReqThickness && (
                                <span className="text-amber-400">不含 {requiredThicknessMm}T</span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
