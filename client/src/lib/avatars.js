// What a member's round avatar shows: the first letter of the name on a colour that is the
// same every time for the same member (so Asha is always the same colour, on every screen).

export const AVATAR_COLOUR_COUNT = 8;

// A member's id -> a number from 0 to AVATAR_COLOUR_COUNT - 1. The id is mixed in character by
// character, so ids that differ only in their last characters still get different colours.
export function avatarColourIndex(id) {
  let hash = 0;
  for (const character of id) {
    hash = (hash * 31 + character.charCodeAt(0)) % 1000003;
  }
  return hash % AVATAR_COLOUR_COUNT;
}

// "asha" -> "A". An empty name gives "?".
export function initialOf(name) {
  const letters = [...name.trim()];
  return letters.length === 0 ? "?" : letters[0].toUpperCase();
}
