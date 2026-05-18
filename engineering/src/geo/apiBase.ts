// Same-origin base for the Backend Phase 1 proxy (ADR-052). The Cloudflare
// Pages Functions app is deployed alongside the SPA, so a relative path is
// correct in every environment (dev, preview, prod). The `apiClient` wrappers
// fall back to the direct keyless upstream if anything under here fails — the
// backend is optional by construction.
export const API_BASE = "/api";
