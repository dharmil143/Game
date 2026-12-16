/** Small numeric and collection helpers shared by every module. */

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function round(value: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

export function sum(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/** Record keys in a canonical (sorted) order, so iteration never depends on insertion order. */
export function sortedKeys<K extends string>(record: Readonly<Record<K, unknown>>): K[] {
  return (Object.keys(record) as K[]).sort();
}

/** Look up a key that must exist; fails loudly on a broken invariant instead of returning undefined. */
export function must<T>(record: Readonly<Record<string, T>>, key: string, what = "entry"): T {
  const value = record[key];
  if (value === undefined) throw new Error(`Missing ${what}: ${key}`);
  return value;
}

/** Scale non-negative weights so they sum to 1. All-zero input yields all zeros. */
export function normalize<K extends string>(weights: Readonly<Record<K, number>>): Record<K, number> {
  const keys = sortedKeys(weights);
  const total = sum(keys.map((k) => weights[k]));
  const out = {} as Record<K, number>;
  for (const k of keys) out[k] = total > 0 ? weights[k] / total : 0;
  return out;
}

/**
 * Multinomial-logit update: shift each share's log by `deltas[k]` and renormalise.
 * Shares that are exactly zero stay zero (a party that does not contest stays out).
 */
export function shiftShares<K extends string>(
  shares: Readonly<Record<K, number>>,
  deltas: Readonly<Partial<Record<K, number>>>,
): Record<K, number> {
  const weights = {} as Record<K, number>;
  for (const k of sortedKeys(shares)) {
    const s = shares[k];
    weights[k] = s > 0 ? s * Math.exp(deltas[k] ?? 0) : 0;
  }
  return normalize(weights);
}

/**
 * Hamilton / largest-remainder apportionment of an integer total across weights.
 * Ties on the remainder are broken by key order, keeping the result deterministic.
 */
export function largestRemainder<K extends string>(
  weights: Readonly<Record<K, number>>,
  total: number,
): Record<K, number> {
  const shares = normalize(weights);
  const keys = sortedKeys(shares);
  const out = {} as Record<K, number>;
  const remainders: Array<{ key: K; rem: number }> = [];
  let assigned = 0;
  for (const k of keys) {
    const exact = shares[k] * total;
    out[k] = Math.floor(exact);
    assigned += out[k];
    remainders.push({ key: k, rem: exact - out[k] });
  }
  remainders.sort((a, b) => b.rem - a.rem || (a.key < b.key ? -1 : 1));
  for (let i = 0; i < total - assigned; i++) {
    const r = remainders[i % remainders.length];
    if (r) out[r.key] += 1;
  }
  return out;
}
