// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { flushSync, mount, unmount, type Component } from 'svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';

/** Mount new Svelte controls inside the existing PDF island. */
export function SvelteFeature<P extends object>({
  component,
  props: incoming,
  className,
}: {
  component: Component<P>;
  props: P;
  className?: string;
}) {
  const target = useRef<HTMLDivElement>(null);
  const [props] = useState(() => createComponentProps(incoming));
  useEffect(() => {
    flushSync(() => {
      for (const key of Reflect.ownKeys(props)) {
        if (!Reflect.has(incoming, key)) Reflect.deleteProperty(props, key);
      }
      Object.assign(props, incoming);
    });
  }, [props, incoming]);
  useEffect(() => {
    const instance = flushSync(() => mount(component, { target: target.current!, props }));
    return () => {
      void unmount(instance);
    };
  }, [component, props]);
  return <div ref={target} className={className} style={{ display: 'contents' }} />;
}
