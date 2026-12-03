import { useEffect, useEffectEvent, useId, useRef } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

export function DecimalField({
  label,
  className = "text-sm font-medium",
  min = 0,
  max,
  onValueChange,
  ...inputProps
}) {
  const id = useId();
  const input = useRef(null);

  function move(direction) {
    const current = input.current.valueAsNumber;
    const next =
      Math.round(((Number.isNaN(current) ? 0 : current) + direction) * 100) /
      100;
    onValueChange(String(Math.min(max ?? Infinity, Math.max(min, next))));
  }

  const onWheel = useEffectEvent((event) => {
    const field = input.current;
    if (
      field.ownerDocument.activeElement !== field ||
      field.readOnly ||
      field.matches(":disabled") ||
      event.ctrlKey ||
      event.deltaY === 0
    ) {
      return;
    }
    event.preventDefault();
    move(event.deltaY < 0 ? 1 : -1);
  });

  useEffect(() => {
    const field = input.current;
    const handleWheel = (event) => onWheel(event);
    // A non-passive listener can suppress the browser's native decimal step.
    field.addEventListener("wheel", handleWheel, { passive: false });
    return () => field.removeEventListener("wheel", handleWheel);
  }, []);

  function onKeyDown(event) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    move(event.key === "ArrowUp" ? 1 : -1);
  }

  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      <div className="relative mt-1">
        <input
          {...inputProps}
          id={id}
          ref={input}
          type="number"
          className="input unit-step-input pr-10"
          min={min}
          max={max}
          step="0.01"
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="absolute inset-y-px right-px grid w-8 grid-rows-2 overflow-hidden rounded-r-lg">
          {[
            [1, "Increase", ChevronUp],
            [-1, "Decrease", ChevronDown],
          ].map(([direction, action, Icon]) => (
            <button
              key={direction}
              type="button"
              tabIndex={-1}
              aria-label={`${action} ${inputProps["aria-label"] || label} by 1`}
              aria-controls={id}
              disabled={inputProps.disabled}
              className="grid place-items-center text-slate-600 enabled:hover:bg-brand-50 enabled:hover:text-brand-700"
              onClick={() => {
                input.current.focus();
                move(direction);
              }}
            >
              <Icon size={14} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
