const hundredths = (value: number) => Math.round(value * 100);

/**
 * Weight in hundredths of a kg times price in poisha, rounded once per line.
 * Whole numbers avoid errors such as 0.1 + 0.2.
 */
export function calculateFee(lines: { kg: number; pricePerKg: number }[]) {
  const poisha = lines.reduce(
    (sum, line) => sum + Math.round((hundredths(line.kg) * hundredths(line.pricePerKg)) / 100),
    0,
  );
  return poisha / 100;
}

/** Compares two-decimal amounts without float noise. */
export const sameAmount = (a: number, b: number) => hundredths(a) === hundredths(b);

export const addAmounts = (...values: number[]) =>
  values.reduce((sum, value) => sum + hundredths(value), 0) / 100;
