import { describe, test, expect } from "vitest";
import { checkLoginForm, checkRegistrationForm, MIN_PASSWORD_LENGTH, MAX_NAME_LENGTH } from "../src/lib/auth.js";

describe("checkLoginForm", () => {
  test("a form with an address and a password has no problems", () => {
    expect(checkLoginForm({ email: "asha@example.com", password: "x" })).toEqual([]);
  });

  test("an address with spaces around it is fine (the server trims it)", () => {
    expect(checkLoginForm({ email: "  asha@example.com ", password: "x" })).toEqual([]);
  });

  test("an address that is not shaped like name@example.com is a problem", () => {
    for (const email of ["", "   ", "asha", "asha@", "@example.com", "asha@example", "a b@example.com", "a@@example.com"]) {
      expect(checkLoginForm({ email, password: "x" }), JSON.stringify(email)).toEqual(["Enter an email address like name@example.com."]);
    }
  });

  test("an empty password is a problem; the length is not checked when logging in (an old password may be short)", () => {
    expect(checkLoginForm({ email: "asha@example.com", password: "" })).toEqual(["Enter your password."]);
    expect(checkLoginForm({ email: "asha@example.com", password: "short" })).toEqual([]);
  });

  test("every problem is listed, address first", () => {
    expect(checkLoginForm({ email: "x", password: "" })).toEqual(["Enter an email address like name@example.com.", "Enter your password."]);
  });
});

describe("checkRegistrationForm", () => {
  const good = { email: "asha@example.com", displayName: "Asha", password: "correct horse battery" };

  test("a good form has no problems", () => {
    expect(checkRegistrationForm(good)).toEqual([]);
  });

  test("the password needs at least 10 characters", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
    expect(checkRegistrationForm({ ...good, password: "123456789" })).toEqual(["Choose a password of at least 10 characters."]);
    expect(checkRegistrationForm({ ...good, password: "1234567890" })).toEqual([]);
  });

  test("the name must not be empty or only spaces, and has a length limit", () => {
    expect(checkRegistrationForm({ ...good, displayName: "" })).toEqual(["Enter the name others will see."]);
    expect(checkRegistrationForm({ ...good, displayName: "    " })).toEqual(["Enter the name others will see."]);
    expect(MAX_NAME_LENGTH).toBe(60);
    expect(checkRegistrationForm({ ...good, displayName: "n".repeat(60) })).toEqual([]);
    expect(checkRegistrationForm({ ...good, displayName: "n".repeat(61) })).toEqual(["The name can have at most 60 characters."]);
  });

  test("the address is checked like in the login form", () => {
    expect(checkRegistrationForm({ ...good, email: "nonsense" })).toEqual(["Enter an email address like name@example.com."]);
  });

  test("all problems are listed together, in the order of the form", () => {
    expect(checkRegistrationForm({ email: "x", displayName: "", password: "short" })).toEqual([
      "Enter an email address like name@example.com.",
      "Enter the name others will see.",
      "Choose a password of at least 10 characters.",
    ]);
  });
});
