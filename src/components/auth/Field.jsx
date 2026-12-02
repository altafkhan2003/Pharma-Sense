import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function Field({
  icon: Icon,
  type = "text",
  value,
  onChange,
  placeholder,
  name,
  required = true,
  autoComplete,
  minLength,
  maxLength,
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const pass = type === "password";
  return (
    <div className="auth-field">
      <label htmlFor={id} className="mb-1 block font-medium">
        {required && (
          <span aria-hidden="true" className="mr-0.5 text-rose-700">
            *
          </span>
        )}
        {placeholder}
      </label>
      <Icon size={15} aria-hidden="true" />
      <input
        required={required}
        id={id}
        name={name}
        autoComplete={
          autoComplete ??
          (pass
            ? "current-password"
            : name === "email"
              ? "username"
              : undefined)
        }
        minLength={minLength}
        maxLength={maxLength}
        type={pass ? (shown ? "text" : "password") : type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={pass ? "input pr-9" : "input"}
      />
      {pass && (
        <button
          type="button"
          onClick={() => setShown((visible) => !visible)}
          className="icon-button absolute bottom-0 right-0"
          aria-label="Toggle password visibility"
          aria-pressed={shown}
        >
          {shown ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      )}
    </div>
  );
}
