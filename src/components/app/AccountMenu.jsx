import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { identity, logout } from "../../services/auth";
import { useWrite } from "../../hooks/useWrite";
import { Dialog, DialogHeading } from "./Dialog";

export function AccountMenu({ user }) {
  const [open, setOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const signOut = useWrite();
  const id = useId();
  const container = useRef(null);
  const trigger = useRef(null);
  const navigate = useNavigate();
  const { fullName, initials } = identity(user);

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event) {
      if (!container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  return (
    <>
      <div
        ref={container}
        className="relative shrink-0"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setOpen(false);
        }}
        onKeyDown={(event) => {
          if (open && event.key === "Escape") {
            event.stopPropagation();
            setOpen(false);
            trigger.current.focus();
          }
        }}
      >
        <button
          ref={trigger}
          type="button"
          aria-label={`Account menu for ${fullName}`}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
          className="account-trigger"
        >
          <span aria-hidden="true" className="account-avatar">
            {initials}
          </span>
          <span className="hidden min-w-0 max-w-48 leading-tight md:block">
            <strong className="block truncate text-sm">{fullName}</strong>
            <small className="capitalize text-slate-600">{user?.role}</small>
          </span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className="hidden text-slate-600 lg:block"
          />
        </button>
        {open && (
          <div
            id={id}
            className="card absolute right-0 z-40 mt-1 w-40 p-1 shadow-lg"
          >
            <Link
              to="/profile"
              className="account-option"
              onClick={() => setOpen(false)}
            >
              <UserRound size={15} aria-hidden="true" />
              Profile
            </Link>
            <button
              type="button"
              className="account-option"
              onClick={() => {
                trigger.current.focus();
                setOpen(false);
                setConfirmLogout(true);
              }}
            >
              <LogOut size={15} aria-hidden="true" />
              Logout
            </button>
          </div>
        )}
      </div>
      {confirmLogout && (
        <Dialog
          title="Log out?"
          close={() => setConfirmLogout(false)}
          busy={signOut.saving}
        >
          {({ requestClose }) => (
            <section className="dialog-panel max-w-sm">
              <DialogHeading title="Log out?" onClose={requestClose} />
              <p className="dialog-body">
                You’ll need to sign in again to access Pharma Sense.
              </p>
              {signOut.error && (
                <p role="alert" className="api-error mx-5">
                  {signOut.error}
                </p>
              )}
              <div className="dialog-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={requestClose}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={signOut.saving}
                  onClick={() =>
                    signOut.submit(logout, () =>
                      navigate("/login", { replace: true }),
                    )
                  }
                >
                  {signOut.saving ? "Ending session…" : "Log out"}
                </button>
              </div>
            </section>
          )}
        </Dialog>
      )}
    </>
  );
}
