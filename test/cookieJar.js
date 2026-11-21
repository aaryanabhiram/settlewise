// Test helper (not a test file): a minimal cookie jar, so that tests which talk to the server with
// Node's fetch behave like a browser does: they keep the cookies the server sets and send them back.
// (Node's fetch has no cookie handling of its own.)

// Wraps a fetch function. Cookies from Set-Cookie headers are remembered; a cookie that the
// server expires (Max-Age=0) is forgotten. Returns { fetch, cookies, clear }.
export function createCookieJar(baseFetch = fetch) {
  const cookies = new Map(); // name -> value

  function remember(response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(";").map((piece) => piece.trim());
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      const expired = attributes.some((attribute) => attribute.toLowerCase() === "max-age=0");
      if (expired) {
        cookies.delete(name);
      } else {
        cookies.set(name, value);
      }
    }
  }

  async function jarFetch(url, options = {}) {
    const headers = { ...options.headers };
    if (cookies.size > 0 && headers.Cookie === undefined) {
      headers.Cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    }
    const response = await baseFetch(url, { ...options, headers });
    remember(response);
    return response;
  }

  return { fetch: jarFetch, cookies, clear: () => cookies.clear() };
}
