<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs compact ribbon height

Compact density removes large-button labels but retains every command. Its band
must grow to contain multi-row groups and wrapped fold launchers. The inherited
fixed-height renderer rules must not clip the first or last row when they load
after the Svelte ribbon stylesheet. The minimum compact height remains 38px;
groups that require more space determine the actual height. Folding continues to
reuse the same controls, preserve document selection, and restore launcher focus.

Acceptance criteria in `apps/docs/tests/svelte-ribbon-height.test.ts`:

- `keeps all Insert link commands in a content-sized manual compact band`
- `keeps all Insert link commands in a content-sized automatic compact band`
- `keeps wrapped Home fold launchers in a content-sized band and restores their commands`

These tests mount the production Svelte Ribbon, load both real stylesheets in the
production order, and verify computed sizing, preserved controls, command routing
and fold focus. jsdom geometry is supplied only to trigger responsive folding;
it does not prove rendered bounds or hit testing.

The unchanged `e2e/web/docs-layout.spec.ts` remains the browser acceptance gate:
visible enabled controls must pass center-point hit testing at desktop and phone
widths, including compact Insert Link/Cross-reference and phone Home Paste, Cut,
Format Painter and the wrapped Editing launcher. Opening each folded group must
keep its commands reachable by keyboard and return focus with Escape. Prototype
CSS checks on the central preview are recorded separately from a rebuilt E2E run.
