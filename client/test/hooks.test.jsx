import { describe, test, expect } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useLoad } from "../src/hooks/useLoad.js";
import { useAction } from "../src/hooks/useAction.js";

// A promise that is settled by hand, so a test decides when an answer "arrives".
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useLoad", () => {
  test("starts as loading, then has the data", async () => {
    const { result } = renderHook(() => useLoad(async () => "answer", []));
    expect(result.current.status).toBe("loading");
    expect(result.current.data).toBeNull();

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.data).toBe("answer");
    expect(result.current.error).toBeNull();
  });

  test("a failed load gives status error and the error, with no data", async () => {
    const failure = new Error("nope");
    const { result } = renderHook(() => useLoad(async () => Promise.reject(failure), []));
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeNull();
  });

  test("reload() loads again, and the old data stays available while it does", async () => {
    const answers = [deferred(), deferred()];
    let calls = 0;
    const { result } = renderHook(() => useLoad(() => answers[calls++].promise, []));

    await act(async () => answers[0].resolve("first"));
    await waitFor(() => expect(result.current.data).toBe("first"));

    act(() => result.current.reload());
    await waitFor(() => expect(calls).toBe(2));
    expect(result.current.status).toBe("loading");
    expect(result.current.data).toBe("first"); // not blanked while the new answer is awaited

    await act(async () => answers[1].resolve("second"));
    await waitFor(() => expect(result.current.data).toBe("second"));
    expect(result.current.status).toBe("ready");
  });

  test("an answer to an earlier question that arrives late is ignored", async () => {
    const slow = deferred();
    const fast = deferred();
    const { result, rerender } = renderHook(({ id }) => useLoad(() => (id === 1 ? slow.promise : fast.promise), [id]), {
      initialProps: { id: 1 },
    });

    rerender({ id: 2 }); // the inputs changed before the first answer came back
    await act(async () => fast.resolve("answer for 2"));
    await waitFor(() => expect(result.current.data).toBe("answer for 2"));

    await act(async () => slow.resolve("late answer for 1"));
    expect(result.current.data).toBe("answer for 2"); // the late answer did not overwrite it
  });

  test("a late failure of an earlier question is ignored too", async () => {
    const slow = deferred();
    const fast = deferred();
    const { result, rerender } = renderHook(({ id }) => useLoad(() => (id === 1 ? slow.promise : fast.promise), [id]), {
      initialProps: { id: 1 },
    });
    rerender({ id: 2 });
    await act(async () => fast.resolve("ok"));
    await waitFor(() => expect(result.current.status).toBe("ready"));

    await act(async () => slow.reject(new Error("old failure")));
    expect(result.current.status).toBe("ready");
    expect(result.current.error).toBeNull();
  });

  test("a changed input loads again", async () => {
    const seen = [];
    const { result, rerender } = renderHook(({ id }) => useLoad(async () => { seen.push(id); return `data ${id}`; }, [id]), { initialProps: { id: 1 } });
    await waitFor(() => expect(result.current.data).toBe("data 1"));
    rerender({ id: 2 });
    await waitFor(() => expect(result.current.data).toBe("data 2"));
    expect(seen).toEqual([1, 2]);
  });
});

describe("useAction", () => {
  test("run() reports busy while it works and returns the value", async () => {
    const work = deferred();
    const { result } = renderHook(() => useAction());
    expect(result.current.busy).toBe(false);

    let outcome;
    let pending;
    act(() => {
      pending = result.current.run(() => work.promise).then((value) => (outcome = value));
    });
    expect(result.current.busy).toBe(true); // visible once React has applied the update

    await act(async () => {
      work.resolve(42);
      await pending;
    });

    expect(outcome).toEqual({ ok: true, value: 42 });
    expect(result.current.busy).toBe(false);
    expect(result.current.error).toBeNull();
  });

  test("a failure is kept in .error, busy goes back to false, and the next run clears the error", async () => {
    const failure = new Error("failed");
    const { result } = renderHook(() => useAction());

    let outcome;
    await act(async () => {
      outcome = await result.current.run(() => Promise.reject(failure));
    });
    expect(outcome).toEqual({ ok: false, error: failure });
    expect(result.current.error).toBe(failure);
    expect(result.current.busy).toBe(false);

    const work = deferred();
    let pending;
    act(() => {
      pending = result.current.run(() => work.promise);
    });
    expect(result.current.busy).toBe(true);
    expect(result.current.error).toBeNull(); // cleared as soon as the next run starts, not when it ends

    await act(async () => {
      work.resolve("fine");
      await pending;
    });
    expect(result.current.error).toBeNull();
  });
});
