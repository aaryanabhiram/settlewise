// Registering an account and checking a login. This is where the rules (the email, the
// display name, the password) meet the slow password hashing and the user storage.
//
//   const accounts = createAccountService({ cost });
//   const user = await accounts.register({ email, displayName, password });
//   const user = await accounts.logIn(email, password);       // the user, or null
//
// `cost` is the scrypt cost (see auth/passwords.js); tests use a small one to stay fast.

import { DEFAULT_COST, checkPasswordRules, hashPassword, verifyPassword } from "./auth/passwords.js";
import { createUser, findUserForLogin } from "./db/userRepository.js";
import { normalizeEmail } from "./emails.js";
import { AppError, ErrorCode } from "./errors.js";
import { normalizeName } from "./names.js";

export function createAccountService({ cost = DEFAULT_COST } = {}) {
  // A real-looking stored password that belongs to nobody. A login for an address that has no
  // account is checked against it, so that the answer takes as long as one for a real account
  // and the time does not tell an attacker which addresses are registered.
  let nobodysPassword = null;
  function getNobodysPassword() {
    nobodysPassword ??= hashPassword("this belongs to no account", cost);
    return nobodysPassword;
  }

  return {
    // Creates the account and returns it (without the password). Throws invalid_input for a
    // bad email, name or password, and conflict if the address already has an account.
    async register({ email, displayName, password }) {
      // everything that can be refused is checked before the slow hashing starts
      const normalizedEmail = normalizeEmail(email);
      const name = normalizeName(displayName, "display name");
      checkPasswordRules(password);
      const passwordHash = await hashPassword(password, cost);
      return createUser({ email: normalizedEmail, displayName: name, passwordHash });
    },

    // The user if the email and password match an account, otherwise null. It does not say
    // which of the two was wrong, and it takes about the same time either way.
    async logIn(email, password) {
      let found = null;
      try {
        found = await findUserForLogin(email);
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== ErrorCode.INVALID_INPUT) {
          throw error;
        }
        // not even shaped like an address: there is no such account
      }

      if (found === null) {
        await verifyPassword(typeof password === "string" ? password : "", await getNobodysPassword());
        return null;
      }
      const matches = await verifyPassword(password, found.passwordHash);
      return matches ? found.user : null;
    },
  };
}
