// The application shell: provides the API client, shows the page for the current address.

import { ApiContext } from "./ApiContext.js";
import { createApiClient } from "./api/client.js";
import { HOME_LINK, useHashRoute } from "./router.js";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import GroupPage from "./pages/GroupPage.jsx";
import GroupsPage from "./pages/GroupsPage.jsx";

const defaultApi = createApiClient();

// `api` can be replaced in tests.
export default function App({ api = defaultApi }) {
  const route = useHashRoute();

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

  return (
    <ApiContext.Provider value={api}>
      <header className="site-header">
        <h1>
          <a href={HOME_LINK}>Settlewise</a>
        </h1>
      </header>
      <main>
        {/* key: a different page or group starts fresh: no state of the old one is reused,
            and a failure shown for it is cleared */}
        <ErrorBoundary key={`${route.name}-${route.groupId ?? ""}`}>{page}</ErrorBoundary>
      </main>
    </ApiContext.Provider>
  );
}
