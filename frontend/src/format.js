export const title = (id) =>
  id.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase());

export function formatRate(value) {
  if (value !== 0 && Math.abs(value) < 0.01)
    return value.toLocaleString("en-US", { maximumSignificantDigits: 3 });
  return Number(value.toFixed(2)).toLocaleString("en-US");
}
