// Cloudflare Pages Functions catch-all for /api/*. Scoping the catch-all to the
// /api/ subtree (not functions root) leaves all static + SPA serving to Pages.
import { handle } from "hono/cloudflare-pages";
import { app } from "../_lib/app";

export const onRequest = handle(app);
