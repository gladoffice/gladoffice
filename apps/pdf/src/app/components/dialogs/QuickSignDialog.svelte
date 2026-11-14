<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { t, lang } from '@/web-svelte/reactive';
  import { normalizeLang } from '@gladoffice/i18n';
  import ImageToolsSignature from '@/web-svelte/ImageToolsSignature.svelte';
  import { signatureInkPixels } from '@/app/editor/image-tools-pixels';
  import { documentStore } from '@/app/stores/documentStore';
  import { readPermissions, isOwnerUnlocked } from '@/engine/pdfium/security';
  import {
    placeCapturedVisualSignature,
    type VisualSignatureTarget,
  } from '@/app/forms/signature-placement';
  import type { ImagePixels } from '@/engine/text/util/imagePixels';
  import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { viewStore } from '@/app/stores/viewStore';
  import Button from './Button.svelte';
  import Modal from './Modal.svelte';
  import { field, input } from './form';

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

  let { onClose, target }: { onClose: () => void; target?: VisualSignatureTarget } = $props();
  const owner = documentStore.getState().doc;
  let lifetime = 0;
  let working = false;
  let busy = $state(false);
  let failed = $state(false);
  $effect(() => {
    void target;
    const version = ++lifetime;
    working = false;
    busy = false;
    failed = false;
    return () => {
      lifetime = version + 1;
    };
  });
  const close = () => {
    lifetime++;
    onClose();
  };
  const isCurrent = (version: number) => {
    if (
      version !== lifetime ||
      !owner ||
      owner.isDisposed ||
      documentStore.getState().doc !== owner ||
      (target && target.document !== owner)
    )
      return false;
    const permissions = readPermissions(owner);
    return isOwnerUnlocked(owner) || (permissions.annotate && (!target || permissions.fillForms));
  };
  let tab = $state<'draw' | 'type' | 'image'>('draw');
  let saved = $state.raw<SavedSignature[]>(loadSaved());
  let typed = $state('');
  let color = $state('#1a237e');
  let imageSource = $state.raw<ImagePixels | null>(null);
  let cleaned = $state(false);
  const imageUrl = $derived(
    imageSource ? imageDataUrl(cleaned ? signatureInkPixels(imageSource) : imageSource) : null,
  );
  let canvas = $state<HTMLCanvasElement>();
  let drawing = false;
  let hasInk = $state(false);
  $effect(() => {
    void tab;
    const c = untrack(() => canvas);
    if (!c) return;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    hasInk = false;
  });
  const pos = (e: PointerEvent & { currentTarget: HTMLCanvasElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * e.currentTarget.width) / r.width,
      y: ((e.clientY - r.top) * e.currentTarget.height) / r.height,
    };
  };

  const current = (): string | null => {
    if (tab === 'draw') return canvas && hasInk ? trimCanvas(canvas) : null;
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
    const version = lifetime;
    if (working || !isCurrent(version)) return;
    working = true;
    busy = true;
    failed = false;
    try {
      const image = await dataUrlToImage(dataUrl);
      if (!isCurrent(version)) return;
      if (target) {
        if (!(await placeCapturedVisualSignature(target, image, () => isCurrent(version)))) {
          if (isCurrent(version)) failed = true;
          return;
        }
        // The document pipeline replaces the source on success; lifetime still
        // protects persistence and callbacks if the dialog was dismissed meanwhile.
        if (lifetime !== version) return;
      } else {
        annotationStore
          .getState()
          .setStamp({ kind: 'image', image, labelKey: 'quickSign.title' });
        viewStore.getState().setTool('stamp');
      }
      if (remember) {
        const next = [
          { id: makeId(), dataUrl, width: image.width, height: image.height },
          ...saved.filter((s) => s.dataUrl !== dataUrl),
        ];
        persist(next);
        saved = next;
      }
      close();
    } catch {
      if (isCurrent(version)) failed = true;
    } finally {
      if (lifetime === version) {
        working = false;
        busy = false;
      }
    }
  };

  const pickImage = async () => {
    const version = lifetime;
    if (working || !isCurrent(version)) return;
    working = true;
    busy = true;
    failed = false;
    try {
      const file = await pickImageFile();
      if (!file || !isCurrent(version)) return;
      const { decoded } = await decodeImageForEmbed(file);
      if (isCurrent(version)) {
        imageSource = decoded;
        cleaned = false;
      }
    } catch {
      if (isCurrent(version)) failed = true;
    } finally {
      if (lifetime === version) {
        working = false;
        busy = false;
      }
    }
  };
</script>

<Modal
  onClose={close}
  title={t('quickSign.title')}
  description={t(target ? 'quickSign.visualHint' : 'quickSign.hint')}
  width="md"
  testId="quicksign-dialog"
