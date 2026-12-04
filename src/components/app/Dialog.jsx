import { useEffect, useRef, useState } from "react";
import { shouldConfirmDiscard } from "../../services/preferences";
import { X } from "lucide-react";

export function DialogHeading({ title, description, onClose }) {
  return (
    <div className="dialog-heading">
      <div className="min-w-0">
        <h2 className="break-words">{title}</h2>
        {description && (
          <p className="mt-1 break-words text-sm text-slate-600">
            {description}
          </p>
        )}
      </div>
      <button
        type="button"
        className="icon-button"
        onClick={onClose}
        aria-label="Close"
      >
        <X size={17} />
      </button>
    </div>
  );
}

export function Dialog({
  title,
  close,
  dirty = false,
  busy = false,
  children,
}) {
  const panel = useRef(null);
  const confirmRef = useRef(null);
  const beforeConfirm = useRef(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    const previous = document.activeElement;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (
      panel.current?.querySelector("[data-dialog-autofocus]") ||
      panel.current?.querySelector("input:not([readonly]), select, textarea") ||
      panel.current?.querySelector("button")
    )?.focus();
    return () => {
      document.body.style.overflow = oldOverflow;
      previous?.focus?.();
    };
  }, []);
  useEffect(() => {
    if (confirm) confirmRef.current?.focus();
  }, [confirm]);
  function requestClose() {
    if (busy) return;
    if (dirty && shouldConfirmDiscard()) {
      beforeConfirm.current = document.activeElement;
      setConfirm(true);
    } else close();
  }
  function keyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (confirm) {
        setConfirm(false);
        requestAnimationFrame(() => beforeConfirm.current?.focus());
      } else requestClose();
    }
    if (event.key !== "Tab") return;
    const scope = confirm ? confirmRef.current?.parentElement : panel.current;
    const focusable = [
      ...scope.querySelectorAll(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]",
      ),
    ].filter(
      (item) =>
        item.tabIndex >= 0 &&
        !item.matches(":disabled") &&
        item.getClientRects().length > 0,
    );
    const first = focusable[0],
      last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
      onKeyDown={keyDown}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="contents"
      >
        {children({ requestClose })}
        {confirm && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Discard changes?"
            className="dialog-overlay"
          >
            <div className="dialog-panel max-w-sm">
              <header className="dialog-heading">
                <h2>Discard changes?</h2>
              </header>
              <p className="dialog-body text-sm text-slate-600">
                Your entered work will be lost.
              </p>
              <div className="dialog-actions">
                <button
                  ref={confirmRef}
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setConfirm(false);
                    requestAnimationFrame(() => beforeConfirm.current?.focus());
                  }}
                >
                  Keep editing
                </button>
                <button type="button" className="btn-primary" onClick={close}>
                  Discard
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
