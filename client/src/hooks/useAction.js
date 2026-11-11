// Runs something the user asked for (a save, a void, ...) and keeps track of whether it is
// still running and whether it failed.
//
//   const action = useAction();
//   const result = await action.run(() => api.voidExpense(id, version));
//   action.busy    true while it runs
//   action.error   the error of the last run, or null
//   result         { ok: true, value } or { ok: false, error }

import { useState } from "react";

export function useAction() {
  const [state, setState] = useState({ busy: false, error: null });

  async function run(task) {
    setState({ busy: true, error: null });
    try {
      const value = await task();
      setState({ busy: false, error: null });
      return { ok: true, value };
    } catch (error) {
      setState({ busy: false, error });
      return { ok: false, error };
    }
  }

  return { busy: state.busy, error: state.error, run };
}
