<!-- SPDX-License-Identifier: Apache-2.0 -->

# Agent evals

Can an outside agent do ordinary work with nothing but our guides? Codex gets nine tasks a
person would ask for (`tasks.mjs`), with the `gladoffice` command and its skill
(`skills/gladoffice`) or with the MCP server, and a script scores the files it leaves. Run it by hand before and after a change to the skill, the guide texts, the command
line's messages or the MCP tools; never in CI: it uses a Codex account and takes minutes a task.

```bash
node packages/cli/bin/gladoffice --version                   # builds the CLI when it is older than its sources
node tools/agent-evals/run.mjs before                        # the skill and the command line
node tools/agent-evals/run.mjs before --surface mcp
node tools/agent-evals/run.mjs before --tasks docs-edit --model <model> --effort high
node tools/agent-evals/run.mjs before --score                # score the folders again
```

Each run writes to `../tmp/agent-evals/<run>-<surface>/` (`AGENT_EVALS_OUT` for another
place): the task folders, Codex's event log (`<task>.jsonl`) and `scores.json`: the checks
missed, seconds, the calls of ours, those that failed, and the output tokens. The files are read as raw
XML, not with our own readers. A failed call that the agent mended itself costs no point, but
it may be where a guide is unclear: read those first. (Codex's sandbox starts no browser, so
a PDF export that needs one fails there for that reason.) Both surfaces write only in the task's
folder: the MCP server runs in Codex's sandbox too, and only so are its tools approved beforehand. One run is one sample: compare two versions
over three runs each, with the same model and effort.

A new task: a sentence a person would say, a fixture or a small text file, and checks that a
right answer passes in any form. `tools/tests/agent-evals.test.mjs` checks that no check passes
when nothing was done.

The in-app assistant uses the same operations and guide texts, but its loop is not run here: it needs a
provider's key and a browser.
