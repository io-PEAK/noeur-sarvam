/** A count as plain text: thousands commas, fixed decimals, sign preserved. */
export function formatCount(n: number, decimals: number) {
  "worklet";
  const neg = n < 0;
  const scale = Math.pow(10, decimals);
  const rounded = Math.round(Math.abs(n) * scale) / scale;
  const fixed = decimals > 0 ? rounded.toFixed(decimals) : String(Math.round(rounded));
  const [whole, frac] = fixed.split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const body = frac !== undefined && decimals > 0 ? `${withCommas}.${frac}` : withCommas;
  return neg ? `-${body}` : body;
}
