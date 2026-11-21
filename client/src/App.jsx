// The application shell: provides the API client and the login, shows the page for the current
// address (or the login screen when nobody is logged in).

import { ApiContext } from "./ApiContext.js";
import { SessionContext } from "./SessionContext.js";
import { createApiClient } from "./api/client.js";
import { useAction } from "./hooks/useAction.js";
import { useLoginState } from "./hooks/useLoginState.js";
import { useTheme } from "./hooks/useTheme.js";
import { HOME_LINK, goTo, useHashRoute } from "./router.js";
import ErrorBanner from "./components/ErrorBanner.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import AuthPage from "./pages/AuthPage.jsx";
import GroupPage from "./pages/GroupPage.jsx";
import GroupsPage from "./pages/GroupsPage.jsx";

const defaultApi = createApiClient();

// `api` can be replaced in tests.
export default function App({ api = defaultApi }) {
  const route = useHashRoute();
  const { theme, toggle } = useTheme();
  const login = useLoginState(api);
  const logoutAction = useAction();

  async function logOut() {
    const result = await logoutAction.run(() => api.logout());
    if (result.ok) {
      login.signOut();
      goTo(HOME_LINK); // the next person to log in starts at the list of groups
    }
  }

  let page;
  if (route.name === "groups") {
    page = <GroupsPage />;
  } else if (route.name === "group") {
    page = <GroupPage groupId={route.groupId} />;
  } else {
    page = (
      <p>
        That page does not exist. <a href={HOME_LINK}>Go to your groups.</a>
      </p>
    );
  }

  let content;
  if (login.status === "loading") {
    content = <p role="status">Loading…</p>;
  } else if (login.status === "error") {
    content = (
      <div>
        <ErrorBanner error={login.error} />
        <button type="button" onClick={login.retry}>
          Try again
        </button>
      </div>
    );
  } else if (login.status === "anonymous") {
    content = <AuthPage onSignedIn={login.signIn} />;
  } else {
    // key: a different page or group starts fresh: no state of the old one is reused,
    // and a failure shown for it is cleared
    content = <ErrorBoundary key={`${route.name}-${route.groupId ?? ""}`}>{page}</ErrorBoundary>;
  }

  return (
    <ApiContext.Provider value={api}>
      <SessionContext.Provider value={{ user: login.user, expire: login.expire }}>
        <header className="site-header">
          <div className="site-header-inner">
            <h1>
              <a href={HOME_LINK}>
                <span className="brand-mark" aria-hidden="true">
                  ₹
                </span>
                Settlewise
              </a>
            </h1>
            <div className="header-actions">
              {login.status === "signedIn" && (
                <>
                  <span className="user-name">{login.user.displayName}</span>
                  <button type="button" className="small" disabled={logoutAction.busy} onClick={logOut}>
                    Log out
                  </button>
                </>
              )}
              <button type="button" className="theme-toggle" onClick={toggle}>
                {theme === "dark" ? "☀️ Light" : "🌙 Dark"}
              </button>
            </div>
          </div>
        </header>
        <main>
          <ErrorBanner error={logoutAction.error} />
          {content}
        </main>
      </SessionContext.Provider>
    </ApiContext.Provider>
  );
}
