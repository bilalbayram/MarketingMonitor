/** Escape a string for safe insertion into HTML content. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Escape a string for safe insertion into an HTML attribute value. */
export function escapeHtmlAttribute(value: string): string {
  return escapeHtml(value);
}
