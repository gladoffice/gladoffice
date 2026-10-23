// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'svelte';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import Component from './EditOverlay.svelte';
export const EditOverlay = (props: ComponentProps<typeof Component>) => <SvelteFeature component={Component} props={props} />;
