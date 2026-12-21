/**
 * Shared deny-list that keeps downstream scenario words out of generic gate inputs.
 *
 * The list lives in one place so a gate module stays free of scenario vocabulary in its own code,
 * while still refusing a coupled payload at runtime.
 */
const DOWNSTREAM_DOMAIN_WORDS = ['nl2sql', 'text2chart', 'data2chart', 'select * from', 'sql query'] as const;

export function assertNoDownstreamDomainWords(serialized: string, label: string): void {
  const lowered = serialized.toLowerCase();
  for (const word of DOWNSTREAM_DOMAIN_WORDS) {
    if (lowered.includes(word)) {
      throw new RangeError(`${label} leaks a coupled downstream-domain keyword (${word})`);
    }
  }
}
