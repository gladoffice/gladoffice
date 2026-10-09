import { useEffect, useRef } from 'react';
import type { RenderedBitmap } from '@/engine/pdfium/render';
export function BitmapCanvas({
  bitmap,
  label,
  className = '',
}: {
  bitmap?: RenderedBitmap;
  label: string;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current || !bitmap) return;
    canvas.current.width = bitmap.width;
    canvas.current.height = bitmap.height;
    canvas.current
      .getContext('2d')
      ?.putImageData(new ImageData(bitmap.data, bitmap.width, bitmap.height), 0, 0);
  }, [bitmap]);
  return bitmap ? (
    <canvas ref={canvas} aria-label={label} className={`block h-auto max-w-full ${className}`} />
  ) : (
    <div className="p-3 text-[12px] text-slate-500">{label}</div>
  );
}
