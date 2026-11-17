// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ImageTools from '@/web-svelte/ImageTools.svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import type { ImageToolsSession } from '@/app/editor/image-tools-session';
import { cropImagePixels, opacityImagePixels } from '@/app/editor/image-tools-pixels';

const labels = {
  title: 'Crop image',
  cropHint: 'Drag or use arrow keys. Enter applies; Escape cancels.',
  preview: 'Image preview',
  cropSelection: 'Crop selection',
  topLeft: 'Top-left crop handle',
  topRight: 'Top-right crop handle',
  bottomLeft: 'Bottom-left crop handle',
  bottomRight: 'Bottom-right crop handle',
  opacityValue: 'Opacity',
  unavailable: 'Image unavailable',
  apply: 'Apply',
  cancel: 'Cancel',
  close: 'Close',
};
const source = { width: 4, height: 4, rgba: new Uint8Array(64).fill(255) };
const mounted: ReturnType<typeof mount>[] = [];
let draw: ReturnType<typeof vi.fn>;
beforeEach(() => {
  draw = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData: draw,
  } as unknown as CanvasRenderingContext2D);
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
function session(): ImageToolsSession {
  return {
    target: { pageIndex: 0, imageId: 'image' },
    isCurrent: () => true,
    load: vi.fn(async () => source),
    dispose: vi.fn(),
    apply: vi.fn(() => true),
    preview: vi.fn((edit) =>
      edit.kind === 'crop'
        ? cropImagePixels(source, edit.rect)
        : edit.kind === 'opacity'
          ? opacityImagePixels(source, edit.value)
          : edit.kind === 'replace'
            ? edit.pixels
            : null,
    ),
  };
}
async function open(mode: 'crop' | 'opacity' = 'crop', owner = session()) {
  const target = document.body.appendChild(document.createElement('div'));
  const returnFocus = document.body.appendChild(document.createElement('button'));
  returnFocus.focus();
  const props = createComponentProps({
    mode,
    session: owner,
    labels,
    lang: 'en' as const,
    onClose: vi.fn(),
    returnFocus,
  });
  const component = mount(ImageTools, { target, props });
  mounted.push(component);
  flushSync();
  await vi.waitFor(() =>
    expect(target.querySelector<HTMLButtonElement>('[data-image-apply]')?.disabled).toBe(false),
  );
  return { target, props, owner, component, returnFocus };
}
function key(element: Element, value: string) {
  element.dispatchEvent(
    new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }),
  );
  flushSync();
}

describe('PDF native image tools', () => {
  it('PDF crop handles and Enter apply one edit while Escape cancels without mutation', async () => {
    const view = await open();
    const first = view.target.querySelector<HTMLButtonElement>('[data-crop-handle="nw"]')!;
    first.focus();
    key(first, 'ArrowRight');
    key(first, 'ArrowDown');
    const preview = view.target.querySelector<HTMLElement>('[data-image-preview]')!;
    vi.spyOn(preview, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 400,
      height: 400,
      right: 400,
      bottom: 400,
      toJSON() {},
    });
    const last = view.target.querySelector<HTMLButtonElement>('[data-crop-handle="se"]')!;
    last.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 400 }),
    );
    last.dispatchEvent(
      new MouseEvent('pointermove', { bubbles: true, clientX: 300, clientY: 300 }),
    );
    last.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    flushSync();
    key(last, 'Enter');
    expect(view.owner.apply).toHaveBeenCalledExactlyOnceWith({
      kind: 'crop',
      rect: { x: 1, y: 1, width: 2, height: 2 },
    });
    expect(view.props.onClose).toHaveBeenCalledOnce();
    const cancelled = await open();
    key(cancelled.target.querySelector('[role="dialog"]')!, 'Escape');
    expect(cancelled.owner.apply).not.toHaveBeenCalled();
    expect(cancelled.props.onClose).toHaveBeenCalledOnce();
  });

  it('PDF image tool language changes preserve preview focus and session identity', async () => {
    const view = await open();
    const handle = view.target.querySelector<HTMLButtonElement>('[data-crop-handle="nw"]')!;
    handle.focus();
    key(handle, 'ArrowRight');
    Object.assign(view.props, {
      lang: 'ar',
      labels: { ...labels, title: 'Updated crop title', topLeft: 'Updated crop handle' },
    });
    flushSync();
    expect(view.target.querySelector('[role="dialog"]')).toHaveAttribute('dir', 'rtl');
    expect(view.target.querySelector('[role="dialog"]')).toHaveAttribute(
      'aria-label',
      'Updated crop title',
    );
    expect(view.target.querySelector('[data-crop-handle="nw"]')).toBe(handle);
    expect(handle).toHaveFocus();
    expect(handle).toHaveAccessibleName('Updated crop handle');
    key(handle, 'Enter');
    expect(view.owner.apply).toHaveBeenCalledWith({
      kind: 'crop',
      rect: { x: 1, y: 0, width: 3, height: 4 },
    });
    expect(view.owner.load).toHaveBeenCalledOnce();
  });

  it('opacity slider previews original alpha and applies only its final value', async () => {
    const view = await open('opacity');
    const range = view.target.querySelector<HTMLInputElement>('input[type="range"]')!;
    for (const value of ['50', '75']) {
      range.value = value;
      range.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    }
    expect(draw.mock.calls.at(-1)?.[0].data[3]).toBe(191);
    expect(view.owner.apply).not.toHaveBeenCalled();
    view.target.querySelector<HTMLButtonElement>('[data-image-apply]')!.click();
    expect(view.owner.apply).toHaveBeenCalledExactlyOnceWith({ kind: 'opacity', value: 75 });
  });

  it('opacity guards stale apply without closing', async () => {
    const view = await open('opacity');
    const range = view.target.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(range).toHaveAccessibleName('Opacity');
    range.value = '35';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    vi.mocked(view.owner.apply).mockReturnValue(false);
    view.target.querySelector<HTMLButtonElement>('[data-image-apply]')!.click();
    flushSync();
    expect(view.owner.apply).toHaveBeenCalledWith({ kind: 'opacity', value: 35 });
    expect(view.target.querySelector('[role="alert"]')).toHaveTextContent('Image unavailable');
    expect(view.props.onClose).not.toHaveBeenCalled();
  });

  it('image tool traps focus and restores its launcher on disposal', async () => {
    const view = await open('opacity');
    const close = view.target.querySelector<HTMLButtonElement>('[data-close]')!;
    const apply = view.target.querySelector<HTMLButtonElement>('[data-image-apply]')!;
    // the first Tab stop is the title bar's close button
    apply.focus();
    key(apply, 'Tab');
    expect(close).toHaveFocus();
    await unmount(view.component);
    mounted.splice(mounted.indexOf(view.component), 1);
    expect(view.returnFocus).toHaveFocus();
    expect(view.owner.dispose).toHaveBeenCalled();
  });
});
