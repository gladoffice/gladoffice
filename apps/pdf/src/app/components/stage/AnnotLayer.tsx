// SPDX-License-Identifier: Apache-2.0
import Layer from './AnnotLayer.svelte';
import { SvelteFeature } from '../SvelteFeature';

export const AnnotLayer = (props: { pageIndex: number; zoom: number; revision: number; }) => <SvelteFeature component={Layer} props={props} />;
