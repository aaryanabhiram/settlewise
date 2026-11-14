// How to say that an expense was changed, from its version number. A new expense is version 1;
// every edit raises the version by one, so version 3 means it was edited twice. The number
// itself stays inside the app (it is what the API is told, to refuse a stale change); people
// are only told whether and how often an expense was edited.

export function describeEdits(version) {
  if (version <= 1) {
    return "";
  }
  if (version === 2) {
    return "edited";
  }
  return `edited ${version - 1} times`;
}
