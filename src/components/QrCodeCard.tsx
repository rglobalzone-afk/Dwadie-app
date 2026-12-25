import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { generateQrMatrix } from '../lib/qrCode.ts';

interface QrCodeCardProps {
  value: string;
  size?: number;
  label?: string;
  fileName?: string;
  showDownload?: boolean;
  darkColor?: string;
}

export function QrCodeCard({
  value,
  size = 156,
  label,
  fileName = 'dwadie-qr.png',
  showDownload = false,
  darkColor = '#07193f',
}: QrCodeCardProps) {
  const matrix = useMemo(() => generateQrMatrix(value), [value]);
  const quiet = 4;
  const viewSize = matrix.size + quiet * 2;

  const pathData = useMemo(() => {
    const parts: string[] = [];
    for (let r = 0; r < matrix.size; r++) {
      for (let c = 0; c < matrix.size; c++) {
        if (matrix.modules[r][c]) {
          parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
        }
      }
    }
    return parts.join('');
  }, [matrix]);

  const handleDownload = () => {
    const canvas = document.createElement('canvas');
    const scale = 12;
    canvas.width = viewSize * scale;
    canvas.height = viewSize * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = darkColor;
    for (let r = 0; r < matrix.size; r++) {
      for (let c = 0; c < matrix.size; c++) {
        if (matrix.modules[r][c]) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }

    const link = document.createElement('a');
    link.download = fileName;
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${viewSize} ${viewSize}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={label || `QR code for ${value}`}
          className="block"
        >
          <rect width={viewSize} height={viewSize} fill="#ffffff" />
          <path d={pathData} fill={darkColor} />
        </svg>
      </div>
      {label && <p className="text-center text-[11px] font-medium text-slate-600">{label}</p>}
      {showDownload && (
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#07193f] hover:bg-slate-50 transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          Download QR
        </button>
      )}
    </div>
  );
}
