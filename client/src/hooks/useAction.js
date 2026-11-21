// Runs something the user asked for (a save, a void, ...) and keeps track of whether it is
// still running and whether it failed.
//
//   const action = useAction();
//   const result = await action.run(() => api.voidExpense(id, version));
//   action.busy    true while it runs
//   action.error   the error of the last run, or null
//   result         { ok: true, value } or { ok: false, error }
// If the server answers 401 (the login has ended), the app is told so and shows the login screen.

import { useState } from "react";
import { useSession } from "../SessionContext.js";

export function useAction() {
  const [state, setState] = useState({ busy: false, error: null });
  const session = useSession();

  async function run(task) {
    setState({ busy: true, error: null });
    try {
      const value = await task();
      setState({ busy: false, error: null });
      return { ok: true, value };
    } catch (error) {
      setState({ busy: false, error });
      if (error && error.status === 401) session.expire(); // the login ended: back to the login screen
      return { ok: false, error };
    }
  }

  return { busy: state.busy, error: state.error, run };
}
