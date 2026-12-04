import { useEffect, useId, useRef, useState } from "react";
import { Bell, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "./ApiFeedback";

const alerts = [
  ["outOfStock", "Out-of-stock medicines", "/stock?status=out_of_stock"],
  [
    "expiring",
    "Batches expiring within 30 days",
    "/expiry?status=expiring_soon",
  ],
  ["expired", "Expired batches", "/expiry?status=expired"],
];

export function InventoryNotifications() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const container = useRef(null);
  const button = useRef(null);
  const request = useApiData(open ? "/inventory/notifications" : null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event) {
      if (!container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <div
      ref={container}
      className="relative shrink-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false);
          button.current.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="icon-button"
        aria-label="Inventory notifications"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <Bell size={19} aria-hidden="true" />
      </button>
      {open && (
        <section
          id={id}
          aria-label="Inventory alerts"
          className="card absolute right-0 z-40 mt-2 w-56 p-2 shadow-lg sm:w-64"
        >
          <h2 className="px-2 pb-2 pt-1 text-sm font-bold">Inventory alerts</h2>
          <ApiFeedback
            request={request}
            loadingText="Loading inventory alerts…"
          />
          {request.data &&
            alerts.map(([key, label, to]) => (
              <Link
                key={key}
                to={to}
                onClick={() => setOpen(false)}
                className="account-option"
              >
                <span className="min-w-0 flex-1">{label}</span>
                <strong className="tabular-nums">
                  {request.data[key].toLocaleString("en-IN")}
                </strong>
                <ChevronRight size={15} aria-hidden="true" />
              </Link>
            ))}
        </section>
      )}
    </div>
  );
}
