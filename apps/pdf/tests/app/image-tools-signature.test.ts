// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ImageToolsSignature from '@/web-svelte/ImageToolsSignature.svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';

const source = {
  width: 3,
  height: 1,
  rgba: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 80, 160, 160, 160, 128]),
};
let component: ReturnType<typeof mount> | undefined;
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
  if (component) await unmount(component);
  component = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('visual signature cleanup control', () => {
  it('signature cleanup previews transparent ink and toggles back to its untouched source', () => {
    const props = createComponentProps({
      source,
      cleaned: false,
      lang: 'en' as const,
      labels: { blackAndWhite: 'Black & white', preview: 'Image preview' },
      onCleanedChange: vi.fn(),
    });
    component = mount(ImageToolsSignature, { target: document.body, props });
    flushSync();
    expect([...draw.mock.calls.at(-1)![0].data]).toEqual([...source.rgba]);
    const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    checkbox.click();
    flushSync();
    expect(props.onCleanedChange).toHaveBeenCalledWith(true);
    props.cleaned = true;
    flushSync();
    const rgba = draw.mock.calls.at(-1)![0].data;
    expect([rgba[3], rgba[7], rgba[11]]).toEqual([0, 80, 64]);
    props.cleaned = false;
    flushSync();
    expect([...draw.mock.calls.at(-1)![0].data]).toEqual([...source.rgba]);
  });

  it('signature cleanup preserves control focus and preview across live language changes', () => {
    const props = createComponentProps({
      source,
      cleaned: true,
      lang: 'en' as const,
      labels: { blackAndWhite: 'Black & white', preview: 'Image preview' },
      onCleanedChange: vi.fn(),
    });
    component = mount(ImageToolsSignature, { target: document.body, props });
    flushSync();
    const checkbox = document.querySelector<HTMLInputElement>('input')!;
    checkbox.focus();
    const before = draw.mock.calls.at(-1)![0].data.slice();
    Object.assign(props, {
      lang: 'ar',
      labels: { blackAndWhite: 'Updated ink label', preview: 'Updated preview label' },
    });
    flushSync();
    expect(document.querySelector('input')).toBe(checkbox);
    expect(checkbox).toHaveFocus();
    expect(checkbox).toBeChecked();
    expect(checkbox).toHaveAccessibleName('Updated ink label');
    expect(document.querySelector('[dir="rtl"]')).not.toBeNull();
    expect(draw.mock.calls.at(-1)![0].data).toEqual(before);
  });
});
