import { describe, expect, it } from "vitest";
import { addAmounts, calculateFee, sameAmount } from "../src/lib/money.js";

describe("money", () => {
  it("multiplies weight by price for each line", () => {
    expect(calculateFee([{ kg: 9.5, pricePerKg: 15 }, { kg: 14, pricePerKg: 12 }])).toBe(310.5);
  });

  it("rounds each line to the nearest poisha", () => {
    expect(calculateFee([{ kg: 0.33, pricePerKg: 12.55 }])).toBe(4.14);
    expect(calculateFee([{ kg: 1.15, pricePerKg: 1.1 }])).toBe(1.27);
  });

  it("does not collect float errors", () => {
    expect(calculateFee(Array.from({ length: 10 }, () => ({ kg: 0.1, pricePerKg: 1 })))).toBe(1);
    expect(sameAmount(0.1 + 0.2, 0.3)).toBe(true);
    expect(addAmounts(0.1, 0.2)).toBe(0.3);
  });
});
