import { createContext, useContext, useEffect, useState } from "react";
import { WorkspaceContent } from "./WorkspaceContent";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import {
  accessToken,
  errorText,
  subscribeToPermissions,
  subscribeToSession,
} from "../../services/api";
import { currentUser, logout } from "../../services/auth";
import { useWrite } from "../../hooks/useWrite";
import { Login } from "../../pages/auth/Login";

const UserContext = createContext(null);

export function useCurrentUser() {
  return useContext(UserContext);
}

export function Protected() {
  const signOut = useWrite();
  const [token, setToken] = useState(accessToken);
  const [sessionError, setSessionError] = useState(null);
  const [validation, setValidation] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(
    () =>
      subscribeToSession((error) => {
        setSessionError(error ? errorText(error) : null);
        setToken(accessToken());
        // Keep an expired session's form state in memory for the same account.
        // Explicit logout and logouts in another tab discard the protected view.
        if (!error && !accessToken()) setValidation(null);
      }),
    [],
  );

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    currentUser(controller.signal)
      .then((user) => {
        if (!controller.signal.aborted) {
          setValidation({ token, attempt, user, authenticated: true });
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted && accessToken() === token) {
          setValidation((previous) => ({
            token,
            attempt,
            error,
            user: previous?.user,
            authenticated: false,
          }));
        }
      });
    return () => controller.abort();
  }, [token, attempt]);

  const user = validation?.user;
  const pathname = useLocation().pathname;
  const validatedToken = validation?.authenticated ? validation.token : null;
  useEffect(() => {
    if (!token || token !== validatedToken) return;
    let controller;
    function revalidate() {
      if (document.visibilityState === "hidden") return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      currentUser(signal)
        .then((latest) => {
          if (signal.aborted || accessToken() !== token) return;
          setValidation((previous) =>
            JSON.stringify(previous?.user) === JSON.stringify(latest)
              ? previous
              : { ...previous, user: latest },
          );
        })
        .catch(() => {
          // API 401 handling clears the token. Temporary errors leave the view intact.
        });
    }
    const stop = subscribeToPermissions(revalidate);
    const interval = window.setInterval(revalidate, 15_000);
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      controller?.abort();
      stop();
      window.clearInterval(interval);
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [token, validatedToken, pathname]);
  if (!token && !user) {
    return <Navigate to="/login" state={{ sessionError }} replace />;
  }
  const current = Boolean(
    token && validation?.token === token && validation.attempt === attempt,
  );
  const authenticated = current && validation.authenticated;
  return (
    <>
      {user && (
        <div
          key={JSON.stringify([user.storeId, user.id])}
          hidden={!authenticated}
          inert={!authenticated || undefined}
        >
          <UserContext.Provider value={user}>
            <WorkspaceContent>
              <Outlet />
            </WorkspaceContent>
          </UserContext.Provider>
        </div>
      )}
      {!token && <Login embeddedError={sessionError} embedded />}
      {token && !authenticated && (
        <div className="grid min-h-dvh place-items-center p-4">
          <section className="card w-full max-w-md space-y-4 p-5">
            {current && validation.error ? (
              <>
                <p role="alert" className="api-error">
                  {errorText(validation.error)}
                </p>
                <div className="flex gap-3">
                  <button
                    className="btn-primary"
                    onClick={() => setAttempt(attempt + 1)}
                  >
                    Retry
                  </button>
                  <button
                    className="btn-secondary"
                    disabled={signOut.saving}
                    onClick={() => signOut.submit(logout, () => {})}
                  >
                    {signOut.saving ? "Ending session…" : "End session"}
                  </button>
                </div>
                {signOut.error && (
                  <p role="alert" className="api-error">
                    {signOut.error}
                  </p>
                )}
              </>
            ) : (
              <p role="status" className="loading-state">
                <span className="loading-spinner" aria-hidden="true" />
                Checking your session…
              </p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
