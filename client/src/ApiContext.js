// Gives every component access to the API client without passing it down by hand.
// The app provides the real client; tests provide a stand-in with the same methods.

import { createContext, useContext } from "react";

export const ApiContext = createContext(null);

export function useApi() {
  const api = useContext(ApiContext);
  if (api === null) {
    throw new Error("useApi was used outside an ApiContext.Provider");
  }
  return api;
}
