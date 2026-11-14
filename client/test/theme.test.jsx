import { describe, test, expect, vi } from "vitest";
import { screen, fireEvent, renderHook, act } from "@testing-library/react";
import { useTheme, THEME_STORAGE_KEY } from "../src/hooks/useTheme.js";
import { makeFakeApi, renderApp } from "./helpers.jsx";

describe("useTheme", () => {
  test("starts light, whatever the system prefers, and marks the page", () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  test("toggle switches between light and dark, and the choice is remembered", () => {
    const { result } = renderHook(() => useTheme());

    act(() => result.current.toggle());
    expect(result.current.theme).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    act(() => result.current.toggle());
    expect(result.current.theme).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  test("a remembered dark choice is used the next time", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  test("anything else stored is ignored (light)", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "purple");
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("light");
  });

  test("works when the browser refuses to give access to storage", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      const { result } = renderHook(() => useTheme());
      expect(result.current.theme).toBe("light");
      act(() => result.current.toggle());
      expect(result.current.theme).toBe("dark");
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
    }
  });
});

describe("the theme button", () => {
  test("offers the other theme and switches the page", async () => {
    renderApp(makeFakeApi());
    const button = await screen.findByRole("button", { name: /Dark/ });
    expect(document.documentElement.dataset.theme).toBe("light");

    fireEvent.click(button);

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("button", { name: /Light/ })).toBeTruthy();
  });
});
