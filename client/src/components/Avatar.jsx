// A round badge with the first letter of a member's name. It only decorates: the name is
// always written next to it, so screen readers skip it.

import { avatarColourIndex, initialOf } from "../lib/avatars.js";

export default function Avatar({ id, name, size = "normal" }) {
  return (
    <span className={`avatar avatar-${avatarColourIndex(id)} avatar-${size}`} aria-hidden="true">
      {initialOf(name)}
    </span>
  );
}
