import React, { useMemo, useRef } from 'react';
import { Download, Printer } from 'lucide-react';
import { getFeatureDef } from '../core/catalog';
import { computeStepTangentRadiusMm, resolveRectHoleBounds } from '../core/drc';
import { expandHardwareHoles } from '../core/hardware';
import type { CabinetPanelNode, EdgeBandCode, EdgeSide, PanelRecipe } from '../core/types';
import { build2DShapes, resolvePanelGrooveSpec } from '../geometry/panelGeometry';

interface ShopDrawing2DProps {
  recipe: PanelRecipe;
  panels: CabinetPanelNode[];
  onSelectPanel: (partId: string) => void;
}

function bandLabel(code: EdgeBandCode | undefined, fallbackThickness: number): string {
  if (code === 'A') return '封A';
  if (code === 'P') return '封P';
  if (code === 'none') return '不封';
  if (fallbackThickness >= 2) return '封A';
  if (fallbackThickness > 0) return '封P';
  return '不封';
}

function summarizeMachiningStyle(recipe: PanelRecipe, holeCount: number): string {
  if (recipe.base_shape === 'curved_wall') return '圓弧壁板（外購木作彎曲成型）';
  const parts: string[] = [];
  if (recipe.base_shape === 'circle') parts.push('全圓形板');
  else if (recipe.base_shape === 'arch') parts.push('拱形板');

  if (recipe.features.length > 0) {
    const names = Array.from(
      new Set(
        recipe.features.map((f) => {
          if (f.feature_code === 'CORNER_NOTCH_RECT') return '切L直角';
          if (f.feature_code === 'EDGE_NOTCH_RECT') return '切凹槽直角';
          if (f.feature_code === 'CORNER_RADIUS') return '導R';
          if (f.feature_code === 'EDGE_STEP_TANGENT_R') return '順R變徑';
          if (f.feature_code === 'EDGE_CHAMFER_FULL') return '切全斜角';
          if (f.feature_code === 'EDGE_BEVEL_45') return '45°斜把手';
          if (f.feature_code === 'EDGE_J_HANDLE_FULL') return 'J型把手';
          if (f.feature_code === 'FACE_GROOVE_LINEAR') return '洗燈溝';
          if (f.feature_code === 'HOLE_RECT') return '板內方孔';
          if (f.feature_code === 'HOLE_CIRCLE') return '板內圓孔';
          return getFeatureDef(f.feature_code)?.name ?? f.feature_code;
        }),
      ),
    );
    parts.push(...names);
  }
  if (recipe.groove_code === '8') parts.push('8mm背溝');
  else if (recipe.groove_code === '108') parts.push('108抽底槽');
  else if (recipe.groove_code) parts.push(`洗溝${recipe.groove_code}`);

  if (holeCount > 0) parts.push(`鑽孔(${holeCount}孔)`);
  if (parts.length === 0) return '標準裁切 + 封邊如下';
  return `${parts.join(' + ')} + 封邊`;
}

/**
 * 繪製標準雙向箭頭尺寸線 (CAD Dimension Line)
 */
const DimLine: React.FC<{
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  offsetText?: number;
  verticalText?: boolean;
}> = ({ x1, y1, x2, y2, label, offsetText = -8, verticalText = false }) => {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const arrowLen = 6;
  const arrowHalf = 2;

  const p1a = `${x1 + cos * arrowLen - sin * arrowHalf},${y1 + sin * arrowLen + cos * arrowHalf}`;
  const p1b = `${x1 + cos * arrowLen + sin * arrowHalf},${y1 + sin * arrowLen - cos * arrowHalf}`;
  const p2a = `${x2 - cos * arrowLen - sin * arrowHalf},${y2 - sin * arrowLen + cos * arrowHalf}`;
  const p2b = `${x2 - cos * arrowLen + sin * arrowHalf},${y2 - sin * arrowLen - cos * arrowHalf}`;

  const nx = -sin * offsetText;
  const ny = cos * offsetText;

  return (
    <g className="cad-dim" stroke="#111827" fill="#111827">
      <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={0.8} />
      <polygon points={`${x1},${y1} ${p1a} ${p1b}`} stroke="none" />
      <polygon points={`${x2},${y2} ${p2a} ${p2b}`} stroke="none" />
      <text
        x={mx + nx}
        y={my + ny}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={13}
        fontFamily="ui-sans-serif, system-ui, sans-serif"
        stroke="none"
        transform={verticalText ? `rotate(-90 ${mx + nx} ${my + ny})` : undefined}
      >
        {label}
      </text>
    </g>
  );
};

