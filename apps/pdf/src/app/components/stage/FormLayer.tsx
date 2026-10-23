// SPDX-License-Identifier: Apache-2.0
import type { VisualSignatureTarget } from '@/app/forms/signature-placement';
import Layer from './FormLayer.svelte';
import { SvelteFeature } from '../SvelteFeature';

export const FormLayer = (props: { pageIndex: number; zoom: number; revision: number; design: boolean; onSignField?: (target: VisualSignatureTarget) => void; }) => <SvelteFeature component={Layer} props={props} />;
