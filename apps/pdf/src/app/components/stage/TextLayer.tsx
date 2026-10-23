// SPDX-License-Identifier: Apache-2.0
import Layer from './TextLayer.svelte';
import { SvelteFeature } from '../SvelteFeature';

export const TextLayer = (props: { pageIndex: number; zoom: number; }) => <SvelteFeature component={Layer} props={props} />;
