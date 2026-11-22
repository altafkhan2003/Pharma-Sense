import { useRef, useState } from "react";
import { errorText } from "../services/api";

export function useWrite() {
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(request, onSaved) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await request();
      onSaved(result);
    } catch (error) {
      setError(errorText(error));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return { submit, saving, error, setError };
}
