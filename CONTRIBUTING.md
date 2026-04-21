# Contributing to Maquett

Maquett follows a lightweight GitHub Flow: issue first, branch per issue, pull request to merge. Direct pushes to `main` are blocked.

## Workflow

1. **Open an issue** using the feature or bug template. No blank issues — pick a template.
2. **Branch off `main`** using the naming convention:
   - `feature/<issue>-<short-slug>` (e.g. `feature/12-upload-topo`)
   - `fix/<issue>-<short-slug>`
   - `chore/<issue>-<short-slug>`
3. **Commit and push.** Keep commits focused.
4. **Open a pull request** against `main`. Fill out the PR template; the body must include `Closes #<issue>` so the issue auto-closes on merge.
5. **CI must be green.** Lint, typecheck, and build run on every PR (`ci.yml`). On merge to `main`, `deploy.yml` publishes the build to Cloudflare Pages automatically. See [`DEPLOYMENT.md`](DEPLOYMENT.md) for setup.
6. **Squash-merge.** All PRs land as a single squash commit; the branch auto-deletes.

## Local development

All commands run from `engineering/`:

```bash
cd engineering
npm ci
npm run dev          # http://localhost:5173
npm run lint
npm run type-check
npm run build
```

Node 22 is required (pinned via `.nvmrc` and `engines`). Use `nvm use` at the repo root.

## Conventions

- English only, in code, comments, commits, issues, and PRs.
- File naming: camelCase for utilities (`terrain.ts`), PascalCase for React components (`TopoModel.tsx`), UPPERCASE for always-read docs (`CLAUDE.md`).
- Spec before work — every non-trivial change starts with an issue that describes the intent.
- PR titles use conventional prefixes: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`.

See the root [`CLAUDE.md`](CLAUDE.md) and [`engineering/CLAUDE.md`](engineering/CLAUDE.md) for deeper rules.

## Repository setup (maintainers)

Branch protection is applied once via `gh`:

```bash
gh api -X PUT repos/USerdarER/maquett/branches/main/protection \
  -f required_status_checks.strict=true \
  -F required_status_checks.contexts='["lint","typecheck","build"]' \
  -F enforce_admins=false \
  -F required_pull_request_reviews=null \
  -F restrictions=null \
  -F allow_force_pushes=false \
  -F allow_deletions=false
```

In GitHub Settings → General → Pull Requests:

- Allow **squash merge only**; disable merge commits and rebase merges.
- Enable **automatically delete head branches**.
- Enable **always suggest updating pull request branches**.
