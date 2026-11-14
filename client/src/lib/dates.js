// Dates the way people in India write them: "14 Oct 2026", "14 Oct 2026, 9:16 pm".
// They are shown in the browser's own time zone; `timeZone` exists so tests can fix it.

export function formatDate(isoText, timeZone) {
  return new Date(isoText).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone });
}

export function formatDateTime(isoText, timeZone) {
  return new Date(isoText).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
}
