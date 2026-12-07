// Allocate the full-route pilot fare across stop intervals, rounding up to whole rupees.
export function stageFare(basePaise, stops, from, to) {
  const start = stops.indexOf(from);
  const end = stops.indexOf(to);
  if (!basePaise || start < 0 || end < 0 || start === end) return 0;
  return Math.min(basePaise, 100 * Math.ceil(basePaise * Math.abs(end - start) / (100 * (stops.length - 1))));
}
