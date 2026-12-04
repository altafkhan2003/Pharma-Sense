export function toCsv(headers, rows) {
  const escape = (value) => {
    const string = String(value ?? "");
    const safe =
      typeof value === "string" && /^(?:[\t\r\n]|\s*[=+@-])/.test(string)
        ? `'${string}`
        : string;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [headers, ...rows]
    .map((row) => row.map(escape).join(","))
    .join("\r\n");
}
export function exportCsv(filename, headers, rows) {
  const csv = toCsv(headers, rows);
  downloadBlob(
    filename,
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
  );
}

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
