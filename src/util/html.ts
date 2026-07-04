/** Escape a string for safe interpolation into HTML text/attributes. */
export function esc(s: unknown): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Convert a flag to a CSS class suffix used across the artifact. */
export function flagClass(flag: string | undefined): string {
  return flag ? ` flag-${flag}` : "";
}
