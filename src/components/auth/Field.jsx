import { useId } from "react";
import { PasswordInput } from "../PasswordInput";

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
  const password = type === "password";
  const inputProps = {
    required,
    id,
    name,
    autoComplete:
      autoComplete ??
      (password
        ? "current-password"
        : name === "email"
          ? "username"
          : undefined),
    minLength,
    maxLength,
    value,
    onChange,
    placeholder,
  };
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
      {password ? (
        <PasswordInput label={placeholder} {...inputProps} />
      ) : (
        <input {...inputProps} type={type} className="input" />
      )}
      <Icon size={15} aria-hidden="true" />
    </div>
  );
}
