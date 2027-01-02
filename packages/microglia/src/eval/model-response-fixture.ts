/**
 * The recorded model-response fixture contract.
 *
 * The LLM judge in `./grader` has to survive whatever a model returns: well-formed JSON, prose, a
 * response cut off by a token limit, or a parsed object whose numbers sit outside the contract.
 * Those are four different repair paths, and a fixture that only covers the happy shape lets the
 * other three be written blind.
 *
 * The fixture records each response verbatim next to the verdict a strict parser must reach:
 * `accept` for a valid response, `reject` with a stable reason for the other three categories. It is
 * checked in rather than generated at test time so the suite is offline and deterministic, and it
 * carries no provider name, key or endpoint: a recorded response is text, not a call.
 *
 * `checkModelResponseFixture` validates the fixture document itself. It returns path-prefixed
 * problems instead of throwing so one malformed case does not hide the next one.
 */

/** Stable identifier for the recorded-fixture document shape. */
export const MODEL_RESPONSE_SCHEMA = 'microglia.model-responses/1';

/** The four answer shapes a model can produce, from parseable to out of contract. */
export const MODEL_RESPONSE_CATEGORIES = ['valid', 'malformed', 'truncated', 'out-of-bounds'] as const;

/** One recorded answer shape. */
export type ModelResponseCategory = (typeof MODEL_RESPONSE_CATEGORIES)[number];

/** What a strict parser must do with the response. */
export type ModelResponseExpectation =
  | { readonly kind: 'accept' }
  | { readonly kind: 'reject'; readonly reason: string };

/** One recorded model response and the verdict it must produce. */
export type ModelResponseCase = {
  readonly id: string;
  readonly category: ModelResponseCategory;
  readonly response: string;
  readonly expect: ModelResponseExpectation;
};

/** The recorded model-response fixture document. */
export type ModelResponseFixture = {
  readonly schema: string;
  readonly cases: readonly ModelResponseCase[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkCase(value: unknown, path: string, problems: string[], seenIds: Set<string>): void {
  if (!isRecord(value)) {
    problems.push(`${path}: expected an object`);
    return;
  }
  const id = value.id;
  if (typeof id !== 'string' || id.length === 0) {
    problems.push(`${path}.id: expected a non-empty string`);
  } else if (seenIds.has(id)) {
    problems.push(`${path}.id: duplicate case id ${JSON.stringify(id)}`);
  } else {
    seenIds.add(id);
  }
  const category = value.category;
  const categoryKnown =
    typeof category === 'string' && (MODEL_RESPONSE_CATEGORIES as readonly string[]).includes(category);
  if (!categoryKnown) {
    problems.push(`${path}.category: expected one of ${MODEL_RESPONSE_CATEGORIES.join(', ')}`);
  }
  if (typeof value.response !== 'string' || value.response.length === 0) {
    problems.push(`${path}.response: expected a non-empty string`);
  }
  checkExpectation(value.expect, categoryKnown ? (category as ModelResponseCategory) : undefined, path, problems);
}

function checkExpectation(
  value: unknown,
  category: ModelResponseCategory | undefined,
  path: string,
  problems: string[],
): void {
  if (!isRecord(value)) {
    problems.push(`${path}.expect: expected an object`);
    return;
  }
  const kind = value.kind;
  if (kind === 'accept') {
    if (category !== undefined && category !== 'valid') {
      problems.push(`${path}.expect: category ${category} cannot be accepted`);
    }
    if (value.reason !== undefined) problems.push(`${path}.expect.reason: an accepted case carries no reason`);
    return;
  }
  if (kind === 'reject') {
    if (category === 'valid') problems.push(`${path}.expect: a valid case cannot be rejected`);
    if (typeof value.reason !== 'string' || value.reason.length === 0) {
      problems.push(`${path}.expect.reason: expected a non-empty string`);
    }
    return;
  }
  problems.push(`${path}.expect.kind: expected accept or reject`);
}

/**
 * Check a recorded model-response fixture document.
 *
 * `[]` means the document names every category, every case has a unique id, a non-empty response
 * and an expectation that matches its category; otherwise one path-prefixed problem per defect.
 */
export function checkModelResponseFixture(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return ['fixture: expected an object'];
  if (value.schema !== MODEL_RESPONSE_SCHEMA) {
    problems.push(`fixture.schema: expected ${JSON.stringify(MODEL_RESPONSE_SCHEMA)}`);
  }
  if (!Array.isArray(value.cases) || value.cases.length === 0) {
    problems.push('fixture.cases: expected a non-empty array');
    return problems;
  }
  const seenIds = new Set<string>();
  const seenCategories = new Set<string>();
  value.cases.forEach((entry, index) => {
    const path = `fixture.cases[${index}]`;
    if (isRecord(entry) && typeof entry.category === 'string') seenCategories.add(entry.category);
    checkCase(entry, path, problems, seenIds);
  });
  for (const category of MODEL_RESPONSE_CATEGORIES) {
    if (!seenCategories.has(category)) problems.push(`fixture.cases: no case covers ${category}`);
  }
  return problems;
}
