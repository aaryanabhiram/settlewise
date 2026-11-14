// Runs before the tests. React Testing Library removes rendered components after each test
// automatically only when the test runner provides global hooks; here it is done explicitly.

import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
  window.location.hash = "";
  window.localStorage.clear(); // the chosen colour theme
  delete document.documentElement.dataset.theme;
});
