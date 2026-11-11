// A very small router for two screens, based on the part of the address after "#".
//   #/                  the list of groups
//   #/groups/<id>       one group
// Hash addresses never reach the server, so they cannot clash with the API's paths.

import { useEffect, useState } from "react";

export function parseHash(hash) {
  const path = hash.replace(/^#/, "");
  if (path === "" || path === "/") {
    return { name: "groups" };
  }
  const match = /^\/groups\/([0-9a-fA-F]{24})$/.exec(path);
  if (match) {
    return { name: "group", groupId: match[1] };
  }
  return { name: "not-found" };
}

export function groupLink(groupId) {
  return `#/groups/${groupId}`;
}

export const HOME_LINK = "#/";

export function goTo(link) {
  window.location.hash = link;
}

// The current route; the component using it is redrawn when the address changes.
export function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    function onChange() {
      setHash(window.location.hash);
    }
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return parseHash(hash);
}
