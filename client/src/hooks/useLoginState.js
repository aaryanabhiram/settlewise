// Finds out, when the page opens, whether the browser already has a login, and keeps track of it.
//
//   const login = useLoginState(api);
//   login.status   "loading" | "anonymous" | "signedIn" | "error"
//   login.user     the logged-in user, or null
//   login.error    the error, when status is "error" (the server could not be asked)
//   login.retry()  ask again after an error
//   login.signIn(user)   the login or registration form succeeded
//   login.signOut()      the user logged out
//   login.expire()       the server said the session is over (see SessionContext)
//
// "anonymous" is an ordinary answer (the server says nobody is logged in), not an error.

import { useCallback, useEffect, useState } from "react";

const ANONYMOUS = { status: "anonymous", user: null, error: null };

export function useLoginState(api) {
  const [state, setState] = useState({ status: "loading", user: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false; // the answer to an earlier question must not overwrite a later state
    setState({ status: "loading", user: null, error: null });
    api.getMe().then(
      (user) => {
        if (!cancelled) setState({ status: "signedIn", user, error: null });
      },
      (error) => {
        if (cancelled) return;
        if (error.status === 401) {
          setState(ANONYMOUS);
        } else {
          setState({ status: "error", user: null, error });
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [api, attempt]);

  const signIn = useCallback((user) => setState({ status: "signedIn", user, error: null }), []);
  const signOut = useCallback(() => setState(ANONYMOUS), []);

  return {
    ...state,
    retry: () => setAttempt((count) => count + 1),
    signIn,
    signOut,
    expire: signOut,
  };
}
