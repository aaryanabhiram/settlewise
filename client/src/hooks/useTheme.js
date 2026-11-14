// The colour theme: "light" (the default) or "dark". The choice is remembered in the browser
// and applied as a data-theme attribute on the page, which the stylesheet reads.
//
//   const { theme, toggle } = useTheme();

import { useEffect, useState } from "react";

export const THEME_STORAGE_KEY = "theme";

function readStoredTheme() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light"; // storage can be blocked (private windows, strict settings)
  }
}

export function useTheme() {
  const [theme, setTheme] = useState(readStoredTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // the choice then only lasts until the page is closed
    }
  }, [theme]);

  return { theme, toggle: () => setTheme(theme === "dark" ? "light" : "dark") };
}
