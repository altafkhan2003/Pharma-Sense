import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function Field({
  icon: Icon,
  type = "text",
  value,
  onChange,
  placeholder,
  name,
  required = true,
}) {
  const [shown, setShown] = useState(false);
  const pass = type === "password";
  return (
    <div className="relative">
      <Icon className="absolute left-3 top-3 text-slate-400" size={19} />
      <input
        required={required}
        aria-label={placeholder}
        name={name}
        type={pass ? (shown ? "text" : "password") : type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="input pl-10 pr-10"
      />
      {pass && (
        <button
          type="button"
          onClick={() => setShown((visible) => !visible)}
          className="absolute right-3 top-3 text-slate-400"
          aria-label="Toggle password visibility"
          aria-pressed={shown}
        >
          {shown ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      )}
    </div>
  );
}
