function parseDisplayDate(value) {
  if (value == null || (typeof value === "string" && !value.trim())) return new Date(NaN);
  // SQLite CURRENT_TIMESTAMP values are UTC and omit the timezone suffix.
  const normalized = typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(" ", "T")}Z` : value;
  return new Date(normalized);
}

export function formatDateTime(value, format = "local") {
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  if (format === "utc") {
    return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }

  return date.toLocaleString();
}

export function formatDate(value, format = "local") {
  const date = parseDisplayDate(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return format === "utc"
    ? `${date.toISOString().slice(0, 10)} UTC`
    : date.toLocaleDateString();
}
