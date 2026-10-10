// SPDX-License-Identifier: Apache-2.0
import { create } from 'zustand';
import {
  createXfaWarningController,
  type XfaWarningSnapshot,
  type XfaWarningState,
} from './xfa-warning';

export const useXfaWarningStore = create<{
  state: XfaWarningState | null;
  respond(expected: XfaWarningState, accepted: boolean): void;
}>(() => ({ state: null, respond() {} }));
let active: ReturnType<typeof createXfaWarningController> | null = null;

/** The host owns the controller lifetime; the dialog only sees its exact response token. */
export function installXfaWarningSession(getSnapshot: () => XfaWarningSnapshot) {
  active?.dispose();
  const controller = createXfaWarningController({
    getSnapshot,
    onChange(state) {
      if (active === controller) useXfaWarningStore.setState({ state });
    },
  });
  active = controller;
  useXfaWarningStore.setState({
    state: null,
    respond(expected, accepted) {
      if (active === controller) controller.respond(expected, accepted);
    },
  });
  return {
    ...controller,
    dispose() {
      controller.dispose();
      if (active === controller) {
        active = null;
        useXfaWarningStore.setState({ state: null, respond() {} });
      }
    },
  };
}
