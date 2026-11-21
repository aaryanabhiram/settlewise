// Loads data when a component appears (and again when its inputs change, or on reload()).
//
//   const groups = useLoad(() => api.listGroups(), [api]);
//   groups.status  "loading" | "ready" | "error"
//   groups.data    the last data that loaded, or null
//   groups.error   the error, when status is "error"
//   groups.reload  call it to load again
//
// While reloading, the old data stays available, so the screen does not flash empty.
// If the server answers 401 (the login has ended), the app is told so and shows the login screen.

import { useEffect, useState } from "react";
import { useSession } from "../SessionContext.js";

export function useLoad(load, inputs) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const [reloadCount, setReloadCount] = useState(0);
  const session = useSession();

  useEffect(() => {
    let cancelled = false; // set when the component goes away or the inputs change before the answer arrives
    setState((previous) => ({ status: "loading", data: previous.data, error: null }));
    load().then(
      (data) => {
        if (!cancelled) setState({ status: "ready", data, error: null });
      },
      (error) => {
        if (cancelled) return;
        setState({ status: "error", data: null, error });
        if (error.status === 401) session.expire(); // the login ended: back to the login screen
      }
    );
    return () => {
      cancelled = true;
    };
    // `load` is a new function on every render, so it is not listed here: the inputs
    // (and the reload counter) are what say when to run it again.
  }, [...inputs, reloadCount]);

  return { ...state, reload: () => setReloadCount((count) => count + 1) };
}
