// Browser shim for Node's `global`, mirrored from index.html (ADR-031).
//
// typedarray-pool (transitive via clean-pslg → box-intersect) reads
// `global.__TYPEDARRAY_POOL` at module-init time. The main bundle is shimmed
// in index.html before module loading; workers boot without index.html so
// they need their own copy. Import this as the FIRST import of any worker
// entry that pulls in clean-pslg / cdt2d, so the assignment runs before the
// dep's module body executes.

if (
  typeof globalThis !== "undefined" &&
  typeof (globalThis as { global?: unknown }).global === "undefined"
) {
  (globalThis as unknown as { global: unknown }).global = globalThis;
}
