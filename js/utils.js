/** One locale for every date/time label (English UI, day-month order, 24-hour clock). */
export const LOCALE = "en-GB";

/** Escapes text before it is interpolated into an innerHTML template. */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
