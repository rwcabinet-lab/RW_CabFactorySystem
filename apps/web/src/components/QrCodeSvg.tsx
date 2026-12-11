import React, { useMemo } from 'react';
import { encodeQrMatrix } from '../core/qrCode';

interface QrCodeSvgProps {
  text: string;
  sizePx?: number;
  className?: string;
  withBorder?: boolean;
}

/**
 * 輸出標準 ISO/IEC 18004 可掃描 QR Code SVG（含 2-module Quiet Zone 靜音區）
 */
export const QrCodeSvg: React.FC<QrCodeSvgProps> = ({
  text,
  sizePx = 66,
  className = '',
  withBorder = false,
}) => {
  const matrix = useMemo(() => encodeQrMatrix(text), [text]);
  const n = matrix.length;
  const quiet = 2;
  const total = n + quiet * 2;

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className={`${withBorder ? 'border border-slate-900' : ''} bg-white ${className}`}
    >
      <rect width={total} height={total} fill="#ffffff" />
      {matrix.map((row, r) =>
        row.map((dark, c) =>
          dark ? (
            <rect
              key={`${r}-${c}`}
              x={c + quiet}
              y={r + quiet}
              width={1}
              height={1}
              fill="#000000"
            />
          ) : null,
        ),
      )}
    </svg>
  );
};