>
  <div class="row">
    {#each ['draw', 'type', 'image'] as id}
      <button
        type="button"
        onclick={() => {
          tab = id as typeof tab;
        }}
        class={[
          'button',
          tab === id
            ? 'button-on'
            : 'button-off',
        ]}
        data-testid={`quicksign-tab-${id}`}
      >
        {t(`quickSign.${id}`)}
      </button>
    {/each}
  </div>
  <div class="box">
    {#if tab === 'draw'}
      <div>
        <canvas
          bind:this={canvas}
          width={800}
          height={240}
          data-testid="quicksign-canvas"
          class="pdf-paper paper"
          onpointerdown={(e) => {
            drawing = true;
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
          onpointermove={(e) => {
            if (!drawing) return;
            const ctx = e.currentTarget.getContext('2d')!;
            const p = pos(e);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            hasInk = true;
          }}
          onpointerup={() => {
            drawing = false;
          }}
        ></canvas>
        <div class="box-row">
          <label class="label">
            {t('dialogs.text.color')}
            <input type="color" bind:value={color} class="color-input" />
          </label>
          <Button
            onclick={() => {
              canvas?.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
              hasInk = false;
            }}
          >
            {t('quickSign.clear')}
          </Button>
        </div>
      </div>
    {/if}
    {#if tab === 'type'}
      <div class="column">
        <label class={field}>
          <span class="text">{t('quickSign.typeLabel')} </span>
          <!-- svelte-ignore a11y_autofocus -->
          <input
            class={input}
            bind:value={typed}
            data-testid="quicksign-typed"
            {@attach (element) => element.focus()}
            autofocus
          />
        </label>
        <div
          class="pdf-paper column-paper"
          style:font-family="'Segoe Script', 'Brush Script MT', 'Apple Chancery', cursive"
          style:font-style="italic"
          style:font-size="40px"
          style:color
        >
          {#if typed}{typed}{:else}
            <span class="column-paper-text">
              {t('quickSign.preview')}
            </span>
          {/if}
        </div>
        <label class="label">
          {t('dialogs.text.color')}
          <input type="color" bind:value={color} class="color-input" />
        </label>
      </div>
    {/if}
    {#if tab === 'image'}
      <div class="box-column">
        <Button disabled={busy} onclick={pickImage}>{t('common.browse')}</Button>
        {#if imageSource}
          <ImageToolsSignature
            source={imageSource}
            {cleaned}
            onCleanedChange={(value) => {
              cleaned = value;
            }}
            lang={normalizeLang(lang())}
            labels={{
              blackAndWhite: t('quickSign.blackAndWhite'),
              preview: t('quickSign.preview'),
            }}
          />
        {/if}
      </div>
    {/if}
    {#if saved.length > 0}
      <div class="box">
        <div class="box-box">
          {t('quickSign.saved')}
        </div>
        <div class="row-2">
          {#each saved as s (s.id)}
            <div class="group row-2-box">
              <button
                type="button"
                class="pdf-paper row-2-box-paper"
                onclick={() => void place(s.dataUrl, false)}
                title={t('quickSign.use')}
                disabled={busy}
              >
                <img src={s.dataUrl} alt="" class="image" />
              </button>
              <button
                type="button"
                aria-label={t('common.remove')}
                disabled={busy}
                class="row-2-box-button"
                onclick={() => {
                  const next = saved.filter((x) => x.id !== s.id);
                  persist(next);
                  saved = next;
                }}
              >
                ×
              </button>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
  {#if failed}
    <p role="alert">{t('imageTools.unavailable')}</p>
  {/if}
  <div class="row-3">
    <Button onclick={close}>{t('common.cancel')}</Button>
    <Button
      variant="primary"
      testId="quicksign-place"
      disabled={busy || (tab === 'draw' ? !hasInk : tab === 'type' ? !typed.trim() : !imageUrl)}
      onclick={() => {
        const url = current();
        if (url) void place(url, true);
      }}
    >
      {t('quickSign.place')}
    </Button>
  </div>
</Modal>

<style>
  .row {
    display: flex;
    gap: 0.25rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border-strong);
  }

  .button {
    border-top-left-radius: 0.25rem;
    border-top-right-radius: 0.25rem;
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 13px;
  }

  .button-on {
    border-style: solid;
    border-width: 1px;
    border-bottom-style: solid;
    border-bottom-width: 0;
    border-color: var(--border-strong);
    background-color: var(--surface);
    font-weight: 500;
  }

  .button-off {
    color: var(--text-secondary);
  }

  @media (hover: hover) {
    .button-off:hover {
      background-color: var(--bg-hover-subtle);
    }
  }

  .box {
    margin-top: 0.75rem;
  }

  .paper {
    height: 150px;
    width: 100%;
    touch-action: none;
    border-radius: 0.25rem;
    border-style: dashed;
    border-width: 1px;
    border-color: var(--paper-slate-400);
    background-color: var(--paper-white);
  }

  .box-row {
    margin-top: 0.5rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .color-input {
    height: 1.5rem;
    width: 2rem;
  }

  .column {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .text {
    margin-bottom: 0.25rem;
    display: block;
  }

  .column-paper {
    display: flex;
    min-height: 90px;
    align-items: center;
    border-radius: 0.25rem;
    border-style: dashed;
    border-width: 1px;
    border-color: var(--paper-slate-400);
    background-color: var(--paper-white);
    padding-inline: 1rem;
    overflow-wrap: anywhere;
  }

  .column-paper-text {
    font-size: 1rem;
    line-height: 1.5;
    color: var(--paper-slate-300);
  }

  .box-column {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
  }

  .box-box {
    margin-bottom: 0.25rem;
    font-size: 11px;
    letter-spacing: 0.025em;
    color: var(--text-muted);
    text-transform: uppercase;
  }

  .row-2 {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .row-2-box {
    position: relative;
  }

  .row-2-box-paper {
    height: 3rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--paper-slate-300);
    background-color: var(--paper-white);
    padding-inline: 0.5rem;
  }

  @media (hover: hover) {
    .row-2-box-paper:hover {
      border-color: var(--accent);
    }
  }

  .image {
    height: 100%;
  }

  .row-2-box-button {
    position: absolute;
    top: -0.25rem;
    right: -0.25rem;
    display: none;
    height: 1rem;
    width: 1rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--text);
    font-size: 10px;
    line-height: 1rem;
    color: var(--surface);
  }

  @media (hover: hover) {
    .row-2-box-button:is(:global(:where(.group):hover *)) {
      display: block;
    }
  }

  .row-3 {
    margin-top: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
