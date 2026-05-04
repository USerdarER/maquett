// Strip filesystem-illegal characters and trim whitespace/leading dots.
// Returns "maquett-export" if the result is empty. Two passes:
//   1. Windows + POSIX explicit-illegal chars: < > : " / \ | ? *
//   2. ASCII control chars (0x00-0x1F)
//   3. Trim leading/trailing dots and whitespace (Windows hides files whose
//      names start or end with a dot in many contexts).
export function sanitizeFilename(input: string): string {
  const stripped = input
    .replace(/[<>:"/\\|?*]/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1F]/g, "");
  const trimmed = stripped.replace(/^[.\s]+|[.\s]+$/g, "").trim();
  return trimmed.length > 0 ? trimmed : "maquett-export";
}
