// Reading the Cookie header and writing the one cookie this application sets: the login
// session. Pure functions.
//
// The cookie is HttpOnly (page scripts cannot read it, so a script injected into a page
// cannot steal the session), SameSite=Lax (the browser does not send it with requests that
// other websites cause, which is the main defence against forged requests) and, when the
// application is served over HTTPS, Secure (the browser never sends it over plain HTTP).

export const SESSION_COOKIE_NAME = "sid";

// "a=1; sid=abc; b=2" -> { a: "1", sid: "abc", b: "2" }. Pieces that are not name=value are
// ignored; a name that appears twice keeps its first value (as browsers send the most specific
// cookie first). Values are not decoded: the session token is plain URL-safe text.
export function parseCookies(headerValue) {
  // A Map, not an object, while reading: names such as "constructor" or "__proto__" are then
  // ordinary names, and a cookie cannot interfere with the object's inherited properties.
  const cookies = new Map();
  if (typeof headerValue !== "string") {
    return {};
  }
  for (const piece of headerValue.split(";")) {
    const separator = piece.indexOf("=");
    if (separator === -1) {
      continue;
    }
    const name = piece.slice(0, separator).trim();
    const value = piece.slice(separator + 1).trim();
    if (name !== "" && !cookies.has(name)) {
      cookies.set(name, value);
    }
  }
  return Object.fromEntries(cookies); // creates plain own properties, even for "__proto__"
}

// The Set-Cookie value that gives the browser a session token to send back.
export function sessionCookie(token, { maxAgeSeconds, secure }) {
  const parts = [`${SESSION_COOKIE_NAME}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

// The Set-Cookie value that makes the browser forget the session (an empty value that has
// already expired).
export function clearedSessionCookie({ secure }) {
  const parts = [`${SESSION_COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}
