// Shows "Loading", the error with a retry button, or the loaded data (given to `children`).
//
//   <LoadState load={groups}>{(data) => <GroupList groups={data} />}</LoadState>

import ErrorBanner from "./ErrorBanner.jsx";

export default function LoadState({ load, children }) {
  if (load.status === "error") {
    return (
      <div>
        <ErrorBanner error={load.error} />
        <button type="button" onClick={load.reload}>
          Try again
        </button>
      </div>
    );
  }
  if (load.data === null) {
    return <p role="status">Loading…</p>;
  }
  return children(load.data);
}
