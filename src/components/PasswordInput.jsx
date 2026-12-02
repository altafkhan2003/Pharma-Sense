import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordInput({ label, className, ...inputProps }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className={className ? `relative ${className}` : "relative"}>
      <input
        {...inputProps}
        type={visible ? "text" : "password"}
        className="input pr-11"
      />
      <button
        type="button"
        className="icon-button absolute inset-y-px right-px h-auto"
        aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
        aria-controls={inputProps.id}
        disabled={inputProps.disabled}
        onClick={() => setVisible((previous) => !previous)}
      >
        {visible ? (
          <EyeOff size={16} aria-hidden="true" />
        ) : (
          <Eye size={16} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
