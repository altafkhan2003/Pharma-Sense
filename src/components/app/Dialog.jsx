import { useEffect, useRef, useState } from "react";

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
    let confirmDiscard = true;
    try {
      confirmDiscard =
        JSON.parse(localStorage.getItem("pharmaSensePreferences") || "{}")
          .confirmDiscard !== false;
    } catch {
      /* default to confirmation */
    }
    if (dirty && confirmDiscard) {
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
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]",
      ),
    ].filter((item) => item.offsetParent !== null);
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
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm"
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
            className="fixed inset-0 z-10 grid place-items-center bg-slate-900/50 p-4"
          >
            <div className="card w-full max-w-sm p-6">
              <h2 className="text-lg font-bold">Discard changes?</h2>
              <p className="mt-2 text-sm text-slate-600">
                Your entered work will be lost.
              </p>
              <div className="mt-5 flex justify-end gap-2">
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
