// Checking the login and registration forms before anything is sent. Like the other form checks,
// these only save a round trip and give messages in the user's words: the server checks everything
// again and has the final word. The rules mirror the server's (an address shaped like
// name@example.com, a display name that is not empty, a password of at least 10 characters).

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_NAME_LENGTH = 60;

const LOOKS_LIKE_AN_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailProblem(email) {
  return LOOKS_LIKE_AN_EMAIL.test(email.trim()) ? null : "Enter an email address like name@example.com.";
}

// { email, password } -> a list of problems (empty when the form is fine).
export function checkLoginForm({ email, password }) {
  const problems = [];
  if (emailProblem(email) !== null) problems.push(emailProblem(email));
  if (password === "") problems.push("Enter your password.");
  return problems;
}

// { email, displayName, password } -> a list of problems (empty when the form is fine).
export function checkRegistrationForm({ email, displayName, password }) {
  const problems = [];
  if (emailProblem(email) !== null) problems.push(emailProblem(email));
  const name = displayName.trim();
  if (name === "") {
    problems.push("Enter the name others will see.");
  } else if (name.length > MAX_NAME_LENGTH) {
    problems.push(`The name can have at most ${MAX_NAME_LENGTH} characters.`);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    problems.push(`Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  return problems;
}
