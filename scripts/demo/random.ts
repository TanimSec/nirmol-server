/** The same seed gives the same demo data every time (mulberry32). */
export function createRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
  const between = (min: number, max: number) => min + next() * (max - min);
  return {
    chance: (probability: number) => next() < probability,
    between,
    whole: (min: number, max: number) => Math.floor(between(min, max + 1)),
    pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T,
    /** The first entry about half of the time, so the demo accounts have plenty to show. */
    pickMostlyFirst: <T>(list: readonly T[]) => (next() < 0.4 ? list[0] : list[Math.floor(next() * list.length)]) as T,
  };
}
export type Random = ReturnType<typeof createRandom>;
