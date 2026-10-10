// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: native image cleanup and captured visual field placement.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { normalizeLang } from '@gladoffice/i18n';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import ImageToolsSignature from '@/web-svelte/ImageToolsSignature.svelte';
import { signatureInkPixels } from '@/app/editor/image-tools-pixels';
import { useDocumentStore } from '@/app/stores/documentStore';
import { readPermissions, isOwnerUnlocked } from '@/engine/pdfium/security';
import {
  placeCapturedVisualSignature,
  type VisualSignatureTarget,
} from '@/app/forms/signature-placement';
import type { ImagePixels } from '@/engine/text/util/imagePixels';
import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { Button, Modal, ModalButtons } from './Modal';
import { Field, TextInput } from './form';

interface SavedSignature {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
}

const KEY = 'otp.signatures';

function loadSaved(): SavedSignature[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedSignature[];
  } catch {
    return [];
  }
}
function makeId(): string {
  return `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function persist(list: SavedSignature[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    /* ignore */
  }
}

async function dataUrlToImage(dataUrl: string): Promise<ImagePixels> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { rgba: new Uint8Array(data.data.buffer), width: canvas.width, height: canvas.height };
}

/** Trim transparent margins and return a PNG data URL. */
function trimCanvas(src: HTMLCanvasElement): string {
  const ctx = src.getContext('2d')!;
  const { data, width, height } = ctx.getImageData(0, 0, src.width, src.height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return '';
  const pad = 6;
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1 + pad * 2;
  out.height = maxY - minY + 1 + pad * 2;
  out
    .getContext('2d')!
    .drawImage(src, minX - pad, minY - pad, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

function imageDataUrl(image: ImagePixels): string {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas
    .getContext('2d')!
    .putImageData(
      new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height),
      0,
      0,
    );
  return canvas.toDataURL('image/png');
}

export function QuickSignDialog({
  onClose,
  target,
}: {
  onClose: () => void;
  target?: VisualSignatureTarget;
}) {
  const { t, i18n } = useTranslation();
  const [owner] = useState(() => useDocumentStore.getState().doc);
  const lifetime = useRef(0);
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const version = ++lifetime.current;
    working.current = false;
    setBusy(false);
    setFailed(false);
    return () => {
      lifetime.current = version + 1;
    };
  }, [target]);
  const close = () => {
    lifetime.current++;
    onClose();
  };
  const isCurrent = (version: number) => {
    if (
      version !== lifetime.current ||
      !owner ||
      owner.isDisposed ||
      useDocumentStore.getState().doc !== owner ||
      (target && target.document !== owner)
    )
      return false;
    const permissions = readPermissions(owner);
    return isOwnerUnlocked(owner) || (permissions.annotate && (!target || permissions.fillForms));
  };
  const [tab, setTab] = useState<'draw' | 'type' | 'image'>('draw');
  const [saved, setSaved] = useState<SavedSignature[]>(loadSaved);
  const [typed, setTyped] = useState('');
  const [color, setColor] = useState('#1a237e');
  const [imageSource, setImageSource] = useState<ImagePixels | null>(null);
  const [cleaned, setCleaned] = useState(false);
  const imageUrl = useMemo(
    () =>
      imageSource ? imageDataUrl(cleaned ? signatureInkPixels(imageSource) : imageSource) : null,
    [imageSource, cleaned],
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    setHasInk(false);
  }, [tab]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * e.currentTarget.width) / r.width,
      y: ((e.clientY - r.top) * e.currentTarget.height) / r.height,
    };
  };

  const current = (): string | null => {
    if (tab === 'draw') return canvasRef.current && hasInk ? trimCanvas(canvasRef.current) : null;
    if (tab === 'type') {
      if (!typed.trim()) return null;
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 300;
      const ctx = c.getContext('2d')!;
      ctx.font =
        'italic 150px "Segoe Script", "Brush Script MT", "Apple Chancery", "URW Chancery L", cursive';
      ctx.fillStyle = color;
      ctx.textBaseline = 'middle';
      ctx.fillText(typed, 30, 150);
      return trimCanvas(c);
    }
    return imageUrl;
  };

  const place = async (dataUrl: string, remember: boolean) => {
    const version = lifetime.current;
    if (working.current || !isCurrent(version)) return;
    working.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const image = await dataUrlToImage(dataUrl);
      if (!isCurrent(version)) return;
      if (target) {
        if (!(await placeCapturedVisualSignature(target, image, () => isCurrent(version)))) {
          if (isCurrent(version)) setFailed(true);
          return;
        }
        // The document pipeline replaces the source on success; lifetime still
        // protects persistence and callbacks if the dialog was dismissed meanwhile.
        if (lifetime.current !== version) return;
      } else {
        useAnnotationStore
          .getState()
          .setStamp({ kind: 'image', image, label: t('quickSign.title') });
        useViewStore.getState().setTool('stamp');
      }
      if (remember) {
        const next = [
          { id: makeId(), dataUrl, width: image.width, height: image.height },
          ...saved.filter((s) => s.dataUrl !== dataUrl),
        ];
        persist(next);
        setSaved(next);
      }
      close();
    } catch {
      if (isCurrent(version)) setFailed(true);
    } finally {
      if (lifetime.current === version) {
        working.current = false;
        setBusy(false);
      }
    }
  };

  const pickImage = async () => {
    const version = lifetime.current;
    if (working.current || !isCurrent(version)) return;
    working.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const file = await pickImageFile();
      if (!file || !isCurrent(version)) return;
      const { decoded } = await decodeImageForEmbed(file);
      if (isCurrent(version)) {
        setImageSource(decoded);
        setCleaned(false);
      }
    } catch {
      if (isCurrent(version)) setFailed(true);
    } finally {
      if (lifetime.current === version) {
        working.current = false;
        setBusy(false);
      }
    }
  };

  const tabBtn = (id: typeof tab, label: string) => (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={clsx(
        'rounded-t px-3 py-1 text-[13px]',
        tab === id
          ? 'border border-b-0 border-slate-300 bg-white font-medium'
          : 'text-slate-600 hover:bg-slate-100',
      )}
      data-testid={`quicksign-tab-${id}`}
    >
      {label}
    </button>
  );

  return (
    <Modal
      open
      onOpenChange={(o) => !o && close()}
      title={t('quickSign.title')}
      description={t(target ? 'quickSign.visualHint' : 'quickSign.hint')}
      width="md"
      testId="quicksign-dialog"
    >
      <div className="flex gap-1 border-b border-slate-300">
        {tabBtn('draw', t('quickSign.draw'))}
        {tabBtn('type', t('quickSign.type'))}
        {tabBtn('image', t('quickSign.image'))}
      </div>
      <div className="mt-3">
        {tab === 'draw' && (
          <div>
            <canvas
              ref={canvasRef}
              width={800}
              height={240}
              data-testid="quicksign-canvas"
              className="pdf-paper h-[150px] w-full touch-none rounded border border-dashed border-slate-400 bg-white"
              onPointerDown={(e) => {
                drawing.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                const ctx = e.currentTarget.getContext('2d')!;
                const p = pos(e);
                ctx.strokeStyle = color;
                ctx.lineWidth = 5;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.beginPath();
                ctx.moveTo(p.x, p.y);
              }}
              onPointerMove={(e) => {
                if (!drawing.current) return;
                const ctx = e.currentTarget.getContext('2d')!;
                const p = pos(e);
                ctx.lineTo(p.x, p.y);
                ctx.stroke();
                setHasInk(true);
              }}
              onPointerUp={() => {
                drawing.current = false;
              }}
            />
            <div className="mt-2 flex items-center gap-3">
              <label className="flex items-center gap-1 text-[12px] text-slate-600">
                {t('dialogs.text.color')}{' '}
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="h-6 w-8"
                />
              </label>
              <Button
                onClick={() => {
                  const c = canvasRef.current;
                  c?.getContext('2d')!.clearRect(0, 0, c.width, c.height);
                  setHasInk(false);
                }}
              >
                {t('quickSign.clear')}
              </Button>
            </div>
          </div>
        )}
        {tab === 'type' && (
          <div className="flex flex-col gap-2">
            <Field label={t('quickSign.typeLabel')}>
              <TextInput
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="Jane Doe"
                data-testid="quicksign-typed"
                autoFocus
              />
            </Field>
            <div
              className="pdf-paper flex h-[90px] items-center rounded border border-dashed border-slate-400 bg-white px-4"
              style={{
                fontFamily: '"Segoe Script", "Brush Script MT", "Apple Chancery", cursive',
                fontStyle: 'italic',
                fontSize: 40,
                color,
              }}
            >
              {typed || <span className="text-base text-slate-300">{t('quickSign.preview')}</span>}
            </div>
            <label className="flex items-center gap-1 text-[12px] text-slate-600">
              {t('dialogs.text.color')}{' '}
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-6 w-8"
              />
            </label>
          </div>
        )}
        {tab === 'image' && (
          <div className="flex flex-col items-start gap-2">
            <Button disabled={busy} onClick={() => void pickImage()}>
              {t('common.browse')}
            </Button>
            {imageSource && (
              <SvelteFeature
                component={ImageToolsSignature}
                props={{
                  source: imageSource,
                  cleaned,
                  onCleanedChange: setCleaned,
                  lang: normalizeLang(i18n.language),
                  labels: {
                    blackAndWhite: t('quickSign.blackAndWhite'),
                    preview: t('quickSign.preview'),
                  },
                }}
              />
            )}
          </div>
        )}
        {saved.length > 0 && (
          <div className="mt-3">
            <div className="mb-1 text-[11px] uppercase tracking-wide text-slate-500">
              {t('quickSign.saved')}
            </div>
            <div className="flex flex-wrap gap-2">
              {saved.map((s) => (
                <div key={s.id} className="group relative">
                  <button
                    type="button"
                    className="pdf-paper h-12 rounded border border-slate-300 bg-white px-2 hover:border-blue-500"
                    onClick={() => void place(s.dataUrl, false)}
                    title={t('quickSign.use')}
                    disabled={busy}
                  >
                    <img src={s.dataUrl} alt="" className="h-full" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('common.remove')}
                    disabled={busy}
                    className="absolute -right-1 -top-1 hidden h-4 w-4 rounded-full bg-slate-700 text-[10px] leading-4 text-white group-hover:block"
                    onClick={() => {
                      const next = saved.filter((x) => x.id !== s.id);
                      persist(next);
                      setSaved(next);
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {failed && <p role="alert">{t('imageTools.unavailable')}</p>}
      <ModalButtons>
        <Button onClick={close}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          testId="quicksign-place"
          disabled={busy || (tab === 'draw' ? !hasInk : tab === 'type' ? !typed.trim() : !imageUrl)}
          onClick={() => {
            const url = current();
            if (url) void place(url, true);
          }}
        >
          {t('quickSign.place')}
        </Button>
      </ModalButtons>
    </Modal>
  );
}
