// Limiting how often one user may ask for suggestions. Every suggestion can cost a model run on
// somebody's computer, so a stuck script or a curious click-loop must not be able to ask without
// end. A sliding window per user: at most `max` requests in the last `windowMs`.
//
// Like the login limiter it lives in this process's memory: forgotten on restart, not shared
// between servers.

export const MAX_REQUESTS = 20;
export const WINDOW_MS = 60 * 1000;
export const MAX_TRACKED_KEYS = 10000; // a flood of different users must not use up memory

// `now` is a function returning the current time in milliseconds; tests pass their own clock.
export function createRequestLimiter({ max = MAX_REQUESTS, windowMs = WINDOW_MS, maxKeys = MAX_TRACKED_KEYS, now = Date.now } = {}) {
  // key -> times (ms) of the requests that are still inside the window
  const requests = new Map();

  function recentRequests(key) {
    const cutoff = now() - windowMs;
    const recent = (requests.get(key) ?? []).filter((time) => time > cutoff);
    if (recent.length === 0) {
      requests.delete(key);
    } else {
      requests.set(key, recent);
    }
    return recent;
  }

  // Forgets keys whose requests have all left the window, and if that is not enough, the
  // longest-remembered ones.
  function makeRoom() {
    for (const key of [...requests.keys()]) {
      recentRequests(key);
    }
    for (const key of requests.keys()) {
      if (requests.size <= maxKeys) {
        break;
      }
      requests.delete(key);
    }
  }

  return {
    // Counts one request for `key` and returns 0, or, when `key` has used up its requests,
    // returns how many milliseconds it must wait (and counts nothing).
    take(key) {
      const recent = recentRequests(key);
      if (recent.length >= max) {
        return recent[0] + windowMs - now();
      }
      recent.push(now());
      requests.set(key, recent);
      if (requests.size > maxKeys) {
        makeRoom();
      }
      return 0;
    },
  };
}
