import { Component, Suspense } from "react";

class WorkspaceErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="grid min-h-dvh place-items-center p-4">
        <section className="card w-full max-w-md space-y-4 p-5">
          <p role="alert">PharmaSense could not load this page.</p>
          <button
            className="btn-primary"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </section>
      </div>
    );
  }
}

export function WorkspaceContent({ children }) {
  return (
    <WorkspaceErrorBoundary>
      <Suspense
        fallback={
          <div className="grid min-h-dvh place-items-center p-4">
            <p role="status" className="loading-state">
              <span className="loading-spinner" aria-hidden="true" />
              Loading page…
            </p>
          </div>
        }
      >
        {children}
      </Suspense>
    </WorkspaceErrorBoundary>
  );
}
