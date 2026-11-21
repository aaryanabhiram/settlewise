import { describe, test, expect, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useLoginState } from "../src/hooks/useLoginState.js";
import { useLoad } from "../src/hooks/useLoad.js";
import { useAction } from "../src/hooks/useAction.js";
import { SessionContext } from "../src/SessionContext.js";
import { apiError, user } from "./helpers.jsx";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useLoginState", () => {
  test("starts as loading, then signedIn with the user when the server knows the login", async () => {
    const api = { getMe: vi.fn().mockResolvedValue(user) };
    const { result } = renderHook(() => useLoginState(api));
    expect(result.current.status).toBe("loading");
    expect(result.current.user).toBeNull();

    await waitFor(() => expect(result.current.status).toBe("signedIn"));
    expect(result.current.user).toEqual(user);
    expect(result.current.error).toBeNull();
  });

  test("a 401 means anonymous: an ordinary answer, not an error", async () => {
    const api = { getMe: vi.fn().mockRejectedValue(apiError(401, "unauthenticated", "not logged in")) };
    const { result } = renderHook(() => useLoginState(api));
    await waitFor(() => expect(result.current.status).toBe("anonymous"));
    expect(result.current.user).toBeNull();
    expect(result.current.error).toBeNull();
  });

  test("any other failure is an error that can be retried", async () => {
    const failure = apiError(0, "network_error", "Could not reach the server.");
    const api = { getMe: vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(user) };
    const { result } = renderHook(() => useLoginState(api));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error).toBe(failure);

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("signedIn"));
    expect(api.getMe).toHaveBeenCalledTimes(2);
  });

  test("a server failure (500) is an error, not 'anonymous'", async () => {
    const api = { getMe: vi.fn().mockRejectedValue(apiError(500, "internal_error", "trouble")) };
    const { result } = renderHook(() => useLoginState(api));
    await waitFor(() => expect(result.current.status).toBe("error"));
  });

  test("signIn, signOut and expire change the state", async () => {
    const api = { getMe: vi.fn().mockRejectedValue(apiError(401, "unauthenticated", "not logged in")) };
    const { result } = renderHook(() => useLoginState(api));
    await waitFor(() => expect(result.current.status).toBe("anonymous"));

    act(() => result.current.signIn(user));
    expect(result.current.status).toBe("signedIn");
    expect(result.current.user).toEqual(user);

    act(() => result.current.signOut());
    expect(result.current.status).toBe("anonymous");
    expect(result.current.user).toBeNull();

    act(() => result.current.signIn(user));
    act(() => result.current.expire());
    expect(result.current.status).toBe("anonymous");
  });

  test("the answer to an earlier question does not overwrite a newer state", async () => {
    const slow = deferred();
    const api = { getMe: vi.fn().mockReturnValueOnce(slow.promise).mockRejectedValueOnce(apiError(401, "unauthenticated", "not logged in")) };
    const { result } = renderHook(() => useLoginState(api));
    act(() => result.current.retry()); // asks again before the first answer arrives
    await waitFor(() => expect(result.current.status).toBe("anonymous"));

    await act(async () => {
      slow.resolve(user); // the first, late answer
      await slow.promise;
    });
    expect(result.current.status).toBe("anonymous");
  });
});

describe("late answers to the login check", () => {
  test("a late failure of an earlier question does not overwrite a newer state either", async () => {
    const slow = deferred();
    const api = { getMe: vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValueOnce(user) };
    const { result } = renderHook(() => useLoginState(api));
    act(() => result.current.retry()); // asks again before the first answer arrives
    await waitFor(() => expect(result.current.status).toBe("signedIn"));

    await act(async () => {
      slow.reject(apiError(500, "internal_error", "trouble")); // the first, late answer is a failure
      await slow.promise.catch(() => {});
    });
    expect(result.current.status).toBe("signedIn");
    expect(result.current.error).toBeNull();
  });
});

describe("the hooks tell the app when the login has ended", () => {
  function withSession(expire) {
    return ({ children }) => <SessionContext.Provider value={{ user, expire }}>{children}</SessionContext.Provider>;
  }

  test("useLoad calls expire() when the server answers 401, and not for other errors", async () => {
    const expire = vi.fn();
    const unauthorized = renderHook(() => useLoad(() => Promise.reject(apiError(401, "unauthenticated", "log in to use this")), []), { wrapper: withSession(expire) });
    await waitFor(() => expect(unauthorized.result.current.status).toBe("error"));
    expect(expire).toHaveBeenCalledTimes(1);

    const other = renderHook(() => useLoad(() => Promise.reject(apiError(404, "not_found", "no group")), []), { wrapper: withSession(expire) });
    await waitFor(() => expect(other.result.current.status).toBe("error"));
    const trouble = renderHook(() => useLoad(() => Promise.reject(new Error("plain error")), []), { wrapper: withSession(expire) });
    await waitFor(() => expect(trouble.result.current.status).toBe("error"));
    expect(expire).toHaveBeenCalledTimes(1);
  });

  test("useAction calls expire() when the server answers 401, and not for other errors", async () => {
    const expire = vi.fn();
    const { result } = renderHook(() => useAction(), { wrapper: withSession(expire) });

    await act(async () => {
      await result.current.run(() => Promise.reject(apiError(409, "conflict", "stale")));
    });
    expect(expire).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.run(() => Promise.reject(apiError(401, "unauthenticated", "log in to use this")));
    });
    expect(expire).toHaveBeenCalledTimes(1);
  });

  test("a late 401 for a load that has been replaced does not log the user out", async () => {
    const expire = vi.fn();
    const slow = deferred();
    let calls = 0;
    const { rerender } = renderHook(({ id }) => useLoad(() => (calls++ === 0 ? slow.promise : Promise.resolve("fresh")), [id]), {
      wrapper: withSession(expire),
      initialProps: { id: 1 },
    });
    rerender({ id: 2 }); // the first request is no longer wanted
    await act(async () => {
      slow.reject(apiError(401, "unauthenticated", "log in to use this"));
      await slow.promise.catch(() => {});
    });
    expect(expire).not.toHaveBeenCalled();
  });

  test("without a provider expire() does nothing and nothing breaks", async () => {
    const { result } = renderHook(() => useAction());
    await act(async () => {
      await result.current.run(() => Promise.reject(apiError(401, "unauthenticated", "x")));
    });
    expect(result.current.error.status).toBe(401);
  });
});
