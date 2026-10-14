// A small seeded random number generator (mulberry32) so randomized tests
// produce the same cases on every run. Not for anything security related.

export function makeRandom(seed) {
  let state = seed >>> 0;

  function nextFraction() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Whole number from low to high, both included.
  function nextInt(low, high) {
    return low + Math.floor(nextFraction() * (high - low + 1));
  }

  return { nextInt };
}
