// Shows an error to the user. role="alert" makes screen readers announce it.

export default function ErrorBanner({ error }) {
  if (!error) {
    return null;
  }
  return (
    <p role="alert" className="error">
      {error.message}
    </p>
  );
}

// Several messages at once (the form's own checks).
export function ProblemList({ problems }) {
  if (problems.length === 0) {
    return null;
  }
  return (
    <ul role="alert" className="error problems">
      {problems.map((problem) => (
        <li key={problem}>{problem}</li>
      ))}
    </ul>
  );
}
