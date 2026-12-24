export function firstDailyValue(daily, key) {
  const values = daily?.[key];
  return Array.isArray(values) ? values[0] : null;
}

export function firstAvailable(source, keys) {
  for (const key of keys) {
    const value = source?.[key];
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
