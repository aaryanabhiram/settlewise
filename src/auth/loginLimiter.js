// Slowing down password guessing: after too many failed logins for the same key (the email
// address together with the caller's network address), further attempts are refused for a
// while, even with the right password.
//
// It lives in this process's memory: it is forgotten when the server restarts, and several
// servers would not share it. That is enough for one server; for more, the counts would have
// to live in the database or in a shared store.

export const MAX_FAILED_ATTEMPTS = 8;
export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_TRACKED_KEYS = 10000; // a flood of different keys must not use up memory

// `now` is a function returning the current time in milliseconds; tests pass their own clock.
export function createLoginLimiter({
  maxFailures = MAX_FAILED_ATTEMPTS,
  windowMs = WINDOW_MS,
  maxKeys = MAX_TRACKED_KEYS,
  now = Date.now,
} = {}) {
  // key -> times (ms) of the failures that are still inside the window
  const failures = new Map();

  function recentFailures(key) {
    const cutoff = now() - windowMs;
    const recent = (failures.get(key) ?? []).filter((time) => time > cutoff);
    if (recent.length === 0) {
      failures.delete(key); // do not keep an entry for someone who has stopped
    } else {
      failures.set(key, recent);
    }
    return recent;
  }

  // Called when too many keys are remembered: forgets those whose failures have all left the
  // window, and if that is not enough, the longest-remembered ones.
  function makeRoom() {
    for (const key of [...failures.keys()]) {
      recentFailures(key);
    }
    for (const key of failures.keys()) {
      if (failures.size <= maxKeys) {
        break;
      }
      failures.delete(key);
    }
  }

  return {
    // How many milliseconds the caller must wait before trying again; 0 if attempts are allowed.
    waitMs(key) {
      const recent = recentFailures(key);
      if (recent.length < maxFailures) {
        return 0;
      }
      return recent[0] + windowMs - now();
    },

    recordFailure(key) {
      const recent = recentFailures(key);
      recent.push(now());
      failures.set(key, recent);
      if (failures.size > maxKeys) {
        makeRoom();
      }
    },

    // A correct login wipes the slate for that key.
    recordSuccess(key) {
      failures.delete(key);
    },

    // For tests and for noticing leaks: how many keys are being remembered.
    size() {
      return failures.size;
    },
  };
}
