# Agents working in this repo

- Templates: follow `.claude/skills/make-templates/SKILL.md` (works for any agent — it is plain
  Markdown), with `packages/templates/AUTHORING.md` and `packages/templates/IMAGES.md`.
- If you can generate images natively, use them via `node packages/templates/tools/images/import.mjs`.
- Tests: `pnpm test`; web typecheck: `pnpm --filter @artboard/web typecheck`.
- Never add AI features inside the editor; AI lives in tooling and outside agents.
- Brand spelling: Artboard.
