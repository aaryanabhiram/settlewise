// The screen for people who are not logged in: log in, or create an account (which also logs in).

import { useId, useState } from "react";
import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import { checkLoginForm, checkRegistrationForm } from "../lib/auth.js";
import ErrorBanner, { ProblemList } from "../components/ErrorBanner.jsx";

export default function AuthPage({ onSignedIn }) {
  const api = useApi();
  const uid = useId();
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [problems, setProblems] = useState([]);
  const action = useAction();

  const registering = mode === "register";

  function switchMode() {
    setMode(registering ? "login" : "register");
    setProblems([]);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const found = registering ? checkRegistrationForm({ email, displayName, password }) : checkLoginForm({ email, password });
    if (found.length > 0) {
      setProblems(found);
      return;
    }
    setProblems([]);
    const result = await action.run(() => (registering ? api.register({ email, displayName, password }) : api.login(email, password)));
    if (result.ok) {
      onSignedIn(result.value);
    }
  }

  return (
    <section className="narrow-page">
      <h2>{registering ? "Create your account" : "Log in"}</h2>
      <p className="hint">
        {registering
          ? "Groups belong to people, so you need an account to start one or to be added to one."
          : "Log in to see your groups."}
      </p>
      <form onSubmit={handleSubmit} className="card" aria-label={registering ? "Create an account" : "Log in"} noValidate>
        <div className="field">
          <label htmlFor={`${uid}-email`}>Email</label>
          <input id={`${uid}-email`} type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        {registering && (
          <div className="field">
            <label htmlFor={`${uid}-name`}>Your name</label>
            <input id={`${uid}-name`} autoComplete="name" value={displayName} maxLength={60} onChange={(event) => setDisplayName(event.target.value)} />
          </div>
        )}
        <div className="field">
          <label htmlFor={`${uid}-password`}>Password</label>
          <input
            id={`${uid}-password`}
            type="password"
            autoComplete={registering ? "new-password" : "current-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {registering && <span className="hint">At least 10 characters. A few random words make a good password.</span>}
        </div>
        <ProblemList problems={problems} />
        <ErrorBanner error={action.error} />
        <div className="actions">
          <button type="submit" disabled={action.busy}>
            {action.busy ? "Please wait…" : registering ? "Create account" : "Log in"}
          </button>
          <button type="button" onClick={switchMode}>
            {registering ? "I already have an account" : "Create an account instead"}
          </button>
        </div>
      </form>
    </section>
  );
}
