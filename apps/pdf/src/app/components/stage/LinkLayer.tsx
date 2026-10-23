// SPDX-License-Identifier: Apache-2.0
import Layer from './LinkLayer.svelte';
import { SvelteFeature } from '../SvelteFeature';

export const LinkLayer = (props: { pageIndex: number; zoom: number; revision: number; }) => <SvelteFeature component={Layer} props={props} />;
