// What the rest of the application knows about the login, without passing it down by hand:
//   user     the logged-in user ({ id, email, displayName }), or null
//   expire   call it when the server says "log in first" in the middle of using the app (the
//            session ended, or the cookie was removed): the app goes back to the login screen
//
// Outside the application (in a test of a single hook, say) the default does nothing.

import { createContext, useContext } from "react";

export const SessionContext = createContext({ user: null, expire: () => {} });

export function useSession() {
  return useContext(SessionContext);
}
