// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'svelte';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import Component from './MarqueeSelector.svelte';
export const MarqueeSelector = (props: ComponentProps<typeof Component>) => <SvelteFeature component={Component} props={props} />;
