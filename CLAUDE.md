# Claude Code Instructions

## Code Quality Checks

Always run these checks before considering code complete (matches CI):

```bash
pnpm format-check       # Prettier on all files
pnpm tsc                # TypeScript check
pnpm check              # Svelte type checking
pnpm lint               # ESLint
```

Fix formatting issues with:

```bash
pnpm prettier --write .
```

## Git Policy

**Never commit or push.** Do not run `git commit` or `git push`, and do not create PRs. Leave changes in the working tree and summarize what changed; the user reviews and commits.

Exception: the scheduled dependency-update task may commit and push to the `chore/dependency-updates` branch only, and open or update the one PR for that branch. It never pushes to `main`, never merges, never force-pushes any other branch, and never creates other branches or PRs.

## Dependency Policy

- Do not weaken the supply-chain settings in `pnpm-workspace.yaml` (`minimumReleaseAge`, `trustPolicy`, `trustPolicyIgnoreAfter`, `allowBuilds`). If an install fails on one of them, report it and let the user decide.
- Run tools through the lockfile (`pnpm exec <tool>`, `pnpm install --frozen-lockfile` in CI and Docker). Do not add `npx <package>` or `pnpm dlx` calls that fetch packages outside it.
- Dependency upgrades arrive through a weekly scheduled Claude task that maintains a single PR on `chore/dependency-updates`. The user merges it.

## Database Migrations

**Never create or generate Drizzle migrations directly.** Always prompt the user to run:

```bash
pnpm db:generate
```

The user will handle migration generation and review. You may edit the schema in `src/db/schema.ts`, but migrations must be user-generated.

## CSS Naming Convention

Use strict BEM (Block Element Modifier) naming:

```
.componentName__elementName--modifierName
```

Examples:

- `.filePage` - block
- `.filePage__title` - element
- `.filePage__title--large` - modifier
- `.colorBand` - block
- `.colorBand__color` - element

Rules:

- Block names use camelCase
- Elements use double underscore `__`
- Modifiers use double hyphen `--`
- Never nest BEM selectors beyond one level

## Skill and Doc Freshness

- **SK-1 (MUST)**: Project skills live in `.claude/skills/*/SKILL.md`. When a
  change alters a pattern documented in a skill (see each skill's "Anchor
  files" list), update that SKILL.md in the same PR and bump its
  "last verified" date.
- **SK-2 (MUST)**: If a skill contradicts the code, the code wins — fix the
  skill as part of the current change rather than working around it.
