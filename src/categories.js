// The categories an expense can have. A fixed list: the suggestion code, the database, the API
// and the client all use this one definition, so a category can never be something else.

export const CATEGORIES = ["Food", "Travel", "Stay", "Shopping", "Entertainment", "Bills", "Other"];

// What an expense without a category (or with an unclear one) gets.
export const DEFAULT_CATEGORY = "Other";

// The category written in `value` (ignoring capital letters and surrounding spaces), or null if
// it is not one of the categories.
export function normalizeCategory(value) {
  if (typeof value !== "string") {
    return null;
  }
  const wanted = value.trim().toLowerCase();
  return CATEGORIES.find((category) => category.toLowerCase() === wanted) ?? null;
}
