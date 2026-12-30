<!-- SPDX-License-Identifier: Apache-2.0 -->

# Contributing

How to report a problem, build GladOffice and test a change.

## Report a problem

Open an [issue](https://github.com/gladoffice/gladoffice/issues) with the version (About), your
browser or system, the steps and, where possible, a small file that shows the problem. Remove
anything private first. Report a security problem privately, as [Security](../../SECURITY.md) says.

## Build it

You need Node 22.15 or newer and Bun 1.4 or newer.

```bash
git clone --filter=blob:none https://github.com/gladoffice/gladoffice
cd gladoffice
bun install
bun run assets:fetch
bun run dev
```

The first `assets:fetch` downloads about 9 GB ([Licences and assets](assets.md)). The development
server prints its address.

The spreadsheet engine and the image tracer are Rust compiled to WebAssembly, and the result is not
in Git. To build them you need Rust stable with the `wasm32-unknown-unknown` target and
`wasm-bindgen-cli` 0.2.114:

```bash
bun run build:wasm
bun run build:web
```

`build:web` writes the site to `dist/`.

## Before you change something

- Read [AGENTS.md](../../AGENTS.md), the rules for people and coding agents, and the specification of
  the part you change ([docs/spec](../spec/README.md)).
- Write down the behaviour first, then a test that fails, then the code.
- Look for a function that already does the job before you write one.
- A feature's logic goes into a core package, and the command line gets it in the same change
  ([Architecture](architecture.md)).
- The app loads nothing from another company's server.
- Code, comments and commit messages are in English. Each new source file starts with
  `SPDX-License-Identifier: Apache-2.0`.

## Check a change

```bash
bun run test:affected -- --base main --run
bun run typecheck:all
bun run lint
bun run format:check
```

- `test:affected` picks the tests your change needs. Without `--run` it only lists them.
- Run a script with `bun run`. `bun test` is Bun's own test runner and does not work here.
- Browser tests run with Playwright against a built preview
  ([docs/testing/e2e.md](../testing/e2e.md)).
- GitHub runs the checks, the unit tests and the browser tests on every pull request to `main`
  ([docs/testing/ci.md](../testing/ci.md)).
