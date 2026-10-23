// SPDX-License-Identifier: Apache-2.0
import Layer from './FindLayer.svelte';
import { SvelteFeature } from '../SvelteFeature';

export const FindLayer = (props: { pageIndex: number; zoom: number; }) => <SvelteFeature component={Layer} props={props} />;
