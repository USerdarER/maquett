# Deployment

Maquett deploys automatically to **Cloudflare Pages** on every merge to `main`.

**Live URL:** `https://maquett.pages.dev` (or `https://maquett-app.pages.dev` — check your Cloudflare Pages project)

---

## How it works

Two GitHub Actions workflows run in this repo:

| Workflow | Trigger | What it does |
|----------|---------|--------------|
| `ci.yml` | Every pull request to `main` | Lint + typecheck + build. Must be green before merging. |
| `deploy.yml` | Every push to `main` | Builds the app and uploads `engineering/dist/` to Cloudflare Pages. |

The deploy uses [`cloudflare/wrangler-action@v3`](https://github.com/cloudflare/wrangler-action) with `wrangler pages deploy`.

---

## One-time manual setup (maintainers only)

These steps are required once. Do not repeat them on subsequent deploys.

### 1. Create a Cloudflare account

Sign up at [dash.cloudflare.com](https://dash.cloudflare.com). Note your **Account ID** — it appears in the right sidebar of the Workers & Pages section of the dashboard.

### 2. Create the Pages project (Direct Upload)

1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Pages → Direct Upload**.
2. Project name: `maquett` (use `maquett-app` if `maquett` is taken).
3. Do **not** connect a Git repository — GitHub Actions handles the upload.
4. Complete the wizard (you can upload a placeholder `index.html` to finish setup).

### 3. Create an API token

1. Go to **My Profile → API Tokens → Create Token → Custom token**.
2. Name: `maquett-deploy`
3. Permission: **Account → Cloudflare Pages → Edit**
4. Account Resources: your account
5. Create and copy the token — you will not see it again.

### 4. Add GitHub Actions secrets

In the GitHub repo: **Settings → Secrets and variables → Actions → New repository secret**

| Secret name | Value |
|------------|-------|
| `CLOUDFLARE_API_TOKEN` | The API token from step 3 |
| `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare Account ID from step 1 |

After adding the secrets, the next push to `main` triggers a real deployment.

---

## Rolling back

1. Go to the Cloudflare dashboard → **Workers & Pages → maquett → Deployments**.
2. Find the last known-good deployment.
3. Click **⋮ → Rollback to this deployment**.

Cloudflare serves the previous build immediately. No GitHub action needed for a rollback.

---

## Local build verification

Before merging anything that changes the app:

```bash
cd engineering
npm ci
npm run type-check
npm run build
ls dist/   # should contain index.html + assets/
```