export const ShopDrawingSvgSheet: React.FC<{
  recipe: PanelRecipe;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}> = ({ recipe, svgRef }) => {
  const W = recipe.dimensions.width;
  const L = recipe.dimensions.length;
  const T = recipe.dimensions.thickness;
  const holes = useMemo(() => expandHardwareHoles(recipe), [recipe]);

  const holeSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        groupLabel: string;
        surface: string;
        spec: string;
        count: number;
        coords: string[];
      }
    >();
    const surfaceLabel: Record<string, string> = {
      front: '正面',
      back: '背面',
      left: '左端',
      right: '右端',
      top: '上端',
      bottom: '下端',
    };
    for (const h of holes) {
      const spec = `Ø${h.diameter}×${h.isThrough ? '穿透' : `D${h.depth}`}`;
      const key = `${h.groupLabel}|${h.surface}|${spec}`;
      const entry = map.get(key) ?? {
        groupLabel: h.groupLabel,
        surface: surfaceLabel[h.surface] ?? h.surface,
        spec,
        count: 0,
        coords: [],
      };
      entry.count += 1;
      if (entry.coords.length < 4) {
        entry.coords.push(`(${Math.round(h.x * 10) / 10},${Math.round(h.y * 10) / 10})`);
      }
      map.set(key, entry);
    }
    return Array.from(map.values());
  }, [holes]);

  // Build SVG path data from Clipper2 shapes
  const svgPaths = useMemo(() => {
    if (recipe.base_shape === 'curved_wall') return [];
    const shapes = build2DShapes(recipe);
    const paths: string[] = [];
    for (const sh of shapes) {
      const outerPts = sh.getPoints(36);
      if (outerPts.length < 3) continue;
      // Note: SVG Y goes downward, while local panel Y goes upward (-L/2..+L/2)
      let d = outerPts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`)
        .join(' ');
      d += ' Z';
      for (const hole of sh.holes) {
        const hPts = hole.getPoints(36);
        if (hPts.length < 3) continue;
        d +=
          ' ' +
          hPts
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`)
            .join(' ') +
          ' Z';
      }
      paths.push(d);
    }
    return paths;
  }, [recipe]);

  // Fit panel into drawing area (leave space at bottom if drilling table is rendered)
  const hasDrillTable = holeSummaries.length > 0 && recipe.base_shape !== 'curved_wall';
  const drawAreaW = 450;
  const drawAreaH = hasDrillTable ? 370 : 440;
  const scale = Math.min(drawAreaW / Math.max(120, W), drawAreaH / Math.max(120, L));
  const cx = 390;
  const cy = hasDrillTable ? 485 : 535;

  const toSvgX = (localX: number) => cx + localX * scale;
  const toSvgY = (localY: number) => cy - localY * scale;

  const leftSvg = toSvgX(-W / 2);
  const rightSvg = toSvgX(W / 2);
  const topSvg = toSvgY(L / 2);
  const bottomSvg = toSvgY(-L / 2);

  const edgeCodes: Record<EdgeSide, string> = {
    top: bandLabel(recipe.edge_banding.codes?.top, recipe.edge_banding.top),
    bottom: bandLabel(recipe.edge_banding.codes?.bottom, recipe.edge_banding.bottom),
    left: bandLabel(recipe.edge_banding.codes?.left, recipe.edge_banding.left),
    right: bandLabel(recipe.edge_banding.codes?.right, recipe.edge_banding.right),
  };

  // Analyze segmented notches on right/left edges (like P.2, P.7, P.10)
  const rightNotches = recipe.features
    .filter((f) => f.feature_code === 'EDGE_NOTCH_RECT' && f.target.edge === 'right')
    .sort((a, b) => (a.params.offset_start ?? 0) - (b.params.offset_start ?? 0));
  const leftNotches = recipe.features
    .filter((f) => f.feature_code === 'EDGE_NOTCH_RECT' && f.target.edge === 'left')
    .sort((a, b) => (a.params.offset_start ?? 0) - (b.params.offset_start ?? 0));

  const buildVerticalChain = (
    notches: typeof rightNotches,
    totalLen: number,
  ): Array<{ y0: number; y1: number; len: number; isSlot: boolean; cutBand?: EdgeBandCode }> => {
    if (notches.length === 0) return [];
    const segs: Array<{
      y0: number;
      y1: number;
      len: number;
      isSlot: boolean;
      cutBand?: EdgeBandCode;
    }> = [];
    let cur = 0;
    for (const n of notches) {
      const s = Math.max(0, n.params.offset_start ?? 0);
      const span = Math.max(1, n.params.slot_span ?? 61);
      const e = Math.min(totalLen, s + span);
      if (s > cur + 0.5) {
        segs.push({ y0: cur, y1: s, len: Math.round(s - cur), isSlot: false });
      }
      segs.push({
        y0: s,
        y1: e,
        len: Math.round(e - s),
        isSlot: true,
        cutBand: n.cut_banding ?? 'none',
      });
      cur = e;
    }
    if (cur < totalLen - 0.5) {
      segs.push({ y0: cur, y1: totalLen, len: Math.round(totalLen - cur), isSlot: false });
    }
    return segs;
  };

  const rightChain = buildVerticalChain(rightNotches, L);
  const leftChain = buildVerticalChain(leftNotches, L);

  return (
    <div className="shop-drawing-sheet bg-white text-slate-950 shadow-2xl rounded-sm w-full max-w-[820px]">
      <svg
        ref={svgRef}
        viewBox="0 0 800 1040"
        className="w-full h-auto block"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x={0} y={0} width={800} height={1040} fill="#ffffff" />

        {/* Standard Double Outer CAD Frame (matching attached 11-page PDF) */}
        <rect x={16} y={12} width={768} height={1016} fill="none" stroke="#111827" strokeWidth={1.2} />
        <rect x={24} y={20} width={752} height={1000} fill="none" stroke="#111827" strokeWidth={0.8} />
        <line x1={24} y1={165} x2={776} y2={165} stroke="#111827" strokeWidth={0.9} />
        <line x1={400} y1={20} x2={400} y2={165} stroke="#111827" strokeWidth={0.9} />

        {/* Title Block */}
        <text x={44} y={68} fontSize={28} fontWeight="bold" fill="#111827">
          {recipe.drawing_ref ?? `如圖 (${recipe.part_id})`} 平面圖
        </text>
        <text x={44} y={108} fontSize={19} fill="#111827">
          加工樣式：
        </text>
        <text x={44} y={140} fontSize={15} fill="#111827">
          {summarizeMachiningStyle(recipe, holes.length)}
        </text>

        {/* Right Header Info */}
        <text x={420} y={52} fontSize={14} fill="#334155">
          板件名稱：{recipe.part_name} ({recipe.part_role === 'outsourced' ? '外購訂製品' : '廠內加工'})
        </text>
        <text x={420} y={76} fontSize={14} fill="#334155">
          板材花色：{recipe.material_code} · 厚度：{T} mm
        </text>
        <text x={420} y={100} fontSize={14} fill="#334155">
          完成尺寸：{L} × {W} × {T} mm
        </text>
        <text x={420} y={124} fontSize={13} fill="#0f172a">
          鑽孔：{holes.length > 0 ? `是 (${holes.length}孔)` : '否'} · 洗溝：{recipe.groove_code ?? '無'}
        </text>
        {recipe.edge_banding.post_milling_banding && (
          <text x={420} y={148} fontSize={13} fontWeight="bold" fill="#b91c1c">
            ★ 製程注意：造型後封{recipe.edge_banding.codes?.bottom === 'A' ? 'A' : 'P'}（先銑型再手工封邊）
          </text>
        )}

          {/* Full Wrap Notice (▲ 請全包，謝謝。 as on Pages 8 & 11) */}
          {recipe.full_wrap_notice && (
            <text x={68} y={205} fontSize={16} fontWeight="bold" fill="#111827">
              ▲ 請全包，謝謝。
            </text>
          )}

          {/* ================================================================ */}
          {/* CASE A: Curved Wall Panel Cross-Section (如圖5 圓弧壁板)          */}
          {/* ================================================================ */}
          {recipe.base_shape === 'curved_wall' ? (
            <g>
              {(() => {
                const sp = recipe.curved_wall_spec ?? {
                  wing_a: 150,
                  wing_b: 306,
                  outer_radius: 100,
                };
                const rOut = sp.outer_radius;
                const rIn = rOut - T;
                const sA = Math.max(10, sp.wing_a - rOut);
                const sB = Math.max(10, sp.wing_b - rOut);
                const k = 1.15;
                const ox = 280;
                const oy = 620;
                // Origin (ox, oy) is center of R100/R82 arc; B goes upward, A goes rightward
                const dPath = [
                  `M ${ox - rOut * k} ${oy - sB * k}`,
                  `L ${ox - rOut * k} ${oy}`,
                  `A ${rOut * k} ${rOut * k} 0 0 0 ${ox} ${oy + rOut * k}`,
                  `L ${ox + sA * k} ${oy + rOut * k}`,
                  `L ${ox + sA * k} ${oy + rIn * k}`,
                  `L ${ox} ${oy + rIn * k}`,
                  `A ${rIn * k} ${rIn * k} 0 0 1 ${ox - rIn * k} ${oy}`,
                  `L ${ox - rIn * k} ${oy - sB * k}`,
                  'Z',
                ].join(' ');

                return (
                  <>
                    <text x={80} y={230} fontSize={16} fill="#111827">板色：{recipe.material_code}。</text>
                    <text x={80} y={258} fontSize={16} fill="#111827">門高：{L}。</text>
                    <text x={80} y={286} fontSize={16} fill="#111827">單位：mm。</text>
                    <text x={80} y={314} fontSize={16} fill="#111827">數量：1片。</text>
                    <text x={80} y={342} fontSize={16} fill="#111827">
                      備註：{recipe.remarks?.manual_override_remark || recipe.remarks?.auto_remark || '。'}
                    </text>

                    <path d={dPath} fill="none" stroke="#111827" strokeWidth={1.6} />

                    <DimLine
                      x1={ox - rOut * k - 32}
                      y1={oy - sB * k}
                      x2={ox - rOut * k - 32}
                      y2={oy}
                      label={String(sB)}
                      offsetText={-14}
                      verticalText
                    />
                    <DimLine
                      x1={ox + sA * k + 45}
                      y1={oy - sB * k}
                      x2={ox + sA * k + 45}
                      y2={oy + rIn * k}
                      label={String(sp.wing_b - T)}
                      offsetText={14}
                      verticalText
                    />
                    <DimLine
                      x1={ox + sA * k + 82}
                      y1={oy - sB * k}
                      x2={ox + sA * k + 82}
                      y2={oy + rOut * k}
                      label={String(sp.wing_b)}
                      offsetText={14}
                      verticalText
                    />
                    <DimLine
                      x1={ox - rOut * k}
                      y1={oy + rOut * k + 48}
                      x2={ox + sA * k}
                      y2={oy + rOut * k + 48}
                      label={String(sp.wing_a)}
                      offsetText={16}
                    />
                    <text x={ox - rOut * k} y={oy - sB * k - 16} fontSize={16}>
                      {T}
                    </text>
                    <line
                      x1={ox + 28}
                      y1={oy - 28}
                      x2={ox - rOut * k * 0.707 - 36}
                      y2={oy + rOut * k * 0.707 + 36}
                      stroke="#111827"
                      strokeWidth={0.9}
                    />
                    <text x={ox - 95} y={oy + 102} fontSize={17} transform={`rotate(-45 ${ox - 95} ${oy + 102})`}>
                      R{rOut}
                    </text>
                    <text x={ox - 20} y={oy + 22} fontSize={17} transform={`rotate(-45 ${ox - 20} ${oy + 22})`}>
                      R{rIn}
                    </text>
                    <text x={ox - 10} y={oy + rOut * k + 82} fontSize={17}>
                      前
                    </text>
                  </>
                );
              })()}
            </g>
          ) : (
            /* ================================================================ */
            /* CASE B: Standard 2D Plan Drawing (Pages 1~4, 6~11)               */
            /* ================================================================ */
            <g>
              {/* Transformed Clipper2 2D Contour + Inner Cutouts */}
              <g transform={`translate(${cx}, ${cy}) scale(${scale})`}>
                {svgPaths.map((d, i) => (
                  <path
                    key={i}
                    d={d}
                    fill="none"
                    stroke="#111827"
                    strokeWidth={1.6 / scale}
                    fillRule="evenodd"
                  />
                ))}
              </g>

              {/* Dashed Linear Grooves & Full Bevel Lines (Pages 8 & 11) */}
              {recipe.features.map((f) => {
                if (f.feature_code === 'FACE_GROOVE_LINEAR') {
                  const edge = f.target.edge ?? 'bottom';
                  const gw = f.params.groove_width ?? 11;
                  const gd = f.params.groove_depth ?? 11;
                  const off = f.params.offset_from_edge ?? 15;
                  const mEnds = f.params.margin_ends ?? 0;
                  const mStart = f.params.margin_start ?? mEnds;
                  const mEnd = f.params.margin_end ?? mEnds;
                  const groovePrefix = f.id.startsWith('auto-back-groove') ? '自動背溝' : '洗燈溝';
                  if (edge === 'bottom' || edge === 'top') {
                    const yBase = edge === 'bottom' ? -L / 2 + off : L / 2 - off - gw;
                    const y0 = toSvgY(yBase + gw);
                    const y1 = toSvgY(yBase);
                    const x0 = toSvgX(-W / 2 + mStart);
                    const x1 = toSvgX(W / 2 - mEnd);
                    return (
                      <g key={f.id}>
                        <rect
                          x={x0}
                          y={y0}
                          width={Math.max(4, x1 - x0)}
                          height={Math.max(2, y1 - y0)}
                          fill="rgba(217,119,6,0.12)"
                          stroke="#b45309"
                          strokeWidth={1}
                          strokeDasharray="6 4"
                        />
                        <line x1={(x0 + x1) / 2} y1={y0} x2={(x0 + x1) / 2 - 30} y2={y0 - 28} stroke="#111827" strokeWidth={0.8} />
                        <text x={(x0 + x1) / 2 - 34} y={y0 - 32} textAnchor="end" fontSize={12} fill="#111827">
                          {groovePrefix}W{gw}D{gd} 離邊{off}
                        </text>
                      </g>
                    );
                  }
                  const xBase = edge === 'left' ? -W / 2 + off : W / 2 - off - gw;
                  const x0 = toSvgX(xBase);
                  const x1 = toSvgX(xBase + gw);
                  const y0 = toSvgY(L / 2 - mEnd);
                  const y1 = toSvgY(-L / 2 + mStart);
                  return (
                    <g key={f.id}>
                      <rect
                        x={x0}
                        y={y0}
                        width={Math.max(2, x1 - x0)}
                        height={Math.max(4, y1 - y0)}
                        fill="rgba(217,119,6,0.12)"
                        stroke="#b45309"
                        strokeWidth={1}
                        strokeDasharray="6 4"
                      />
                      <text
                        x={(x0 + x1) / 2 - 6}
                        y={(y0 + y1) / 2}
                        textAnchor="middle"
                        fontSize={11}
                        fill="#111827"
                        transform={`rotate(-90 ${(x0 + x1) / 2 - 6} ${(y0 + y1) / 2})`}
                      >
                        {groovePrefix}W{gw}D{gd} 離邊{off}
                      </text>
                    </g>
                  );
                }
                if (
                  f.feature_code === 'EDGE_CHAMFER_FULL' ||
                  f.feature_code === 'EDGE_BEVEL_45' ||
                  f.feature_code === 'EDGE_J_HANDLE_FULL'
                ) {
                  const edge = f.target.edge ?? 'bottom';
                  const d =
                    f.feature_code === 'EDGE_BEVEL_45'
                      ? f.params.depth ?? 14
                      : f.feature_code === 'EDGE_J_HANDLE_FULL'
                        ? 18
                        : T - (f.params.lip ?? 2);
                  const lbl =
                    f.feature_code === 'EDGE_BEVEL_45'
                      ? '45°斜把手'
                      : f.feature_code === 'EDGE_J_HANDLE_FULL'
                        ? 'J型把手'
                        : '全斜角';
                  if (edge === 'bottom') {
                    const yLine = toSvgY(-L / 2 + d);
                    return (
                      <g key={f.id}>
                        <line x1={leftSvg} y1={yLine} x2={rightSvg} y2={yLine} stroke="#b45309" strokeWidth={1} strokeDasharray="8 5" />
                        <text x={cx} y={yLine - 5} textAnchor="middle" fontSize={10} fill="#b45309">{lbl}</text>
                      </g>
                    );
                  }
                  if (edge === 'top') {
                    const yLine = toSvgY(L / 2 - d);
                    return (
                      <g key={f.id}>
                        <line x1={leftSvg} y1={yLine} x2={rightSvg} y2={yLine} stroke="#b45309" strokeWidth={1} strokeDasharray="8 5" />
                        <text x={cx} y={yLine + 12} textAnchor="middle" fontSize={10} fill="#b45309">{lbl}</text>
                      </g>
                    );
                  }
                  if (edge === 'left') {
                    const xLine = toSvgX(-W / 2 + d);
                    return (
                      <g key={f.id}>
                        <line x1={xLine} y1={topSvg} x2={xLine} y2={bottomSvg} stroke="#b45309" strokeWidth={1} strokeDasharray="8 5" />
                        <text x={xLine + 6} y={cy - 20} fontSize={10} fill="#b45309">{lbl}</text>
                      </g>
                    );
                  }
                  if (edge === 'right') {
                    const xLine = toSvgX(W / 2 - d);
                    return (
                      <g key={f.id}>
                        <line x1={xLine} y1={topSvg} x2={xLine} y2={bottomSvg} stroke="#b45309" strokeWidth={1} strokeDasharray="8 5" />
                        <text x={xLine - 6} y={cy - 20} textAnchor="end" fontSize={10} fill="#b45309">{lbl}</text>
                      </g>
                    );
                  }
                }
                return null;
              })}

              {/* Back Groove / Drawer Bottom Groove (recipe.groove_code) */}
              {(recipe.groove_code === '8' || recipe.groove_code === '108') &&
                (() => {
                  const gs = resolvePanelGrooveSpec(recipe);
                  const gw = gs.groove_width;
                  const off = gs.offset_from_edge;
                  const label =
                    recipe.groove_code === '8'
                      ? `8mm背溝 (離邊${off}·W${gw}D${gs.groove_depth})`
                      : `108抽底槽 (離邊${off}·W${gw}D${gs.groove_depth})`;
                  if (gs.edge === 'left' || gs.edge === 'right') {
                    const gx0 =
                      gs.edge === 'right' ? toSvgX(W / 2 - off - gw) : toSvgX(-W / 2 + off);
                    const gx1 =
                      gs.edge === 'right' ? toSvgX(W / 2 - off) : toSvgX(-W / 2 + off + gw);
                    return (
                      <g>
                        <rect
                          x={gx0}
                          y={topSvg}
                          width={Math.max(2, gx1 - gx0)}
                          height={Math.max(4, bottomSvg - topSvg)}
                          fill="rgba(15,118,110,0.08)"
                          stroke="#0f766e"
                          strokeWidth={0.9}
                          strokeDasharray="5 3"
                        />
                        <text
                          x={(gx0 + gx1) / 2}
                          y={cy}
                          textAnchor="middle"
                          fontSize={10}
                          fill="#0f766e"
                          transform={`rotate(-90 ${(gx0 + gx1) / 2} ${cy})`}
                        >
                          {label}
                        </text>
                      </g>
                    );
                  }
                  const gyTop =
                    gs.edge === 'top' ? toSvgY(L / 2 - off) : toSvgY(-L / 2 + off + gw);
                  const gyBot =
                    gs.edge === 'top' ? toSvgY(L / 2 - off - gw) : toSvgY(-L / 2 + off);
                  return (
                    <g>
                      <rect
                        x={leftSvg}
                        y={gyTop}
                        width={Math.max(4, rightSvg - leftSvg)}
                        height={Math.max(2, gyBot - gyTop)}
                        fill="rgba(15,118,110,0.08)"
                        stroke="#0f766e"
                        strokeWidth={0.9}
                        strokeDasharray="5 3"
                      />
                      <text x={cx} y={gyBot + 11} textAnchor="middle" fontSize={10} fill="#0f766e">
                        {label}
                      </text>
                    </g>
                  );
                })()}

              {/* Expanded Hardware Drill Holes (Face Holes + Edge Bore Paths) */}
              {holes.map((h) => {
                const hx = toSvgX(-W / 2 + h.x);
                const hy = toSvgY(-L / 2 + h.y);
                if (h.surface === 'front' || h.surface === 'back') {
                  const isFront = h.surface === 'front';
                  const rSvg = Math.max(2.6, (h.diameter / 2) * scale);
                  const strokeCol = isFront ? '#0284c7' : '#7c3aed';
                  const cross = Math.max(4, rSvg + 2);
                  return (
                    <g key={h.id}>
                      <circle
                        cx={hx}
                        cy={hy}
                        r={rSvg}
                        fill={isFront ? 'rgba(2,132,199,0.1)' : 'rgba(124,58,237,0.08)'}
                        stroke={strokeCol}
                        strokeWidth={1.1}
                        strokeDasharray={isFront ? undefined : '3 2'}
                      />
                      <line x1={hx - cross} y1={hy} x2={hx + cross} y2={hy} stroke={strokeCol} strokeWidth={0.6} />
                      <line x1={hx} y1={hy - cross} x2={hx} y2={hy + cross} stroke={strokeCol} strokeWidth={0.6} />
                      {h.diameter >= 15 && (
                        <text x={hx} y={hy - rSvg - 3} textAnchor="middle" fontSize={9} fill={strokeCol}>
                          Ø{h.diameter}
                        </text>
                      )}
                    </g>
                  );
                }

                // Edge bore holes (left / right / top / bottom)
                const boreLen = Math.min(42, h.depth) * scale;
                const boreW = Math.max(3, h.diameter * scale);
                if (h.surface === 'left') {
                  return (
                    <rect
                      key={h.id}
                      x={leftSvg}
                      y={hy - boreW / 2}
                      width={boreLen}
                      height={boreW}
                      fill="rgba(217,119,6,0.14)"
                      stroke="#d97706"
                      strokeWidth={0.9}
                      strokeDasharray="3 2"
                    />
                  );
                }
                if (h.surface === 'right') {
                  return (
                    <rect
                      key={h.id}
                      x={rightSvg - boreLen}
                      y={hy - boreW / 2}
                      width={boreLen}
                      height={boreW}
                      fill="rgba(217,119,6,0.14)"
                      stroke="#d97706"
                      strokeWidth={0.9}
                      strokeDasharray="3 2"
                    />
                  );
                }
                if (h.surface === 'top') {
                  return (
                    <rect
                      key={h.id}
                      x={hx - boreW / 2}
                      y={topSvg}
                      width={boreW}
                      height={boreLen}
                      fill="rgba(217,119,6,0.14)"
                      stroke="#d97706"
                      strokeWidth={0.9}
                      strokeDasharray="3 2"
                    />
                  );
                }
                return (
                  <rect
                    key={h.id}
                    x={hx - boreW / 2}
                    y={bottomSvg - boreLen}
                    width={boreW}
                    height={boreLen}
                    fill="rgba(217,119,6,0.14)"
                    stroke="#d97706"
                    strokeWidth={0.9}
                    strokeDasharray="3 2"
                  />
                );
              })}

              {/* 3-Line Wood Grain Symbol (≡ or |||) */}
              {recipe.grain !== 'none' && (
                <g stroke="#111827" strokeWidth={1}>
                  {recipe.grain === 'horizontal' ? (
                    <>
                      <line x1={cx - 26} y1={cy - 7} x2={cx + 26} y2={cy - 7} />
                      <line x1={cx - 26} y1={cy} x2={cx + 26} y2={cy} />
                      <line x1={cx - 26} y1={cy + 7} x2={cx + 26} y2={cy + 7} />
                    </>
                  ) : (
                    <>
                      <line x1={cx - 7} y1={cy - 26} x2={cx - 7} y2={cy + 26} />
                      <line x1={cx} y1={cy - 26} x2={cx} y2={cy + 26} />
                      <line x1={cx + 7} y1={cy - 26} x2={cx + 7} y2={cy + 26} />
                    </>
                  )}
                </g>
              )}

              {/* Orientation Labels inside Panel (inset cleanly away from edge-banding labels) */}
              <text x={cx} y={bottomSvg - 32} textAnchor="middle" fontSize={12} fill="#334155">前</text>
              <text x={cx} y={topSvg + 36} textAnchor="middle" fontSize={12} fill="#334155">後/上</text>
              <text x={leftSvg + 42} y={cy} textAnchor="middle" fontSize={12} fill="#334155">左</text>
              <text x={rightSvg - 42} y={cy} textAnchor="middle" fontSize={12} fill="#334155">右</text>

              {/* Edge Banding Labels (segmented if slots exist) */}
              <text x={cx} y={topSvg + 4} textAnchor="middle" fontSize={10} fill="#111827">{edgeCodes.top}</text>
              <text x={cx} y={bottomSvg + 4} textAnchor="middle" fontSize={10} fill="#111827">{edgeCodes.bottom}</text>

              {leftChain.length === 0 ? (
                <text x={leftSvg} y={cy - 16} textAnchor="middle" fontSize={10} fill="#111827">{edgeCodes.left}</text>
              ) : (
                leftChain.map((seg, idx) => {
                  const midY = toSvgY(-L / 2 + (seg.y0 + seg.y1) / 2);
                  const lbl = seg.isSlot ? bandLabel(seg.cutBand, 0) : edgeCodes.left;
                  return (
                    <text key={idx} x={leftSvg + (seg.isSlot ? 16 : 0)} y={midY} textAnchor="middle" fontSize={10} fill={seg.isSlot ? '#b91c1c' : '#111827'}>
                      {lbl}
                    </text>
                  );
                })
              )}

              {rightChain.length === 0 ? (
                <text x={rightSvg} y={cy - 16} textAnchor="middle" fontSize={10} fill="#111827">{edgeCodes.right}</text>
              ) : (
                rightChain.map((seg, idx) => {
                  const midY = toSvgY(-L / 2 + (seg.y0 + seg.y1) / 2);
                  const lbl = seg.isSlot ? bandLabel(seg.cutBand, 0) : edgeCodes.right;
                  return (
                    <text key={idx} x={rightSvg - (seg.isSlot ? 16 : 0)} y={midY} textAnchor="middle" fontSize={10} fill={seg.isSlot ? '#b91c1c' : '#111827'}>
                      {lbl}
                    </text>
                  );
                })
              )}

              {/* Overall Outer Dimension Lines */}
              <DimLine x1={leftSvg} y1={bottomSvg + 48} x2={rightSvg} y2={bottomSvg + 48} label={String(Math.round(W * 10) / 10)} offsetText={16} />
              <DimLine x1={leftSvg - 48} y1={bottomSvg} x2={leftSvg - 48} y2={topSvg} label={String(Math.round(L * 10) / 10)} offsetText={-16} verticalText />

              {/* Segmented Slot Dimension Chain on Right or Left Edge (matching P.2, P.7, P.10) */}
              {rightChain.length > 0 && (
                <g>
                  {rightChain.map((seg, idx) => (
                    <DimLine
                      key={idx}
                      x1={rightSvg + 46}
                      y1={toSvgY(-L / 2 + seg.y0)}
                      x2={rightSvg + 46}
                      y2={toSvgY(-L / 2 + seg.y1)}
                      label={String(seg.len)}
                      offsetText={15}
                      verticalText
                    />
                  ))}
                  <DimLine
                    x1={leftSvg}
                    y1={topSvg - 36}
                    x2={toSvgX(W / 2 - (rightNotches[0].params.depth ?? 19))}
                    y2={topSvg - 36}
                    label={String(W - (rightNotches[0].params.depth ?? 19))}
                    offsetText={-12}
                  />
                  <DimLine
                    x1={toSvgX(W / 2 - (rightNotches[0].params.depth ?? 19))}
                    y1={topSvg - 36}
                    x2={rightSvg}
                    y2={topSvg - 36}
                    label={String(rightNotches[0].params.depth ?? 19)}
                    offsetText={-12}
                  />
                </g>
              )}

              {leftChain.length > 0 && (
                <g>
                  {leftChain.map((seg, idx) => (
                    <DimLine
                      key={idx}
                      x1={leftSvg - 84}
                      y1={toSvgY(-L / 2 + seg.y0)}
                      x2={leftSvg - 84}
                      y2={toSvgY(-L / 2 + seg.y1)}
                      label={String(seg.len)}
                      offsetText={-15}
                      verticalText
                    />
                  ))}
                  <DimLine
                    x1={leftSvg}
                    y1={topSvg - 36}
                    x2={toSvgX(-W / 2 + (leftNotches[0].params.depth ?? 19))}
                    y2={topSvg - 36}
                    label={String(leftNotches[0].params.depth ?? 19)}
                    offsetText={-12}
                  />
                  <DimLine
                    x1={toSvgX(-W / 2 + (leftNotches[0].params.depth ?? 19))}
                    y1={topSvg - 36}
                    x2={rightSvg}
                    y2={topSvg - 36}
                    label={String(W - (leftNotches[0].params.depth ?? 19))}
                    offsetText={-12}
                  />
                </g>
              )}

              {/* Feature-Specific Annotations (L-Notch sharp corner, Corner R82/R100, Tangent Step R950.46, Inner Hole 4-Margins) */}
              {recipe.features.map((f) => {
                if (f.feature_code === 'CORNER_NOTCH_RECT' && f.target.corner) {
                  const nw = f.params.w ?? 200;
                  const nh = f.params.h ?? 40;
                  const isRight = f.target.corner.includes('right');
                  const isTop = f.target.corner.includes('top');
                  const ix = toSvgX(isRight ? W / 2 - nw : -W / 2 + nw);
                  const iy = toSvgY(isTop ? L / 2 - nh : -L / 2 + nh);
                  return (
                    <g key={f.id}>
                      {isTop && isRight && (
                        <>
                          <DimLine x1={leftSvg} y1={topSvg - 36} x2={ix} y2={topSvg - 36} label={String(W - nw)} offsetText={-12} />
                          <DimLine x1={ix} y1={topSvg - 36} x2={rightSvg} y2={topSvg - 36} label={String(nw)} offsetText={-12} />
                          <DimLine x1={rightSvg + 42} y1={iy} x2={rightSvg + 42} y2={topSvg} label={String(nh)} offsetText={14} verticalText />
                          <DimLine x1={rightSvg + 42} y1={bottomSvg} x2={rightSvg + 42} y2={iy} label={String(L - nh)} offsetText={14} verticalText />
                        </>
                      )}
                      {isTop && !isRight && (
                        <>
                          <DimLine x1={leftSvg} y1={topSvg - 36} x2={ix} y2={topSvg - 36} label={String(nw)} offsetText={-12} />
                          <DimLine x1={ix} y1={topSvg - 36} x2={rightSvg} y2={topSvg - 36} label={String(W - nw)} offsetText={-12} />
                          <DimLine x1={leftSvg - 84} y1={iy} x2={leftSvg - 84} y2={topSvg} label={String(nh)} offsetText={-14} verticalText />
                        </>
                      )}
                      {!isTop && isRight && (
                        <>
                          <DimLine x1={ix} y1={bottomSvg + 24} x2={rightSvg} y2={bottomSvg + 24} label={String(nw)} offsetText={12} />
                          <DimLine x1={rightSvg + 42} y1={bottomSvg} x2={rightSvg + 42} y2={iy} label={String(nh)} offsetText={14} verticalText />
                        </>
                      )}
                      {!isTop && !isRight && (
                        <>
                          <DimLine x1={leftSvg} y1={bottomSvg + 24} x2={ix} y2={bottomSvg + 24} label={String(nw)} offsetText={12} />
                          <DimLine x1={leftSvg - 84} y1={bottomSvg} x2={leftSvg - 84} y2={iy} label={String(nh)} offsetText={-14} verticalText />
                        </>
                      )}
                      <text x={(ix + (isRight ? rightSvg : leftSvg)) / 2} y={iy + 4} textAnchor="middle" fontSize={10} fill="#111827">
                        {bandLabel(f.cut_banding ?? 'P', 1)}
                      </text>
                      {f.sharp_inner_corner && (
                        <g>
                          <circle cx={ix} cy={iy} r={12} fill="none" stroke="#111827" strokeWidth={0.8} strokeDasharray="4 3" />
                          <text x={ix + (isRight ? 18 : -18)} y={iy - 12} textAnchor="middle" fontSize={13} fontWeight="bold" fill="#111827">
                            直角
                          </text>
                        </g>
                      )}
                    </g>
                  );
                }

                if (f.feature_code === 'CORNER_RADIUS' && f.target.corner) {
                  const r = f.params.radius ?? 82;
                  const isRight = f.target.corner.includes('right');
                  const isTop = f.target.corner.includes('top');
                  const cxCorner = toSvgX(isRight ? W / 2 - r : -W / 2 + r);
                  const cyCorner = toSvgY(isTop ? L / 2 - r : -L / 2 + r);
                  const dirX = isRight ? 1 : -1;
                  const dirY = isTop ? -1 : 1;
                  return (
                    <g key={f.id}>
                      <line
                        x1={cxCorner}
                        y1={cyCorner}
                        x2={cxCorner + dirX * (r * scale + 34)}
                        y2={cyCorner + dirY * (r * scale + 34)}
                        stroke="#111827"
                        strokeWidth={0.9}
                      />
                      <text
                        x={cxCorner + dirX * (r * scale + 46)}
                        y={cyCorner + dirY * (r * scale + 46)}
                        textAnchor="middle"
                        fontSize={16}
                        fontWeight="bold"
                        fill="#111827"
                      >
                        R{r}
                      </text>
                    </g>
                  );
                }

                if (f.feature_code === 'EDGE_STEP_TANGENT_R') {
                  const leftSpan = f.params.left_span ?? 918;
                  const transSpan = f.params.trans_span ?? 358;
                  const stepD = f.params.step_depth ?? 70;
                  const R = computeStepTangentRadiusMm(transSpan, stepD);
                  const rightSpan = Math.max(0, W - leftSpan - transSpan);
                  const x1 = toSvgX(-W / 2 + leftSpan);
                  const x2 = toSvgX(-W / 2 + leftSpan + transSpan);
                  const yStep = toSvgY(-L / 2 + stepD);
                  return (
                    <g key={f.id}>
                      <DimLine x1={leftSvg} y1={bottomSvg + 22} x2={x1} y2={bottomSvg + 22} label={String(leftSpan)} offsetText={12} />
                      <DimLine x1={x1} y1={bottomSvg + 22} x2={x2} y2={bottomSvg + 22} label={String(transSpan)} offsetText={12} />
                      <DimLine x1={x2} y1={bottomSvg + 22} x2={rightSvg} y2={bottomSvg + 22} label={String(Math.round(rightSpan))} offsetText={12} />
                      <DimLine x1={rightSvg + 38} y1={yStep} x2={rightSvg + 38} y2={topSvg} label={String(L - stepD)} offsetText={14} verticalText />
                      <circle cx={x1} cy={bottomSvg} r={7} fill="none" stroke="#111827" strokeDasharray="3 2" />
                      <text x={x1 - 12} y={bottomSvg - 8} textAnchor="end" fontSize={11} fill="#111827">刀路路徑順R</text>
                      <line x1={(x1 + x2) / 2} y1={(bottomSvg + yStep) / 2} x2={(x1 + x2) / 2 + 24} y2={bottomSvg + 110} stroke="#111827" strokeWidth={0.9} />
                      <text x={(x1 + x2) / 2 + 28} y={bottomSvg + 105} fontSize={14} fontWeight="bold" fill="#111827">
                        R{R.toFixed(2)}
                      </text>
                    </g>
                  );
                }

                if (f.feature_code === 'HOLE_RECT') {
                  const b = resolveRectHoleBounds(recipe, f);
                  const hx0 = toSvgX(-W / 2 + b.marginLeft);
                  const hx1 = toSvgX(-W / 2 + b.marginLeft + b.w);
                  const hy0 = toSvgY(-L / 2 + b.marginBottom + b.h);
                  const hy1 = toSvgY(-L / 2 + b.marginBottom);
                  const cutLbl = bandLabel(f.cut_banding ?? 'P', 1);
                  return (
                    <g key={f.id}>
                      <DimLine x1={leftSvg} y1={topSvg - 32} x2={hx0} y2={topSvg - 32} label={String(Math.round(b.marginLeft))} offsetText={-12} />
                      <DimLine x1={hx0} y1={topSvg - 32} x2={hx1} y2={topSvg - 32} label={String(Math.round(b.w))} offsetText={-12} />
                      <DimLine x1={hx1} y1={topSvg - 32} x2={rightSvg} y2={topSvg - 32} label={String(Math.round(b.marginRight))} offsetText={-12} />

                      <DimLine x1={rightSvg + 42} y1={bottomSvg} x2={rightSvg + 42} y2={hy1} label={String(Math.round(b.marginBottom))} offsetText={14} verticalText />
                      <DimLine x1={rightSvg + 42} y1={hy1} x2={rightSvg + 42} y2={hy0} label={String(Math.round(b.h))} offsetText={14} verticalText />
                      <DimLine x1={rightSvg + 42} y1={hy0} x2={rightSvg + 42} y2={topSvg} label={String(Math.round(b.marginTop))} offsetText={14} verticalText />

                      <text x={(hx0 + hx1) / 2} y={hy0 + 4} textAnchor="middle" fontSize={9} fill="#111827">{cutLbl}</text>
                      <text x={(hx0 + hx1) / 2} y={hy1 + 4} textAnchor="middle" fontSize={9} fill="#111827">{cutLbl}</text>
                      <text x={hx0} y={(hy0 + hy1) / 2} textAnchor="middle" fontSize={9} fill="#111827">{cutLbl}</text>
                      <text x={hx1} y={(hy0 + hy1) / 2} textAnchor="middle" fontSize={9} fill="#111827">{cutLbl}</text>
                    </g>
                  );
                }

                if (f.feature_code === 'HOLE_CIRCLE') {
                  const dia = f.params.diameter ?? (f.params.radius !== undefined ? f.params.radius * 2 : 120);
                  const r = dia / 2;
                  const hcx = toSvgX((f.params.cx ?? W / 2) - W / 2);
                  const hcy = toSvgY((f.params.cy ?? L / 2) - L / 2);
                  const rSvg = r * scale;
                  return (
                    <g key={f.id}>
                      <line x1={hcx - rSvg - 6} y1={hcy} x2={hcx + rSvg + 6} y2={hcy} stroke="#111827" strokeWidth={0.7} strokeDasharray="4 2" />
                      <line x1={hcx} y1={hcy - rSvg - 6} x2={hcx} y2={hcy + rSvg + 6} stroke="#111827" strokeWidth={0.7} strokeDasharray="4 2" />
                      <text x={hcx} y={hcy - rSvg - 6} textAnchor="middle" fontSize={12} fontWeight="bold" fill="#111827">
                        Ø{r * 2}
                      </text>
                    </g>
                  );
                }

                return null;
              })}

              {/* Part Name Subtitle Below Drawing */}
              <text x={cx} y={bottomSvg + 80} textAnchor="middle" fontSize={16} fontWeight="bold" fill="#111827">
                {T}mm {recipe.part_name}
              </text>

              {/* Hardware Drilling Summary Table at Bottom of Sheet */}
              {hasDrillTable && (
                <g>
                  <line x1={24} y1={818} x2={776} y2={818} stroke="#111827" strokeWidth={0.9} />
                  <text x={38} y={838} fontSize={12} fontWeight="bold" fill="#111827">
                    五金鑽孔明細（實線藍＝正面 / 虛線紫＝背面 / 虛線橘＝側端孔）
                  </text>
                  <text x={42} y={858} fontSize={10} fontWeight="bold" fill="#334155">組別</text>
                  <text x={240} y={858} fontSize={10} fontWeight="bold" fill="#334155">面別</text>
                  <text x={305} y={858} fontSize={10} fontWeight="bold" fill="#334155">孔徑×深</text>
                  <text x={400} y={858} fontSize={10} fontWeight="bold" fill="#334155">孔數</text>
                  <text x={450} y={858} fontSize={10} fontWeight="bold" fill="#334155">前幾孔座標 (X, Y mm)</text>
                  <line x1={36} y1={864} x2={764} y2={864} stroke="#94a3b8" strokeWidth={0.6} />

                  {holeSummaries.slice(0, 7).map((row, idx) => {
                    const ry = 880 + idx * 18;
                    return (
                      <g key={idx}>
                        <text x={42} y={ry} fontSize={10} fill="#111827">{row.groupLabel.slice(0, 22)}</text>
                        <text x={240} y={ry} fontSize={10} fill="#111827">{row.surface}</text>
                        <text x={305} y={ry} fontSize={10} fill="#0f172a">{row.spec}</text>
                        <text x={405} y={ry} fontSize={10} fill="#111827">{row.count}</text>
                        <text x={450} y={ry} fontSize={9.5} fill="#475569">
                          {row.coords.join('  ')}{row.count > row.coords.length ? ' ...' : ''}
                        </text>
                      </g>
                    );
                  })}
                  {holeSummaries.length > 7 && (
                    <text x={42} y={1008} fontSize={9.5} fill="#64748b">
                      ...另有 {holeSummaries.length - 7} 組鑽孔（請於右側「鑽孔表」檢視完整明細）
                    </text>
                  )}
                </g>
              )}
            </g>
          )}
        </svg>
      </div>
  );
};

export const ShopDrawing2D: React.FC<ShopDrawing2DProps> = ({
  recipe,
  panels,
  onSelectPanel,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const xml = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${recipe.part_id}-${recipe.part_name}-施工平面圖.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full h-full bg-slate-900 overflow-y-auto flex flex-col items-center p-4">
      <div className="no-print w-full max-w-[820px] mb-3 flex items-center justify-between bg-slate-800/90 border border-slate-700 rounded-lg px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-slate-400">選擇預覽板件：</span>
          <select
            value={recipe.part_id}
            onChange={(e) => onSelectPanel(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-slate-100 font-medium"
          >
            {panels.map((p) => (
              <option key={p.recipe.part_id} value={p.recipe.part_id}>
                {p.recipe.part_id} · {p.label} ({p.recipe.dimensions.length}×{p.recipe.dimensions.width}×{p.recipe.dimensions.thickness})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="px-2.5 py-1.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-100 flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" />
            下載 SVG
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold flex items-center gap-1.5 transition"
          >
            <Printer className="w-3.5 h-3.5" />
            列印 / 匯出 PDF 施工圖
          </button>
        </div>
      </div>

      <ShopDrawingSvgSheet recipe={recipe} svgRef={svgRef} />
    </div>
  );
};
