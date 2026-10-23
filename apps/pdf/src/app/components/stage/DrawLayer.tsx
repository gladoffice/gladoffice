// SPDX-License-Identifier: Apache-2.0
import Layer from './DrawLayer.svelte';
import { SvelteFeature } from '../SvelteFeature';

export const DrawLayer = (props: { pageIndex: number; zoom: number; }) => <SvelteFeature component={Layer} props={props} />;
