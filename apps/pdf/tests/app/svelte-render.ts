// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount, type Component } from 'svelte';
import { vi } from 'vitest';
import { within } from '@testing-library/dom';

const mounted: ReturnType<typeof mount>[] = [];
export function renderSvelte<P extends Record<string, unknown>>(component: Component<P>, props: P) {
  // jsdom has no native popover; model its synchronous toggle notifications.
  for (const [method, newState, display] of [
    ['showPopover', 'open', 'block'],
    ['hidePopover', 'closed', 'none'],
  ] as const)
    vi.spyOn(HTMLElement.prototype, method).mockImplementation(function (this: HTMLElement) {
      this.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState }));
      this.style.display = display;
    });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  const target = document.body.appendChild(document.createElement('div'));
  const style = target.appendChild(document.createElement('style'));
  style.textContent = '[popover] { display: none; }';
  const instance = flushSync(() => mount(component, { target, props }));
  mounted.push(instance);
  return {
    ...within(target),
    container: target,
    async unmount() {
      mounted.splice(mounted.indexOf(instance), 1);
      await unmount(instance);
      target.remove();
    },
  };
}
export async function cleanupSvelte() {
  for (const instance of mounted.splice(0)) await unmount(instance);
  document.body.replaceChildren();
}
