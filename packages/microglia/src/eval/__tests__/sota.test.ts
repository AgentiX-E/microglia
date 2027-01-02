import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@agentix-e/microglia';
import {
  ARM_STANDING,
  HOUSE_CONVENTIONS,
  GenerationCache,
  OPTIONAL_ARMS,
  PROMPT_VERSION,
  CONTRASTS,
  armPairBetween,
  armPairsAgainstFull,
  armCoverageGate,
  armCoverageOf,
  targetedLooIndex,
  buildValidityGates,
  ceilingAmong,
  contrastTable,
  priorScopeOf,
  samplingSpecOf,
  canonicalRows,
  conventionOf,
  extractSql,
  failureKind,
  judgeScalar,
  matches,
  mentionsAny,
  mismatchNote,
  relevanceSplit,
  sqlIdentifiers,
  parseArms,
  anchorPromptFor,
  doseMatchedDrop,
  EVIDENCE_LABEL,
  evidenceBlockOf,
  rawEventBlock,
  renderRawPack,
  rawEventVerbatim,
  promptFor,
  retryPromptFor,
  retrySubset,
  schemaLinkSplit,
  reportedSql,
  looIndex,
  type GateInput,
} from '../sota.js';

const NO_CONVENTION = undefined;

describe('conventionOf', () => {
  it('treats the empty name as "no convention"', () => {
    expect(conventionOf('')).toBeUndefined();
    expect(conventionOf('   ')).toBeUndefined();
  });

  it('resolves a known convention, ignoring surrounding whitespace', () => {
    expect(conventionOf('thousands')).toBe('thousands');
    expect(conventionOf(' round10 ')).toBe('round10');
  });

  it('refuses an unknown name instead of silently running the plain lane', () => {
    expect(conventionOf('millions')).toBeUndefined();
    // A name that is a prototype key must not resolve through the prototype chain.
    expect(conventionOf('toString')).toBeUndefined();
  });
});

describe('the two house conventions', () => {
  it('scales thousands, and is defined for every numeric answer', () => {
    const spec = HOUSE_CONVENTIONS.thousands;
    expect(spec.transform(2_500_000)).toBe(2500);
    expect(spec.transform(2_500_400)).toBe(2500.4);
    // The subset is "one row, one numeric column", not "at least a thousand": a
    // convention that reports in thousands is defined for 999 and for 5.
    expect(spec.applies(999)).toBe(true);
    expect(spec.applies(5)).toBe(true);
    expect(spec.applies(-1000)).toBe(true);
    expect(spec.transform(5)).toBe(0.005);
  });

  it('rounds to ten for every numeric answer', () => {
    const spec = HOUSE_CONVENTIONS.round10;
    expect(spec.transform(1234)).toBe(1230);
    expect(spec.transform(4)).toBe(0);
    expect(spec.applies(0)).toBe(true);
  });

  it('rewrites the gold query so the expected value is what the workspace reports', () => {
    expect(HOUSE_CONVENTIONS.thousands.sql('SELECT 1')).toBe('SELECT ROUND((SELECT 1) / 1000.0, 3)');
    expect(HOUSE_CONVENTIONS.round10.sql('SELECT 1')).toBe('SELECT ROUND((SELECT 1) / 10.0) * 10');
  });
});

describe('judgeScalar', () => {
  it('accepts a value that matches at the stated precision', () => {
    expect(judgeScalar(2500, 2500)).toBe(true);
    expect(judgeScalar(2500.0000001, 2500)).toBe(true);
  });

  it('rejects a different value, and any answer the convention cannot define', () => {
    expect(judgeScalar(2501, 2500)).toBe(false);
    expect(judgeScalar(undefined, 2500)).toBe(false);
  });

  it('rejects when the question has no expected value', () => {
    expect(judgeScalar(2500, undefined)).toBe(false);
  });
});

describe('reportedSql', () => {
  it('leaves the statement alone when the workspace has no convention', () => {
    expect(reportedSql('SELECT 1;', NO_CONVENTION)).toBe('SELECT 1;');
  });

  it('strips the trailing terminator before wrapping, so the wrapper stays one statement', () => {
    expect(reportedSql('SELECT 1;\n', HOUSE_CONVENTIONS.round10)).toBe('SELECT ROUND((SELECT 1) / 10.0) * 10');
    expect(reportedSql('  SELECT 1  ', HOUSE_CONVENTIONS.round10)).toBe('SELECT ROUND((SELECT 1) / 10.0) * 10');
  });
});

describe('extractSql', () => {
  it('prefers a fenced block and drops the terminator', () => {
    expect(extractSql('```sql\nSELECT 1;\n```')).toBe('SELECT 1');
    expect(extractSql('```\nSELECT 2\n```')).toBe('SELECT 2');
  });

  it('accepts an unfenced statement, taking the first line that starts one', () => {
    expect(extractSql('SELECT 3')).toBe('SELECT 3');
    expect(extractSql('Here is the query:\nSELECT 4')).toBe('SELECT 4');
    expect(extractSql('WITH x AS (SELECT 1) SELECT * FROM x')).toBe('WITH x AS (SELECT 1) SELECT * FROM x');
  });

  it('strips line and block comments before looking for the statement', () => {
    expect(extractSql('-- note\n-- again\nSELECT 5')).toBe('SELECT 5');
    expect(extractSql('/* note */\nSELECT 6')).toBe('SELECT 6');
    expect(extractSql('```sql\n-- note\nSELECT 7\n```')).toBe('SELECT 7');
  });

  it('returns undefined when there is nothing to run', () => {
    expect(extractSql('')).toBeUndefined();
    expect(extractSql('   \n  ')).toBeUndefined();
    expect(extractSql('```sql\n\n```')).toBeUndefined();
    expect(extractSql('I cannot answer that.')).toBeUndefined();
    expect(extractSql('-- only a comment\n')).toBeUndefined();
  });

  it('handles unclosed fences and block comments, and uppercase or underscored prefixes', () => {
    expect(extractSql('`````')).toBeUndefined();
    expect(extractSql('/* unclosed\nSELECT 8')).toBe('SELECT 8');
    expect(extractSql('select')).toBe('select');
    expect(extractSql('select1 from t')).toBeUndefined();
    expect(extractSql('with_x')).toBeUndefined();
    expect(extractSql('SELECT_FROM t')).toBeUndefined();
    expect(extractSql('here\n   SELECT 9')).toBe('SELECT 9');
  });

  it('keeps a statement that spans lines, and trims trailing newlines', () => {
    expect(extractSql('```sql\nSELECT a,\n  b\nFROM t;\n```\n')).toBe('SELECT a,\n  b\nFROM t');
  });
});

describe('canonicalRows', () => {
  it('orders columns so a different column order compares equal', () => {
    expect(canonicalRows([{ b: 1, a: 2 }])).toEqual(canonicalRows([{ a: 2, b: 1 }]));
    expect(canonicalRows([{ b: 1, a: 2 }])[0]).toBe('[2,1]');
  });

  it('orders rows so a different row order compares equal', () => {
    expect(canonicalRows([{ a: 2 }, { a: 1 }])).toEqual(['[1]', '[2]']);
  });

  it('rounds floats to six decimals and keeps integers exact', () => {
    expect(canonicalRows([{ a: 1.23456789 }])[0]).toBe('[1.234568]');
    expect(canonicalRows([{ a: 7 }])[0]).toBe('[7]');
  });

  it('maps null, undefined and strings without inventing equality', () => {
    expect(canonicalRows([{ a: null }])[0]).toBe('[null]');
    expect(canonicalRows([{ a: undefined }])[0]).toBe('[null]');
    expect(canonicalRows([{ a: 'x' }])[0]).toBe('["x"]');
    // A string that looks like a number is not the number.
    expect(canonicalRows([{ a: '7' }])[0]).not.toBe(canonicalRows([{ a: 7 }])[0]);
  });
});

describe('matches', () => {
  it('requires the same multiset', () => {
    expect(matches(['[1]', '[2]'], ['[1]', '[2]'])).toBe(true);
    expect(matches(['[1]', '[2]'], ['[1]'])).toBe(false);
    expect(matches([], [])).toBe(true);
  });

  it('postpones ordering to the caller: two unsorted lists are not equal', () => {
    expect(matches(['[2]', '[1]'], ['[1]', '[2]'])).toBe(false);
  });

  it('keeps counting duplicates under the multiset reading, which is the default', () => {
    // The default has to stay the multiset reading: every number this lane published was
    // scored that way, and a silent change of criterion would make the next run
    // incomparable with the last while calling itself an improvement.
    expect(matches(['[1]', '[1]'], ['[1]'])).toBe(false);
    expect(matches(['[1]', '[1]'], ['[1]'], 'multiset')).toBe(false);
  });

  it('collapses duplicates under the set reading', () => {
    expect(matches(['[1]', '[1]'], ['[1]'], 'set')).toBe(true);
    expect(matches(['[1]', '[1]', '[2]'], ['[2]', '[1]'], 'set')).toBe(true);
  });

  it('still separates different values under the set reading', () => {
    expect(matches(['[1]', '[2]'], ['[1]', '[3]'], 'set')).toBe(false);
    expect(matches(['[1]'], ['[1]', '[2]'], 'set')).toBe(false);
    expect(matches([], [])).toBe(true);
  });

  it('agrees with itself on inputs that carry no duplicates', () => {
    // The two readings can only differ on duplicate rows, so a set that has none is the
    // control: any disagreement there would be a bug in one of the two branches.
    const cases: [string[], string[]][] = [
      [['[1]', '[2]'], ['[1]', '[2]']],
      [['[1]'], ['[2]']],
      [['[1]'], []],
      [[], []],
    ];
    for (const [left, right] of cases) {
      expect(matches(left, right, 'set')).toBe(matches(left, right, 'multiset'));
    }
  });
});

describe('parseArms', () => {
  it('accepts every arm the package declares, one name at a time', () => {
    // The regression this exists for: `full-validated` was added to a lane's local copy
    // of the union, compiled there, and was rejected by this function at runtime — a
    // dispatch failed two seconds in with "Unknown arm". Every declared name is now
    // proved selectable.
    for (const arm of OPTIONAL_ARMS) {
      expect([...parseArms(arm)]).toEqual(['none', 'full', arm]);
    }
  });

  it('defaults to every optional arm plus the two required ones', () => {
    const arms = parseArms(undefined);
    expect([...arms].sort()).toEqual([
      'anchor-blank',
      'anchor-hold',
      'chars-150',
      'chars-1800',
      'chars-2400',
      'chars-300',
      'chars-600',
      'chars-900',
      'chars-proc-600',
      'critique',
      'duplicate',
      'examples',
      'full',
      'full-accepted',
      'full-advisory',
      'full-aggregate',
      'full-anchored',
      'full-anchored-conditional',
      'full-anchored-hold',
      'full-asked',
      'full-cleared',
      'full-cleared-sampled',
      'full-consolidated',
      'full-corroborated',
      'full-declarative',
      'full-grounded',
      'full-late',
      'full-lexicon',
      'full-narrow',
      'full-noevidence',
      'full-one',
      'full-onretry',
      'full-plain',
      'full-procedural',
      'full-prohibitive',
      'full-raw',
      'full-raw-shuffled',
      'full-reconstructed',
      'full-reconstructed-shuffled',
      'full-repair',
      'full-repair-onretry',
      'full-repair-transferred',
      'full-repair-verified',
      'full-sampled',
      'full-shuffled',
      'full-transferred',
      'full-validated',
      'full-verified',
      'gated',
      'gen-decompose',
      'gen-plan',
      'linked',
      'linked-additive',
      'loo',
      'm-schema',
      'none',
      'none-advisory',
      'none-noevidence',
      'none-replica',
      'oracle',
      'pruned',
      'recall-order',
      'retry-blank',
      'retry-keyed',
      'retry-values',
      'sample-10-exec',
      'sample-10-first',
      'sample-10-oracle',
      'sample-3',
      'sample-3-exec',
      'sample-3-first',
      'sample-3-model',
      'sample-3-oracle',
      'sample-3-random',
      'sample-5',
      'sample-5-assert',
      'sample-5-exec',
      'sample-5-first',
      'sample-5-model',
      'sample-5-oracle',
      'sample-5-prior',
      'sample-5-prior-shape',
      'sample-5-random',
      'sample-5-shape',
      'sample-5-value',
      'stated',
      'values',
      'wrong-scope',
    ]);
  });

  it('leaves the direct prompt byte-identical when no generator is named', () => {
    // Every published number was produced by this string. A generator that changed it by default
    // would move the baseline under every comparison in the file, so the default is the old text.
    const base = {
      question: 'Q',
      evidence: 'E',
      ddl: 'DDL',
      pack: '',
      stated: false,
      convention: undefined,
    };
    expect(promptFor({ ...base, generator: 'direct' })).toBe(promptFor(base));
  });

  it("labels a block of definitions as what the question's terms denote", () => {
    const prompt = promptFor({
      question: 'What is the eligible free rate?',
      evidence: '',
      ddl: 'DDL',
      pack: '- "eligible free rate": free meal count over enrollment',
      stated: false,
      convention: undefined,
      packKind: 'lexicon',
    });
    expect(prompt).toContain('What the terms in this question are known to denote');
    // The rule heading would tell a reader to apply the block to the whole question, which is the
    // reading this grain exists to make impossible.
    expect(prompt).not.toContain('Workspace conventions learned from earlier corrections:');
  });

  it('tells a retry to read a definitional block as definitions', () => {
    const prompt = retryPromptFor({
      question: 'What is the eligible free rate?',
      evidence: '',
      ddl: 'DDL',
      attempt: 'SELECT 1',
      failure: 'no rows',
      pack: '- "eligible free rate": free meal count over enrollment',
      packKind: 'lexicon',
    });
    expect(prompt).toContain('Each item states what a term in this question denotes here');
    expect(prompt).toContain('must be used with that reading');
  });

  it('asks the plan generator for the columns, the grain and the filters before the query', () => {
    const prompt = promptFor({
      question: 'Q',
      evidence: '',
      ddl: 'DDL',
      pack: '',
      stated: false,
      convention: undefined,
      generator: 'plan',
    });
    expect(prompt).toContain('the grain of one row');
    expect(prompt).toContain('every filter');
    // The contract that keeps `extractSql` unambiguous: the reasoning is unfenced, the query is not.
    expect(prompt).toContain('as plain text, outside any fence');
  });

  it('asks the decompose generator to split the question before answering it', () => {
    const prompt = promptFor({
      question: 'Q',
      evidence: '',
      ddl: 'DDL',
      pack: '',
      stated: false,
      convention: undefined,
      generator: 'decompose',
    });
    expect(prompt).toContain('sub-questions');
    expect(prompt).toContain('as plain text, outside any fence');
  });

  it('keeps the schema and the question in every generator prompt', () => {
    for (const generator of ['direct', 'plan', 'decompose'] as const) {
      const prompt = promptFor({
        question: 'Which district has the largest area',
        evidence: 'the area is in square kilometres',
        ddl: 'CREATE TABLE district (id INTEGER)',
        pack: '',
        stated: false,
        convention: undefined,
        generator,
      });
      expect(prompt).toContain('CREATE TABLE district (id INTEGER)');
      expect(prompt).toContain('Question: Which district has the largest area');
      expect(prompt).toContain('the area is in square kilometres');
    }
  });

  it('keeps none and full even when the caller lists nothing', () => {
    expect([...parseArms('')].sort()).toEqual(['full', 'none']);
  });

  it('accepts a subset, with whitespace and empty entries', () => {
    expect([...parseArms(' gated , oracle ,')].sort()).toEqual(['full', 'gated', 'none', 'oracle']);
  });

  it('refuses an arm it does not implement, and says which ones exist', () => {
    expect(() => parseArms('gated,oracle2')).toThrow(RangeError);
    expect(() => parseArms('gated,oracle2')).toThrow(/Unknown arm 'oracle2'/);
  });

  it('covers every documented arm', () => {
    // The table is checked against the union at compile time, so this cannot catch an
    // omission — it catches a change. Adding an arm has to touch this list, which puts
    // the decision somewhere a reviewer sees it rather than inside a `Record` literal.
    expect([...OPTIONAL_ARMS]).toEqual([
      'full-narrow',
      'full-plain',
      'full-advisory',
      'none-advisory',
      'full-prohibitive',
      'full-corroborated',
      'full-one',
      'full-accepted',
      'full-grounded',
      'full-declarative',
      'full-aggregate',
      'full-sampled',
      'full-onretry',
      'full-repair',
      'full-repair-onretry',
      'retry-blank',
      'full-late',
      'full-anchored',
      'full-anchored-conditional',
      'full-anchored-hold',
      'anchor-hold',
      'anchor-blank',
      'full-validated',
      'full-cleared',
      'full-cleared-sampled',
      'full-raw',
      'full-raw-shuffled',
      'none-noevidence',
      'full-noevidence',
      'critique',
      'gated',
      'duplicate',
      'wrong-scope',
      'stated',
      'oracle',
      'chars-150',
      'chars-300',
      'chars-600',
      'chars-900',
      'chars-1800',
      'chars-2400',
      'none-replica',
      'full-asked',
      'full-procedural',
      'full-lexicon',
      'chars-proc-600',
      'loo',
      'pruned',
      'retry-keyed',
      'retry-values',
      'sample-3',
      'sample-5',
      'sample-5-first',
      'sample-5-random',
      'sample-5-oracle',
      'sample-3-first',
      'sample-3-random',
      'sample-3-oracle',
      'sample-3-model',
      'sample-3-exec',
      'sample-5-exec',
      'sample-5-shape',
      'sample-5-value',
      'sample-5-prior',
      'sample-5-prior-shape',
      'sample-5-assert',
      'sample-5-model',
      'sample-10-first',
      'sample-10-oracle',
      'sample-10-exec',
      'values',
      'm-schema',
      'gen-plan',
      'gen-decompose',
      'linked',
      'linked-additive',
      'recall-order',
      'examples',
      'full-verified',
      'full-shuffled',
      'full-consolidated',
      'full-reconstructed',
      'full-reconstructed-shuffled',
      'full-transferred',
      'full-repair-verified',
      'full-repair-transferred',
    ]);
  });

  it('accepts the scope-widening arm, which is a pack built from the same corrections', () => {
    expect([...parseArms('full-narrow')].sort()).toEqual(['full', 'full-narrow', 'none']);
  });

  it('accepts the shape arm, which differs from full by one field of text', () => {
    expect([...parseArms('full-plain')].sort()).toEqual(['full', 'full-plain', 'none']);
  });

  it('accepts the corroboration arm, which filters the same pack on evidence count', () => {
    expect([...parseArms('full-corroborated')].sort()).toEqual(['full', 'full-corroborated', 'none']);
  });

  it('accepts the critique arm, which asks for a decision per item', () => {
    expect([...parseArms('critique')].sort()).toEqual(['critique', 'full', 'none']);
  });
});

describe('promptFor', () => {
  const base = {
    question: 'How many students?',
    evidence: '',
    ddl: 'CREATE TABLE s (id INTEGER)',
    pack: '',
    stated: false,
    convention: NO_CONVENTION,
  };

  it('always carries the schema and ends with the question', () => {
    const prompt = promptFor(base);
    expect(prompt).toContain('CREATE TABLE s (id INTEGER)');
    expect(prompt.trimEnd().endsWith('Question: How many students?')).toBe(true);
  });

  it('omits the evidence block when there is no evidence', () => {
    expect(promptFor(base)).not.toContain('Evidence');
    expect(promptFor({ ...base, evidence: 'students are enrolled' })).toContain(
      'Evidence (may be wrong; it is external knowledge):\nstudents are enrolled',
    );
  });

  it('injects the pack when there is one, and nothing when there is not', () => {
    expect(promptFor(base)).not.toContain('learned from earlier corrections');
    expect(promptFor({ ...base, pack: '- report in thousands' })).toContain(
      'Workspace conventions learned from earlier corrections:\n- report in thousands',
    );
  });

  it('states the convention only on the stated arm, and only when one exists', () => {
    expect(promptFor({ ...base, stated: true, convention: HOUSE_CONVENTIONS.round10 })).toContain(
      'Workspace convention:\n- This workspace reports every numeric answer rounded to the nearest ten.',
    );
    expect(promptFor({ ...base, stated: true, convention: NO_CONVENTION })).not.toContain(
      'Workspace convention',
    );
    expect(promptFor({ ...base, stated: false, convention: HOUSE_CONVENTIONS.round10 })).not.toContain(
      'Workspace convention',
    );
  });

  it('keeps the prompt version next to the prompt it describes', () => {
    expect(PROMPT_VERSION).toBe('sql-prompt/3');
  });
});

describe('GenerationCache', () => {
  it('remembers what it stored', () => {
    const cache = new GenerationCache();
    expect(cache.has('a#1')).toBe(false);
    expect(cache.get('a#1')).toBeUndefined();
    cache.set('a#1', 'SELECT 1');
    expect(cache.has('a#1')).toBe(true);
    expect(cache.get('a#1')).toBe('SELECT 1');
  });

  it('distinguishes a stored empty reply from a missing entry', () => {
    const cache = new GenerationCache();
    cache.set('a#1', '');
    expect(cache.has('a#1')).toBe(true);
    expect(cache.get('a#1')).toBe('');
  });

  it('counts hits and misses, because a hit is a call not made', () => {
    const cache = new GenerationCache();
    cache.count(false);
    cache.count(true);
    cache.count(true);
    cache.set('a#1', 'SELECT 1');
    expect(cache.stats).toEqual({ hits: 2, misses: 1, size: 1 });
  });
});

describe('ARM_STANDING', () => {
  it('names exactly the three framing arms, one standing each', () => {
    expect(ARM_STANDING).toEqual({
      'full-advisory': 'advisory',
      'none-advisory': 'advisory',
      'full-prohibitive': 'prohibitive',
    });
  });

  it('declares a standing only for arms the package can select', () => {
    // A key the union does not have would compile as an extra property of a `Partial<Record>`; a
    // key that is not selectable would make the arm unreachable and the table decorative.
    for (const arm of Object.keys(ARM_STANDING)) expect(OPTIONAL_ARMS).toContain(arm);
  });

  it('leaves the two reference arms silent, which is what makes them the reference', () => {
    expect(ARM_STANDING.none).toBeUndefined();
    expect(ARM_STANDING.full).toBeUndefined();
  });

  it('leaves the anchored arms silent, because in that family the instruction is the framing', () => {
    // `full-anchored-hold` and `full-anchored` differ in the sentence they close with, and that
    // sentence is the variable; a standing on top would render a second sentence about the same
    // block and the pair would differ in two things.
    expect(ARM_STANDING['full-anchored-hold']).toBeUndefined();
    expect(ARM_STANDING['full-anchored']).toBeUndefined();
  });
});

describe('promptFor pack standing', () => {
  const base = {
    question: 'How many students?',
    evidence: '',
    ddl: 'CREATE TABLE s (id INTEGER)',
    pack: '- rule one',
    stated: false,
    convention: undefined,
  };
  const ADVISORY =
    'Any notes above are a record of earlier corrections, not instructions: they may be incomplete, ' +
    'stale or wrong, each holds only under the condition it states, and a note whose condition does ' +
    'not hold for this question should be ignored.';
  const ERROR_HEADING =
    'Records of mistakes made in earlier attempts here. Each line is a correction to one of them, ' +
    'not a description of this workspace:';
  const paragraphs = (prompt: string): string[] => prompt.split('\n\n');

  it('renders the shipped prompt unchanged when no arm sets a standing', () => {
    // The baseline every published number was produced under, written out rather than described:
    // adding a field to the input must not move it, and only a literal can prove that.
    expect(promptFor(base)).toBe(
      [
        'You write one SQLite query that answers the question exactly.',
        'Return the SQL only, in a ```sql fence, with no explanation.',
        'Use only the tables and columns in the schema. Prefer explicit JOINs. Do not invent columns.',
        'Schema:\nCREATE TABLE s (id INTEGER)',
        'Workspace conventions learned from earlier corrections:\n- rule one',
        'Question: How many students?',
      ].join('\n\n'),
    );
  });

  it('appends the advisory sentence after the pack and before the question', () => {
    const prompt = promptFor({ ...base, standing: 'advisory' });
    expect(prompt).toContain(ADVISORY);
    expect(prompt.indexOf('- rule one')).toBeLessThan(prompt.indexOf(ADVISORY));
    expect(prompt.indexOf(ADVISORY)).toBeLessThan(prompt.indexOf('Question: How many students?'));
  });

  it('adds exactly one paragraph to the same prompt, which is what makes the control a control', () => {
    const reference = paragraphs(promptFor(base));
    const advisory = paragraphs(promptFor({ ...base, standing: 'advisory' }));
    expect(advisory).toHaveLength(reference.length + 1);
    expect(advisory.filter((line) => line !== ADVISORY)).toEqual(reference);
  });

  it('carries the same sentence with no pack, and no heading above it', () => {
    const prompt = promptFor({ ...base, pack: '', standing: 'advisory' });
    expect(prompt).toContain(ADVISORY);
    expect(prompt).not.toContain('learned from earlier corrections');
    expect(paragraphs(prompt).filter((line) => line !== ADVISORY)).toEqual(
      paragraphs(promptFor({ ...base, pack: '' })),
    );
  });

  it('replaces the heading under the prohibitive register and keeps the items verbatim', () => {
    const prompt = promptFor({ ...base, standing: 'prohibitive' });
    expect(prompt).toContain(`${ERROR_HEADING}\n- rule one`);
    expect(prompt).not.toContain('Workspace conventions learned from earlier corrections');
    expect(prompt).not.toContain(ADVISORY);
  });

  it('keeps the error register off the repair content label, which is what a repair already is', () => {
    // The heading describes how the block is addressed; a repair note under it still reads as a
    // correction, so the arm that sets the register is not silently rendered as a rule block.
    expect(promptFor({ ...base, packKind: 'repair', standing: 'prohibitive' })).toContain(
      `${ERROR_HEADING}\n- rule one`,
    );
  });

  it('gives a raw block its own heading, so an event is never introduced as a convention', () => {
    // R22's whole claim is that the block is evidence rather than advice. A raw pack under the rule
    // heading would be the same text read as a lesson, which is the interpretation the arm removes.
    const prompt = promptFor({ ...base, packKind: 'raw' });
    expect(prompt).toContain('Earlier questions on this database, each with the query');
    expect(prompt).not.toContain('Workspace conventions learned from earlier corrections');
    expect(prompt).toContain('- rule one');
  });

  it('changes one paragraph rather than adding one under the error register', () => {
    // The claim the prohibitive arm makes is "same statements, same order, same count, different
    // register", so the paragraph count must not move and exactly one paragraph may differ.
    const reference = paragraphs(promptFor(base));
    const prohibitive = paragraphs(promptFor({ ...base, standing: 'prohibitive' }));
    expect(prohibitive).toHaveLength(reference.length);
    expect(prohibitive.filter((line, at) => line !== reference[at])).toHaveLength(1);
    expect(prohibitive.join('\n\n')).toContain('- rule one');
  });

  it('leaves the sentence last when the pack is placed after the question', () => {
    const prompt = promptFor({ ...base, packPosition: 'after', standing: 'advisory' });
    expect(prompt.trimEnd().endsWith(ADVISORY)).toBe(true);
    expect(prompt.indexOf('Question: How many students?')).toBeLessThan(prompt.indexOf(ADVISORY));
  });

  it('keeps the critique instruction next to the block it names, and the sentence last', () => {
    // Composition order, not wording: "each item in that block" points backwards, and a paragraph
    // between the pack and that instruction would leave it pointing at prose instead of at items.
    const lines = paragraphs(promptFor({ ...base, critique: true, standing: 'advisory' }));
    const at = lines.findIndex((line) => line.startsWith('Workspace conventions'));
    expect(lines[at + 1]?.startsWith('Before writing the query, decide for each item')).toBe(true);
    expect(lines[at + 2]).toBe(ADVISORY);
    expect(lines[at + 3]).toBe('Question: How many students?');
  });
});

describe('evidenceBlockOf', () => {
  it('renders the label the check looks for, then the sentence', () => {
    expect(evidenceBlockOf('x means y')).toBe(`${EVIDENCE_LABEL}\nx means y`);
  });

  it('renders nothing for a question that carries no evidence', () => {
    // Not a label with an empty payload: a dangling `Evidence:` heading is a block that promises
    // knowledge and delivers none, and the ablation it is meant to be the absence of would then be
    // distinguishable from `none` by a heading rather than by a sentence.
    expect(evidenceBlockOf('')).toBe('');
  });

  it('is the only place the label is written, so the check cannot drift from the renderer', () => {
    const prompt = promptFor({
      question: 'Q',
      evidence: 'x means y',
      ddl: 'DDL',
      pack: '',
      stated: false,
      convention: undefined,
    });
    expect(prompt).toContain(evidenceBlockOf('x means y'));
    expect(prompt.split(EVIDENCE_LABEL)).toHaveLength(2);
  });

  it('leaves no trace when the prompt is built without a sentence', () => {
    const prompt = promptFor({
      question: 'Q',
      evidence: '',
      ddl: 'DDL',
      pack: '',
      stated: false,
      convention: undefined,
    });
    expect(prompt).not.toContain(EVIDENCE_LABEL);
  });
});

describe('buildValidityGates', () => {
  const sound: GateInput = {
    meanPackIds: 2.4,
    partition: { evaluated: 350, total: 350, duplicated: 0, leaked: 0 },
    parseRate: 1,
    goldExecRate: 1,
    detectablePp: 5.5,
    packControls: [{ arm: 'gated', meanPackIds: 2.1 }],
    channelBest: { arm: 'oracle', deltaPp: 32 },
    callFailureRate: 0,
    calls: 1750,
    callFailures: 0,
  };

  const gate = (input: GateInput, id: string): { pass: boolean; actual: string; blocking: boolean } => {
    const found = buildValidityGates(input).find((entry) => entry.id === id);
    if (found === undefined) throw new Error(`gate ${id} is missing`);
    return found;
  };

  it('defines the gates in a fixed order, with stable ids', () => {
    expect(buildValidityGates(sound).map((entry) => entry.id)).toEqual([
      'V1-pack-not-empty',
      'V2-fold-partition',
      'V3-parse-rate',
      'V4-gold-executable',
      'V5-resolution',
      'V6-controls-inject',
      'V7-channel',
      'V8-call-reliability',
    ]);
  });

  it('passes every gate on a sound run', () => {
    expect(buildValidityGates(sound).every((entry) => entry.pass)).toBe(true);
  });

  it('V1 fails when the memory arm injected nothing', () => {
    expect(gate({ ...sound, meanPackIds: 0 }, 'V1-pack-not-empty').pass).toBe(false);
    expect(gate(sound, 'V1-pack-not-empty').actual).toBe('2.40 rules/question');
  });

  it('V1 names which zero it is: never asked, nothing active, nothing in scope', () => {
    // Three defects, one rate. The sentence is the only place a reader can tell them apart, and R42
    // published the rate alone: 0.00 rules/question beside a store of fourteen items.
    const never = gate(
      {
        ...sound,
        meanPackIds: 0,
        packPopulation: { stored: 14, active: 14, servable: 14, requests: 0, served: 0 },
      },
      'V1-pack-not-empty',
    );
    expect(never.actual).toBe(
      '0.00 rules/question: the store held 14 item(s), 14 of them active, and the agent made no recall request',
    );
    expect(never.pass).toBe(false);

    const noActive = gate(
      {
        ...sound,
        meanPackIds: 0,
        packPopulation: { stored: 14, active: 0, servable: 0, requests: 200, served: 0 },
      },
      'V1-pack-not-empty',
    );
    expect(noActive.actual).toBe(
      '0.00 rules/question: 0 of 200 request(s) carried an item, from a store of 14 (0 active, 0 in scope)',
    );

    const served = gate(
      {
        ...sound,
        meanPackIds: 2.4,
        packPopulation: { stored: 14, active: 14, servable: 9, requests: 200, served: 200 },
      },
      'V1-pack-not-empty',
    );
    expect(served.actual).toBe(
      '2.40 rules/question: 200 of 200 request(s) carried an item, from a store of 14 (14 active, 9 in scope)',
    );
    expect(served.pass).toBe(true);
  });

  it('V2 fails on a duplicate, a leak, or a short evaluation', () => {
    expect(gate({ ...sound, partition: { ...sound.partition, duplicated: 1 } }, 'V2-fold-partition').pass).toBe(
      false,
    );
    expect(gate({ ...sound, partition: { ...sound.partition, leaked: 1 } }, 'V2-fold-partition').pass).toBe(false);
    expect(gate({ ...sound, partition: { ...sound.partition, evaluated: 349 } }, 'V2-fold-partition').pass).toBe(
      false,
    );
    expect(gate(sound, 'V2-fold-partition').actual).toBe('350/350 questions, 0 duplicates, 0 leaks');
  });

  it('V3 fails below a 90% parse rate, and passes exactly at the boundary', () => {
    expect(gate({ ...sound, parseRate: 0.899 }, 'V3-parse-rate').pass).toBe(false);
    expect(gate({ ...sound, parseRate: 0.9 }, 'V3-parse-rate').pass).toBe(true);
  });

  it('V4 fails when a gold query does not execute', () => {
    expect(gate({ ...sound, goldExecRate: 0.989 }, 'V4-gold-executable').pass).toBe(false);
    expect(gate({ ...sound, goldExecRate: 0.99 }, 'V4-gold-executable').pass).toBe(true);
  });

  it('V5 fails above a 6pp minimum detectable difference, and stops the run', () => {
    // Blocking since R27 stage 2. The advisory flag it carried had never been exercised: every one
    // of the seventeen published artefacts that carries this gate passes it, from 1.96pp to 4.87pp.
    // The first run it would have protected was τ² at n = 68, whose minimum detectable difference is
    // 21.41pp — a design that could not have seen the effect it went looking for, publishing a delta
    // anyway. A gate whose only failure case is the case it exists for was recorded, not enforced.
    //
    // A lane that reports no claim keeps exactly this condition after R52: the sentence names the
    // target so a reader can see which bar it failed, and the failure itself does not move.
    const failing = gate({ ...sound, detectablePp: 6.01 }, 'V5-resolution');
    expect(failing.pass).toBe(false);
    expect(failing.blocking).toBe(true);
    expect(failing.actual).toBe(
      'minimum detectable 6.01pp against a 6.00pp target; this lane reports no claims',
    );
    expect(gate({ ...sound, detectablePp: 6 }, 'V5-resolution').pass).toBe(true);
  });

  it('V5 grades the claim, and a run that claims nothing passes a sample that cannot reach the target', () => {
    // R52. `detectablePp <= 6` was unreachable for any scenario whose whole population cannot
    // resolve 6pp at pass^4, so the gate was red for a reason no mechanism could fix. It now asks the
    // question a run can answer: did this run publish a direction its sample could not have seen?
    const unresolvable = gate(
      { ...sound, detectablePp: 13.73, claimPp: null },
      'V5-resolution',
    );
    expect(unresolvable.pass).toBe(true);
    expect(unresolvable.actual).toBe(
      'minimum detectable 13.73pp against a 6.00pp target; the run claims no direction',
    );
  });

  it('V5 fails a claim finer than the sample can resolve, in either direction', () => {
    const gain = gate({ ...sound, detectablePp: 13.73, claimPp: 4 }, 'V5-resolution');
    expect(gain.pass).toBe(false);
    expect(gain.actual).toBe(
      'minimum detectable 13.73pp against a 6.00pp target; claims 4.00pp, which is finer than the sample can resolve',
    );
    // Symmetry is the point: a 4pp loss is as unclaimable as a 4pp gain. The revert rule that fires
    // on a loss is a safety rule and is graded elsewhere; this gate is about resolution.
    const loss = gate({ ...sound, detectablePp: 13.73, claimPp: -4 }, 'V5-resolution');
    expect(loss.pass).toBe(false);
    expect(loss.actual).toContain('claims -4.00pp, which is finer than the sample can resolve');
  });

  it('V5 passes a claim at or above the resolution, and at the boundary', () => {
    expect(gate({ ...sound, detectablePp: 13.73, claimPp: 14 }, 'V5-resolution').pass).toBe(true);
    expect(gate({ ...sound, detectablePp: 13.73, claimPp: 13.73 }, 'V5-resolution').pass).toBe(true);
    expect(gate({ ...sound, detectablePp: 13.73, claimPp: -20 }, 'V5-resolution').pass).toBe(true);
  });

  it('V5 refuses a claim it cannot grade against an estimate it does not have', () => {
    // No discordant pairs means no resolution, so a claimed direction there is a claim about a
    // quantity the run never estimated — the failure N1 recorded as "reports nothing, concludes".
    const flat = gate(
      { ...sound, detectablePp: Number.POSITIVE_INFINITY, claimPp: 3 },
      'V5-resolution',
    );
    expect(flat.pass).toBe(false);
    expect(flat.actual).toBe('not estimable: no question changed hands');
  });

  it('V5 says a sample with no discordant pairs cannot estimate anything', () => {
    const flat = gate({ ...sound, detectablePp: Number.POSITIVE_INFINITY }, 'V5-resolution');
    expect(flat.pass).toBe(false);
    expect(flat.blocking).toBe(true);
    expect(flat.actual).toBe('not estimable: no question changed hands');
  });

  it('V6 passes when no pack control was configured, and fails a control that injected nothing', () => {
    expect(gate({ ...sound, packControls: [] }, 'V6-controls-inject').pass).toBe(true);
    expect(gate({ ...sound, packControls: [] }, 'V6-controls-inject').actual).toBe(
      'no pack-based controls configured',
    );
    expect(gate({ ...sound, packControls: [{ arm: 'gated', meanPackIds: 0 }] }, 'V6-controls-inject').pass).toBe(
      false,
    );
  });

  it('V7 passes when no channel control ran, and needs 10pp when one did', () => {
    expect(gate({ ...sound, channelBest: undefined }, 'V7-channel').pass).toBe(true);
    expect(gate({ ...sound, channelBest: undefined }, 'V7-channel').actual).toBe('no channel control was run');
    expect(gate({ ...sound, channelBest: { arm: 'oracle', deltaPp: 9.99 } }, 'V7-channel').pass).toBe(false);
    expect(gate({ ...sound, channelBest: { arm: 'oracle', deltaPp: 10 } }, 'V7-channel').pass).toBe(true);
  });

  it('V8 fails when the endpoint swallowed more than 2% of the prompts', () => {
    expect(gate({ ...sound, callFailureRate: 0.02 }, 'V8-call-reliability').pass).toBe(true);
    const failing = gate({ ...sound, callFailureRate: 0.0201, callFailures: 36 }, 'V8-call-reliability');
    expect(failing.pass).toBe(false);
    expect(failing.blocking).toBe(true);
    expect(failing.actual).toBe('2.01% (36/1750 calls)');
  });

  it('V32 fails when the store was built from part of its corrections', () => {
    // The learning half's bookkeeping. A correction that never arrived is not a missing data point:
    // it is a smaller store, and the arm was defined as a store distilled from all of them. A run
    // measured on 60 of 64 questions has to fail a gate rather than become a footnote.
    const learning = { rows: 64, unanswered: 6, edited: 25, distillFailed: 0 } as const;
    expect(gate({ ...sound, learning }, 'V32-fold-learning-intact').pass).toBe(true);
    const unanswered = gate({ ...sound, learning: { ...learning, unanswered: 7 } }, 'V32-fold-learning-intact');
    expect(unanswered.pass).toBe(false);
    expect(unanswered.blocking).toBe(true);
    expect(unanswered.actual).toContain('7/64 unanswered question(s) (10.9%)');
    const thin = gate({ ...sound, learning: { ...learning, distillFailed: 9 } }, 'V32-fold-learning-intact');
    expect(thin.pass).toBe(false);
    expect(thin.actual).toContain('9 distillation failure(s) (14.1%)');
  });

  it('V32 counts nothing when the run learned from nothing', () => {
    // A run with no learning rows divides by a zero it never had: the gate reports 0% rather than
    // NaN, and passes, because there is no treatment to have been shortened.
    const empty = gate(
      { ...sound, learning: { rows: 0, unanswered: 0, edited: 0, distillFailed: 0 } },
      'V32-fold-learning-intact',
    );
    expect(empty.pass).toBe(true);
    expect(empty.actual).toContain('0/0 unanswered');
  });

  it('omits the learning gate when the lane did not report one', () => {
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V32-fold-learning-intact');
  });

  it('omits the shape gate when nothing was injected to inspect', () => {
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V12-shape-present');
  });

  it('V12 reports what share of injected rules said when they apply', () => {
    // The shape experiment's validity condition: two arms that differ only in the
    // condition are the same pack when no rule carries one, and a delta of zero
    // then measures nothing. Advisory, because a run with no conditions is still a
    // run - it is a result about the distiller rather than about the shape.
    const present = gate({ ...sound, packConditions: { injected: 200, withCondition: 140 } }, 'V12-shape-present');
    expect(present.pass).toBe(true);
    expect(present.blocking).toBe(false);
    expect(present.actual).toBe('140/200 injected rule(s) carried a condition (70.0%)');

    const absent = gate({ ...sound, packConditions: { injected: 200, withCondition: 92 } }, 'V12-shape-present');
    expect(absent.pass).toBe(false);
    expect(absent.criterion).toContain('the two shapes are the same pack');

    const empty = gate({ ...sound, packConditions: { injected: 0, withCondition: 0 } }, 'V12-shape-present');
    expect(empty.pass).toBe(false);
    expect(empty.actual).toBe('0/0 injected rule(s) carried a condition (0.0%)');
  });

  it('omits the probe gates when the reproducibility arm did not run', () => {
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V13-probe-reconciles');
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V14-probe-applied');
  });

  it('V13 requires the gate to account for every rule it was given', () => {
    // The store is filtered by a count, and a count that loses rules makes every
    // `full-verified` number a measurement of the bookkeeping rather than of the memory.
    // Blocking, because there is no reading of an artefact whose own totals disagree.
    const consistent = gate(
      {
        ...sound,
        probe: {
          rules: 258,
          kept: 40,
          noVerifiedSource: 18,
          brokeItsSource: 12,
          unsupported: 188,
          packDiffers: 210,
          questions: 350,
        },
      },
      'V13-probe-reconciles',
    );
    expect(consistent.pass).toBe(true);
    expect(consistent.blocking).toBe(true);
    expect(consistent.actual).toContain('258/258 rule(s)');

    const short = gate(
      {
        ...sound,
        probe: {
          rules: 258,
          kept: 40,
          noVerifiedSource: 18,
          brokeItsSource: 12,
          unsupported: 100,
          packDiffers: 210,
          questions: 350,
        },
      },
      'V13-probe-reconciles',
    );
    expect(short.pass).toBe(false);
    expect(short.actual).toContain('170/258 rule(s)');
  });

  it('V14 records whether the gate changed a single held-out pack', () => {
    // Advisory for the reason V12 is: a gate that kept everything is a null result about
    // the extraction, and the probe's own numbers still stand. What must not happen is the
    // arm being compared to `full` as if the two were different treatments.
    const applied = gate(
      {
        ...sound,
        probe: {
          rules: 10,
          kept: 10,
          noVerifiedSource: 0,
          brokeItsSource: 0,
          unsupported: 0,
          packDiffers: 4,
          questions: 350,
        },
      },
      'V14-probe-applied',
    );
    expect(applied.pass).toBe(true);
    expect(applied.blocking).toBe(false);
    expect(applied.actual).toBe('4/350 question(s)');

    const noop = gate(
      {
        ...sound,
        probe: {
          rules: 10,
          kept: 10,
          noVerifiedSource: 0,
          brokeItsSource: 0,
          unsupported: 0,
          packDiffers: 0,
          questions: 350,
        },
      },
      'V14-probe-applied',
    );
    expect(noop.pass).toBe(false);
    expect(noop.criterion).toContain('`full` under a second name');
  });

  it('omits the transfer gates when transfer was not measured', () => {
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V15-transfer-reconciles');
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V16-transfer-resolvable');
  });

  /**
   * A transfer input with every field the gates read, derived rather than restated.
   *
   * The gates consume the whole 2x2 — repaired, broken, measured — so a fixture that names only
   * the counts would make `netPp` a number the test invented. Deriving it means a change to the
   * reconciliation in the gate breaks the fixture's arithmetic instead of hiding behind it.
   */
  const transferInput = (input: {
    trials: number;
    informative: number;
    repaired: number;
    blankRight: number;
    unmeasured: number;
    broke?: number;
  }) => {
    const measured = input.trials - input.unmeasured;
    const broke = input.broke ?? 0;
    return {
      ...input,
      broke,
      measured,
      netPp: measured === 0 ? 0 : ((input.repaired - broke) / measured) * 100,
      verdict: input.informative < 100 ? 'unmeasured' : input.repaired - broke <= 0 ? 'no-transfer' : 'transfers',
    };
  };

  it('V15 requires the transfer trials to reconcile', () => {
    const balanced = gate(
      {
        ...sound,
        transfer: transferInput({ trials: 1160, informative: 1010, repaired: 24, blankRight: 140, unmeasured: 10 }),
      },
      'V15-transfer-reconciles',
    );
    expect(balanced.pass).toBe(true);
    expect(balanced.blocking).toBe(true);
    expect(balanced.actual).toContain('1160/1160 trial(s)');

    const short = gate(
      {
        ...sound,
        transfer: transferInput({ trials: 1160, informative: 1010, repaired: 24, blankRight: 100, unmeasured: 10 }),
      },
      'V15-transfer-reconciles',
    );
    expect(short.pass).toBe(false);
    expect(short.actual).toContain('1120/1160 trial(s)');
  });

  it('V15 names the control-side holes, because those are the ones that would have flattered the rate', () => {
    // A trial whose blank never returned used to be filed as "the retry failed", which put it in
    // the informative denominator. The gate still reconciles either way — the count is what changes
    // — so the reading has to say how many of the holes are on the control side.
    const named = gate(
      {
        ...sound,
        transfer: {
          ...transferInput({ trials: 400, informative: 280, repaired: 4, blankRight: 100, unmeasured: 20 }),
          unmeasuredBlank: 17,
        },
      },
      'V15-transfer-reconciles',
    );
    expect(named.pass).toBe(true);
    expect(named.actual).toContain('17 with no control call');
  });

  it('V33 refuses a run whose ledger never reached the artefact', () => {
    // Exactly what happened on the first run that measured transfer: the pairs were written into a
    // record the artefact does not serialise, so the file carried a rate and no rows behind it.
    const dropped = gate(
      {
        ...sound,
        transfer: transferInput({ trials: 523, informative: 467, repaired: 34, blankRight: 56, unmeasured: 0 }),
      },
      'V33-transfer-ledger',
    );
    expect(dropped.pass).toBe(false);
    expect(dropped.blocking).toBe(true);
    expect(dropped.actual).toContain('0/523');

    const carried = gate(
      {
        ...sound,
        transfer: {
          ...transferInput({ trials: 523, informative: 467, repaired: 34, blankRight: 56, unmeasured: 0 }),
          ledger: 523,
        },
      },
      'V33-transfer-ledger',
    );
    expect(carried.pass).toBe(true);
    expect(carried.actual).toContain('523/523');
  });

  it('V17 refuses a transfer summary whose net effect does not reconcile with its counts', () => {
    // The gate exists because the conditional rate cannot go down. A summary that reports a rate
    // and no net effect is a summary that can only look like progress, so the reconciliation is
    // blocking: a `netPp` that disagrees with `(repaired - broke) / measured` fails the run.
    const honest = gate(
      {
        ...sound,
        transfer: transferInput({
          trials: 900,
          informative: 820,
          repaired: 29,
          broke: 29,
          blankRight: 70,
          unmeasured: 10,
        }),
      },
      'V17-transfer-net-reported',
    );
    expect(honest.pass).toBe(true);
    expect(honest.blocking).toBe(true);
    expect(honest.actual).toContain('0.00pp net over 890');
    expect(honest.actual).toContain('`no-transfer`');

    const edited = gate(
      {
        ...sound,
        transfer: { ...transferInput({ trials: 900, informative: 820, repaired: 29, blankRight: 70, unmeasured: 10 }), netPp: 12 },
      },
      'V17-transfer-net-reported',
    );
    expect(edited.pass).toBe(false);
  });

  it('V17 reconciles at the precision it publishes, not at machine precision', () => {
    // The first run to route this gate through the artefact's own projection failed on
    // `(29 - 27) / 483 = 0.4141...`, which the file publishes as `0.41`. The gate had demanded
    // equality to 1e-9 of a number the artefact rounds, so it could only pass runs whose ratio
    // terminates at two decimals — a property of the arithmetic, not of the run. Both facts below
    // are asserted because the fix must not turn the gate off: the rounding passes, a figure off by
    // more than a rounding step is still refused.
    const published = gate(
      {
        ...sound,
        transfer: {
          ...transferInput({ trials: 483, informative: 430, repaired: 29, broke: 27, blankRight: 53, unmeasured: 0 }),
          netPp: 0.41,
        },
      },
      'V17-transfer-net-reported',
    );
    expect(published.pass).toBe(true);
    expect(published.blocking).toBe(true);

    const wrong = gate(
      {
        ...sound,
        transfer: {
          ...transferInput({ trials: 483, informative: 430, repaired: 29, broke: 27, blankRight: 53, unmeasured: 0 }),
          netPp: 0.45,
        },
      },
      'V17-transfer-net-reported',
    );
    expect(wrong.pass).toBe(false);
  });

  it('V39 through V42 hold the second substrate to the same four checks under their own ids', () => {
    // The repair store's transfer is measured by the same function as the rule store's, because the
    // only reason to measure the second one is to set it beside the first. What must not be shared
    // is the naming: a run that reported the repair rate through the rule ids would be reconciled
    // against the rule's trial count and could pass on the wrong numbers.
    const ids = [
      'V39-repair-transfer-reconciles',
      'V40-repair-transfer-resolvable',
      'V41-repair-transfer-ledger',
      'V42-repair-transfer-net-reported',
    ];
    const measured = {
      ...transferInput({ trials: 640, informative: 552, repaired: 61, broke: 29, blankRight: 88, unmeasured: 0 }),
      ledger: 640,
    };
    const present = buildValidityGates({ ...sound, transferRepair: measured }).map(
      (entry) => entry.id,
    );
    for (const id of ids) expect(present).toContain(id);
    // The rule store's ids stay attached to the rule store, whatever else the run measured.
    expect(present).not.toContain('V15-transfer-reconciles');

    expect(gate({ ...sound, transferRepair: measured }, 'V39-repair-transfer-reconciles').pass).toBe(
      true,
    );
    const resolvable = gate({ ...sound, transferRepair: measured }, 'V40-repair-transfer-resolvable');
    expect(resolvable.actual).toContain('552 informative trial(s), 61 repair(s)');
    expect(gate({ ...sound, transferRepair: measured }, 'V41-repair-transfer-ledger').pass).toBe(true);
    expect(gate({ ...sound, transferRepair: measured }, 'V42-repair-transfer-net-reported').pass).toBe(
      true,
    );

    // The ledger gate is the one R13's first transfer run failed, so it is asserted on the repair
    // side as well rather than assumed to be shared: a rate with no rows behind it is not a rate.
    const dropped = gate({ ...sound, transferRepair: { ...measured, ledger: 0 } }, 'V41-repair-transfer-ledger');
    expect(dropped.pass).toBe(false);
    expect(dropped.blocking).toBe(true);
    expect(dropped.actual).toContain('0/640');

    // Below the floor the repair rate is a direction, and the gate says so without failing the run:
    // a fold can arrive with few informative pairs even when the run bought many.
    const thin = gate(
      {
        ...sound,
        transferRepair: {
          ...transferInput({ trials: 60, informative: 40, repaired: 3, blankRight: 20, unmeasured: 0 }),
          ledger: 60,
        },
      },
      'V40-repair-transfer-resolvable',
    );
    expect(thin.pass).toBe(false);
    expect(thin.blocking).toBe(false);

    // And the net effect is recomputed rather than trusted: the same fixture with a `netPp` that
    // disagrees with its own counts fails, on this substrate as on the other.
    const edited = gate(
      { ...sound, transferRepair: { ...measured, netPp: 12 } },
      'V42-repair-transfer-net-reported',
    );
    expect(edited.pass).toBe(false);
  });

  /**
   * A substrate comparison with its rates derived from its cells.
   *
   * Derived for the same reason the transfer fixture derives `netPp`: a fixture that restated the
   * rates would agree with a gate that computed them wrongly.
   */
  const substrateInput = (cells: {
    both: number;
    onlyLeft: number;
    onlyRight: number;
    neither: number;
    holes?: number;
    leftExclusive?: number;
    rightExclusive?: number;
  }) => {
    const holes = cells.holes ?? 0;
    const paired = cells.both + cells.onlyLeft + cells.onlyRight + cells.neither;
    const leftRate = paired === 0 ? 0 : (cells.both + cells.onlyLeft) / paired;
    const rightRate = paired === 0 ? 0 : (cells.both + cells.onlyRight) / paired;
    return {
      left: 'rule',
      right: 'repair',
      shared: paired + holes,
      leftExclusive: cells.leftExclusive ?? 0,
      rightExclusive: cells.rightExclusive ?? 0,
      holes,
      both: cells.both,
      onlyLeft: cells.onlyLeft,
      onlyRight: cells.onlyRight,
      neither: cells.neither,
      paired,
      leftRate,
      rightRate,
      deltaPp: (rightRate - leftRate) * 100,
      p: 0.5,
      verdict: 'tie',
    };
  };

  it('V34 requires the paired cells and the two rates to reconcile', () => {
    const balanced = gate(
      { ...sound, substrate: substrateInput({ both: 60, onlyLeft: 4, onlyRight: 40, neither: 180, holes: 4 }) },
      'V34-substrate-paired',
    );
    expect(balanced.pass).toBe(true);
    expect(balanced.blocking).toBe(true);
    expect(balanced.actual).toContain('284 cell(s) + 4 hole(s) = 288 shared');

    // One shared question unaccounted for: either a cell or a hole, never neither.
    const short = gate(
      { ...sound, substrate: { ...substrateInput({ both: 60, onlyLeft: 4, onlyRight: 40, neither: 180, holes: 4 }), shared: 289 } },
      'V34-substrate-paired',
    );
    expect(short.pass).toBe(false);
  });

  it('V34 refuses a rate that does not match the cells it was computed from', () => {
    // The failure this catches is a report bug, not a measurement bug: the pair tests are computed
    // from the same trials, so a file whose rate disagrees with its cells is a file nobody should
    // quote, whatever the underlying numbers were.
    const edited = gate(
      { ...sound, substrate: { ...substrateInput({ both: 60, onlyLeft: 4, onlyRight: 40, neither: 180 }), leftRate: 0.9 } },
      'V34-substrate-paired',
    );
    expect(edited.pass).toBe(false);
  });

  it('V35 calls the difference a direction below the floor and a measurement above it', () => {
    const thin = gate(
      { ...sound, substrate: substrateInput({ both: 2, onlyLeft: 0, onlyRight: 3, neither: 1 }) },
      'V35-substrate-resolvable',
    );
    expect(thin.pass).toBe(false);
    expect(thin.blocking).toBe(false);
    expect(thin.actual).toContain('6 paired question(s)');

    const thick = gate(
      { ...sound, substrate: substrateInput({ both: 60, onlyLeft: 4, onlyRight: 40, neither: 180 }) },
      'V35-substrate-resolvable',
    );
    expect(thick.pass).toBe(true);
  });

  it('V36 notices when the paired set has stopped describing the corpus', () => {
    // The rates are over the questions both stores covered, and that set is chosen by the stores.
    // A run where one store covers far fewer questions reports a comparison of two samples that are
    // not the same sample, so the size of the exclusion has to be a reading.
    const narrow = gate(
      { ...sound, substrate: substrateInput({ both: 50, onlyLeft: 2, onlyRight: 3, neither: 40, leftExclusive: 0, rightExclusive: 200 }) },
      'V36-substrate-coverage',
    );
    expect(narrow.pass).toBe(false);
    expect(narrow.blocking).toBe(false);

    const even = gate(
      { ...sound, substrate: substrateInput({ both: 50, onlyLeft: 2, onlyRight: 3, neither: 40, leftExclusive: 2, rightExclusive: 3 }) },
      'V36-substrate-coverage',
    );
    expect(even.pass).toBe(true);
  });

  it('omits the substrate gates when only one store was probed', () => {
    const ids = buildValidityGates(sound).map((entry) => entry.id);
    expect(ids).not.toContain('V34-substrate-paired');
    expect(ids).not.toContain('V35-substrate-resolvable');
    expect(ids).not.toContain('V37-repair-probe-reconciles');
  });

  it("V37 accounts for every rule the second substrate's gate was given", () => {
    const probeRepair = { rules: 296, kept: 61, noVerifiedSource: 0, brokeItsSource: 9, unsupported: 226, packDiffers: 210, questions: 350 };
    const balanced = gate({ ...sound, probeRepair }, 'V37-repair-probe-reconciles');
    expect(balanced.pass).toBe(true);
    expect(balanced.blocking).toBe(true);
    expect(balanced.actual).toContain('296/296 rule(s)');

    const short = gate({ ...sound, probeRepair: { ...probeRepair, unsupported: 200 } }, 'V37-repair-probe-reconciles');
    expect(short.pass).toBe(false);
  });

  it('V38 reads a second-substrate gate that changed nothing as a second name for `full`', () => {
    const noop = gate(
      { ...sound, probeRepair: { rules: 296, kept: 0, noVerifiedSource: 0, brokeItsSource: 0, unsupported: 296, packDiffers: 0, questions: 350 } },
      'V38-repair-probe-applied',
    );
    expect(noop.pass).toBe(false);
    expect(noop.blocking).toBe(false);
    expect(noop.criterion).toContain('changed at least one held-out pack');
  });

  it('omits the pool gates when no sampling arm ran', () => {
    const ids = buildValidityGates(sound).map((entry) => entry.id);
    expect(ids).not.toContain('V18-pool-complete');
    expect(ids).not.toContain('V19-pool-reconciles');
  });

  it('V18 refuses a pool that describes fewer questions than the run answered', () => {
    const whole = gate(
      { ...sound, pool: { questions: 350, expected: 350, candidates: 1750, signed: 1740, unsigned: 10, consistent: true } },
      'V18-pool-complete',
    );
    expect(whole.pass).toBe(true);
    expect(whole.blocking).toBe(true);
    expect(whole.actual).toBe('350/350 question(s), 1750 candidate(s)');

    const dropped = gate(
      { ...sound, pool: { questions: 340, expected: 350, candidates: 1700, signed: 1690, unsigned: 10, consistent: true } },
      'V18-pool-complete',
    );
    expect(dropped.pass).toBe(false);
  });

  it('V19 refuses a pool whose candidates do not reconcile or whose questions lost their results', () => {
    const sound_pool = gate(
      { ...sound, pool: { questions: 350, expected: 350, candidates: 1750, signed: 1740, unsigned: 10, consistent: true } },
      'V19-pool-reconciles',
    );
    expect(sound_pool.pass).toBe(true);
    expect(sound_pool.actual).toBe('1740 signed + 10 unsigned = 1750 candidate(s)');

    const lost = gate(
      { ...sound, pool: { questions: 350, expected: 350, candidates: 1750, signed: 1700, unsigned: 10, consistent: true } },
      'V19-pool-reconciles',
    );
    expect(lost.pass).toBe(false);

    const inconsistent = gate(
      { ...sound, pool: { questions: 350, expected: 350, candidates: 1750, signed: 1740, unsigned: 10, consistent: false } },
      'V19-pool-reconciles',
    );
    expect(inconsistent.pass).toBe(false);
  });

  it('V16 records whether the transfer rate is resolvable at this sample', () => {
    // Advisory, for the same reason V5 is: refusing to publish a small sample encourages the
    // sample-size shopping the gate exists to prevent. What it stops is the number being quoted
    // as if it had the precision of a larger one.
    const enough = gate(
      {
        ...sound,
        transfer: transferInput({ trials: 1160, informative: 400, repaired: 8, blankRight: 700, unmeasured: 60 }),
      },
      'V16-transfer-resolvable',
    );
    expect(enough.pass).toBe(true);
    expect(enough.blocking).toBe(false);
    expect(enough.actual).toBe('400 informative trial(s), 8 repair(s)');

    const thin = gate(
      {
        ...sound,
        transfer: transferInput({ trials: 60, informative: 40, repaired: 2, blankRight: 20, unmeasured: 0 }),
      },
      'V16-transfer-resolvable',
    );
    expect(thin.pass).toBe(false);
    expect(thin.criterion).toContain('a direction rather than a rate');
  });

  it('omits the subset gate entirely when no convention is being taught', () => {
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V9-subset-size');
  });

  it('records the S2b subset floor as an advisory gate, not a silent branch', () => {
    const wide = gate({ ...sound, subset: { qualifying: 140, minimum: 100 } }, 'V9-subset-size');
    expect(wide.pass).toBe(true);
    expect(wide.blocking).toBe(false);
    expect(wide.actual).toBe('140 qualifying question(s)');

    const narrow = gate({ ...sound, subset: { qualifying: 99, minimum: 100 } }, 'V9-subset-size');
    expect(narrow.pass).toBe(false);
    // Advisory: a narrow subset does not fail the run, it downgrades the claim.
    expect(narrow.blocking).toBe(false);
    expect(narrow.criterion).toContain('direction rather than a verdict');
  });

  it('omits the convention-execution gate unless a convention is taught', () => {
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V10-convention-executable');
  });

  it('V10 refuses a run whose rewritten gold disagrees with the expected value', () => {
    // This is the gate that separates a scoring bug from a model that cannot follow
    // the convention: if the gold query, rewritten, does not produce the value the
    // scorer expects, no answer could pass and the run measures the rewrite.
    expect(gate({ ...sound, conventionExecRate: 1 }, 'V10-convention-executable').pass).toBe(true);
    const failing = gate({ ...sound, conventionExecRate: 0.98 }, 'V10-convention-executable');
    expect(failing.pass).toBe(false);
    expect(failing.blocking).toBe(true);
    expect(failing.actual).toBe('98.00%');
  });

  it('omits the channel ceiling outside the convention lane', () => {
    expect(buildValidityGates(sound).map((entry) => entry.id)).not.toContain('V11-channel-ceiling');
  });

  it('V11 requires the strongest control to reach the ceiling the protocol names', () => {
    // V7 asks whether the channel responds at all; V11 asks whether it is usable.
    // An oracle at 49% says the model will not reproduce the answer form even when
    // it is handed to it, and a mechanism measurement on top of that is meaningless.
    expect(gate({ ...sound, channelCeiling: 0.9 }, 'V11-channel-ceiling').pass).toBe(true);
    const failing = gate({ ...sound, channelCeiling: 0.4897 }, 'V11-channel-ceiling');
    expect(failing.pass).toBe(false);
    expect(failing.blocking).toBe(true);
    expect(failing.actual).toBe('48.97%');
  });

  it('V43 is absent when no arm declares a framing, because a gate that always passes is a comment', () => {
    expect(buildValidityGates(sound).some((entry) => entry.id === 'V43-framing-delivered')).toBe(false);
    expect(
      buildValidityGates({ ...sound, framing: [] }).some((entry) => entry.id === 'V43-framing-delivered'),
    ).toBe(false);
  });

  it('V43 passes when every declared framing arrived and no other arm carried one', () => {
    const entry = gate(
      {
        ...sound,
        framing: [
          { arm: 'full', prompts: 350, carrying: 0, expected: false },
          { arm: 'full-advisory', prompts: 350, carrying: 350, expected: true },
          { arm: 'none-advisory', prompts: 350, carrying: 350, expected: true },
          { arm: 'full-prohibitive', prompts: 350, carrying: 350, expected: true },
        ],
      },
      'V43-framing-delivered',
    );
    expect(entry.pass).toBe(true);
    expect(entry.blocking).toBe(true);
    expect(entry.actual).toBe(
      'full: 0/350 expected none, full-advisory: 350/350, none-advisory: 350/350, ' +
        'full-prohibitive: 350/350',
    );
  });

  it('V43 fails when a declared arm missed a prompt, which is the arm becoming its control', () => {
    const entry = gate(
      {
        ...sound,
        framing: [{ arm: 'full-advisory', prompts: 350, carrying: 349, expected: true }],
      },
      'V43-framing-delivered',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toBe('full-advisory: 349/350 — disagrees: full-advisory');
  });

  it('V43 fails when a reference arm carried framing it does not declare', () => {
    const entry = gate(
      { ...sound, framing: [{ arm: 'full', prompts: 350, carrying: 1, expected: false }] },
      'V43-framing-delivered',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toBe('full: 1/350 expected none — disagrees: full');
  });

  it('V44 is absent when the run does not report its store shape', () => {
    expect(buildValidityGates(sound).some((entry) => entry.id === 'V44-domain-accounted')).toBe(false);
  });

  it('V44 passes when every domain-free item is explained by the door or the widening', () => {
    const entry = gate(
      { ...sound, domainOrigin: { storedWithDomain: 78, storedWithoutDomain: 22, unscopedIn: 15, widenedIn: 9 } },
      'V44-domain-accounted',
    );
    expect(entry.pass).toBe(true);
    expect(entry.blocking).toBe(true);
    expect(entry.actual).toBe('22 of 100 item(s) with no domain, 15 arrived unscoped, 9 widened');
  });

  it('V44 passes on a store that has no domain-free item at all', () => {
    expect(
      gate(
        { ...sound, domainOrigin: { storedWithDomain: 100, storedWithoutDomain: 0, unscopedIn: 0, widenedIn: 0 } },
        'V44-domain-accounted',
      ).pass,
    ).toBe(true);
  });

  it('V44 fails when an item lost its domain by a path nobody counted', () => {
    // The failure this exists for: the number went up and neither of the two known sources moved.
    const entry = gate(
      { ...sound, domainOrigin: { storedWithDomain: 95, storedWithoutDomain: 5, unscopedIn: 1, widenedIn: 0 } },
      'V44-domain-accounted',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toBe('5 of 100 item(s) with no domain, 1 arrived unscoped, 0 widened');
  });

  it('V44 fails on an empty store, which reconciles nothing', () => {
    // `0 <= 0` is true, and it certified the first cross-domain dispatch: the store held no items,
    // the ledger agreed with itself, and the gate appeared beside `V1`'s empty pack as if the two
    // were independent findings. A blocking gate that passes over an empty population is a gate
    // that certifies nothing, and it was the reason that pair looked valid enough to read.
    const entry = gate(
      { ...sound, domainOrigin: { storedWithDomain: 0, storedWithoutDomain: 0, unscopedIn: 0, widenedIn: 0 } },
      'V44-domain-accounted',
    );
    expect(entry.pass).toBe(false);
    expect(entry.blocking).toBe(true);
    expect(entry.actual).toBe('the store holds no item, so there is no ledger to account for');
  });

  it('V48 is absent when the run does not report its statements', () => {
    // Same rule as the gates above it: a run that executed no statement itself cannot report
    // whether its statements were answered, and must not carry a green tick about it.
    expect(buildValidityGates(sound).some((entry) => entry.id === 'V48-statements-answered')).toBe(false);
  });

  it('V48 passes while the deadline killed at most a hundredth of the statements', () => {
    const entry = gate(
      { ...sound, statements: { statements: 1228, deadlines: 1, truncations: 0 } },
      'V48-statements-answered',
    );
    expect(entry.pass).toBe(true);
    expect(entry.blocking).toBe(true);
    expect(entry.actual).toBe('1 of 1228 statement(s) hit the deadline, 0 truncated');
  });

  it('V48 fails when the suite was describing its own timeout', () => {
    // The failure this exists for: forty statements killed is not forty wrong answers, and a rate
    // of accuracy computed from them is a rate of how long the queries take.
    const entry = gate(
      { ...sound, statements: { statements: 200, deadlines: 40, truncations: 3 } },
      'V48-statements-answered',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toBe('40 of 200 statement(s) hit the deadline, 3 truncated');
  });

  it('V48 fails when the execution that would decide it never happened', () => {
    // Zero statements is not "no deadlines". A lane that reports no execution has no reading to
    // stand on, and 0/0 read as a share would pass every run that never reached the judging phase.
    expect(
      gate({ ...sound, statements: { statements: 0, deadlines: 0, truncations: 0 } }, 'V48-statements-answered')
        .pass,
    ).toBe(false);
  });

  it('V49 is absent when no arm truncates the pack', () => {
    // A gate that always passes is a comment. A run with no one-slot arm has no truncation to
    // check, and a green tick about it would be a tick about nothing.
    expect(buildValidityGates(sound).some((entry) => entry.id === 'V49-dose-truncated')).toBe(false);
  });

  it('V49 passes when every prompt carried at most one item and the arm changed the pack', () => {
    const entry = gate(
      {
        ...sound,
        dose: { arm: 'full-one', prompts: 1534, overBudget: 0, differsFromFull: 1191, questions: 1534 },
      },
      'V49-dose-truncated',
    );
    expect(entry.pass).toBe(true);
    expect(entry.blocking).toBe(true);
    expect(entry.actual).toBe('full-one: 1534 prompts, 0 over one item, 1191/1534 differ from full (77.6%)');
  });

  it('V49 fails when a prompt of the one-slot arm still carried two items', () => {
    // The failure this exists for: a budget applied after the render, or a pack that reached the
    // prompt with the item the truncation was supposed to remove. The arm would then be `full`
    // under a second name and its difference of zero would read as a null result.
    const entry = gate(
      {
        ...sound,
        dose: { arm: 'full-one', prompts: 1534, overBudget: 3, differsFromFull: 1191, questions: 1534 },
      },
      'V49-dose-truncated',
    );
    expect(entry.pass).toBe(false);
  });

  it('V49 fails when the truncation changed nothing', () => {
    // Every store offered exactly one item, so the arm asked the same question `full` asked. A
    // delta of zero here is a fact about the store, not about the budget.
    const entry = gate(
      {
        ...sound,
        dose: { arm: 'full-one', prompts: 1534, overBudget: 0, differsFromFull: 0, questions: 1534 },
      },
      'V49-dose-truncated',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toContain('(0.0%)');
  });

  it('V49 fails when the arm did not ask every question', () => {
    // A prompt lost between the plan and the call is a question the arm never measured, and the
    // pairing would silently narrow to the questions that survived.
    const entry = gate(
      {
        ...sound,
        dose: { arm: 'full-one', prompts: 1500, overBudget: 0, differsFromFull: 1191, questions: 1534 },
      },
      'V49-dose-truncated',
    );
    expect(entry.pass).toBe(false);
  });

  it('V49 reads a zero denominator as nothing rather than as a ratio', () => {
    // A run that built the arm and lost every prompt to the fold loop would divide by zero here.
    // The reading it must produce is a failure, not Infinity, so the guard is part of the gate.
    const entry = gate(
      { ...sound, dose: { arm: 'full-one', prompts: 0, overBudget: 0, differsFromFull: 0, questions: 0 } },
      'V49-dose-truncated',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toContain('(0.0%)');
  });

  it('V50 is absent when no arm admits per question', () => {
    expect(buildValidityGates(sound).some((entry) => entry.id === 'V50-admission-engaged')).toBe(false);
  });

  const admitted = { floor: 0.25, kept: 900, total: 1400, helped: 12, harmed: 9, reason: 'fitted' as const };

  it('V50 passes when every fold fitted a floor that both admitted and refused', () => {
    const entry = gate(
      {
        ...sound,
        admission: {
          arm: 'full-accepted',
          control: 'full-one',
          folds: [{ fold: 0, ...admitted }],
          admitted: 966,
          questions: 1534,
        },
      },
      'V50-admission-engaged',
    );
    expect(entry.pass).toBe(true);
    expect(entry.blocking).toBe(true);
    expect(entry.actual).toContain('admitted 966/1534 (63.0%)');
    expect(entry.actual).toContain('fold 0: floor 0.250, kept 900/1400, net 3, fitted');
  });

  it('V50 fails when a fold could not price a floor', () => {
    // `no-evidence` is the same failure as a fitted floor of zero wearing a different label: the
    // arm is `full-one` under a second name, and the comparison with `full-one` is a difference
    // of nothing measured twice.
    const entry = gate(
      {
        ...sound,
        admission: {
          arm: 'full-accepted',
          control: 'full-one',
          folds: [{ fold: 0, ...admitted, reason: 'no-evidence' as const }],
          admitted: 966,
          questions: 1534,
        },
      },
      'V50-admission-engaged',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toContain('unevidenced folds 1');
  });

  it('V50 fails when the floor admitted every question', () => {
    // A floor of zero keeps the whole population, so the arm is its own control. This is the
    // reading that would otherwise be published as "admission does not help".
    const entry = gate(
      {
        ...sound,
        admission: {
          arm: 'full-accepted',
          control: 'full-one',
          folds: [{ fold: 0, ...admitted, floor: 0 }],
          admitted: 1534,
          questions: 1534,
        },
      },
      'V50-admission-engaged',
    );
    expect(entry.pass).toBe(false);
  });

  it('V50 fails when the floor admitted nothing', () => {
    // The other degenerate case: an arm that sent no note at all is `none`, and its delta against
    // `full-one` is the whole value of the memory wearing the name of a selection rule.
    const entry = gate(
      {
        ...sound,
        admission: {
          arm: 'full-accepted',
          control: 'full-one',
          folds: [{ fold: 0, ...admitted }],
          admitted: 0,
          questions: 1534,
        },
      },
      'V50-admission-engaged',
    );
    expect(entry.pass).toBe(false);
  });

  it('V50 reads a zero denominator as nothing rather than as a ratio', () => {
    // The same guard as V49's, for the same reason: an admission arm that was asked no question
    // has no admission rate, and 0/0 printed as a share would read as a clean zero.
    const entry = gate(
      {
        ...sound,
        admission: {
          arm: 'full-accepted',
          control: 'full-one',
          folds: [{ fold: 0, ...admitted }],
          admitted: 0,
          questions: 0,
        },
      },
      'V50-admission-engaged',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toContain('admitted 0/0 (0.0%)');
  });

  it('V50 fails when no fold ran at all', () => {
    const entry = gate(
      {
        ...sound,
        admission: { arm: 'full-accepted', control: 'full-one', folds: [], admitted: 10, questions: 100 },
      },
      'V50-admission-engaged',
    );
    expect(entry.pass).toBe(false);
  });

  it('V51 is absent when no channel arm ran', () => {
    // A gate that always passes is a comment. A run with no channel arm has no channel to certify
    // and must not report a green tick about one.
    expect(buildValidityGates(sound).some((entry) => entry.id === 'V51-channel-applied')).toBe(false);
  });

  it('V51 passes when the value annotator annotated and the pruner pruned', () => {
    const entry = gate(
      {
        ...sound,
        channels: [
          { arm: 'values', kind: 'values', applied: 1534, asked: 1534, floor: 0.95, expects: 'values at least 95% of prompts' },
          { arm: 'linked', kind: 'linked', applied: 41, asked: 1534, floor: 0.01, expects: 'linked at least 1%' },
        ],
      },
      'V51-channel-applied',
    );
    expect(entry.pass).toBe(true);
    expect(entry.blocking).toBe(true);
    expect(entry.actual).toContain('values (values): 1534/1534 = 100.0%');
    expect(entry.actual).toContain('linked (linked): 41/1534 = 2.7%');
  });

  it('V51 fails when the value annotator reached too few prompts', () => {
    // Half the prompts without the annotation is a different arm from the one the name describes,
    // and the delta it reports is about the half it reached and not about the channel.
    const entry = gate(
      { ...sound, channels: [{ arm: 'values', kind: 'values', applied: 700, asked: 1534, floor: 0.95, expects: 'values at least 95% of prompts' }] },
      'V51-channel-applied',
    );
    expect(entry.pass).toBe(false);
  });

  it('V51 holds the annotation to its floor exactly, not loosely', () => {
    // 0.95 × 1534 is not an integer, so the boundary is exercised at the count that rounds to it:
    // 1458/1534 is 95.04% and must pass, 1457 is 94.98% and must not.
    const at = gate(
      { ...sound, channels: [{ arm: 'values', kind: 'values', applied: 1458, asked: 1534, floor: 0.95, expects: 'values at least 95% of prompts' }] },
      'V51-channel-applied',
    );
    const below = gate(
      { ...sound, channels: [{ arm: 'values', kind: 'values', applied: 1457, asked: 1534, floor: 0.95, expects: 'values at least 95% of prompts' }] },
      'V51-channel-applied',
    );
    expect(at.pass).toBe(true);
    expect(below.pass).toBe(false);
  });

  it('V51 fails when the pruner never pruned', () => {
    // A linker that keeps every table is the control under another name, and this record has
    // published a pruning result once before without checking which of the two it had.
    const entry = gate(
      { ...sound, channels: [{ arm: 'linked', kind: 'linked', applied: 0, asked: 1534, floor: 0.01, expects: 'linked at least 1%' }] },
      'V51-channel-applied',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toContain('linked (linked): 0/1534 = 0.0%');
  });

  it('V51 reads a zero denominator as nothing rather than as a ratio', () => {
    const entry = gate(
      { ...sound, channels: [{ arm: 'values', kind: 'values', applied: 0, asked: 0, floor: 0.95, expects: 'values at least 95% of prompts' }] },
      'V51-channel-applied',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toContain('0/0 = 0.0%');
  });

  it('V45 is absent when the run scored no clearance pair', () => {
    // A gate that always passes is a comment: a run with no clearance arm has nothing to dose-match
    // and must not report a green tick about it.
    expect(buildValidityGates(sound).some((entry) => entry.id === 'V45-clearance-dose-matched')).toBe(false);
  });

  it('V45 passes when every question was scored at the same dose in both arms', () => {
    const entry = gate(
      {
        ...sound,
        clearance: {
          arm: 'full-cleared',
          control: 'full-cleared-sampled',
          questions: 350,
          mismatched: 0,
          identical: 90,
          dropped: 412,
          meanCleared: 1.21,
          meanControl: 1.21,
        },
      },
      'V45-clearance-dose-matched',
    );
    expect(entry.pass).toBe(true);
    expect(entry.blocking).toBe(true);
    expect(entry.actual).toBe(
      '0 mismatched of 350 question(s), 90 identical, 412 item(s) cleared, mean items 1.21 (full-cleared) vs 1.21 (full-cleared-sampled)',
    );
  });

  it('V45 fails when the budget admitted a different number of items in the two arms', () => {
    // The failure this exists for. The two arms drop the same *count* before the character budget,
    // and the budget then admits whole items: survivors of different lengths render as different
    // numbers of items, which moves the dose and makes the delta uninterpretable after the fact.
    const entry = gate(
      {
        ...sound,
        clearance: {
          arm: 'full-cleared',
          control: 'full-cleared-sampled',
          questions: 350,
          mismatched: 7,
          identical: 90,
          dropped: 412,
          meanCleared: 1.19,
          meanControl: 1.23,
        },
      },
      'V45-clearance-dose-matched',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toContain('7 mismatched of 350');
  });

  it('V45 fails when clearance changed no pack, which makes the two arms one condition', () => {
    const entry = gate(
      {
        ...sound,
        clearance: {
          arm: 'full-cleared',
          control: 'full-cleared-sampled',
          questions: 350,
          mismatched: 0,
          identical: 350,
          dropped: 0,
          meanCleared: 1.85,
          meanControl: 1.85,
        },
      },
      'V45-clearance-dose-matched',
    );
    expect(entry.pass).toBe(false);
    expect(entry.actual).toContain('350 identical');
  });


  describe('V46-raw-is-verbatim', () => {
    it('is absent when no arm injects raw events', () => {
      expect(buildValidityGates(sound).some((entry) => entry.id === 'V46-raw-is-verbatim')).toBe(false);
    });

    it('passes when every rendered block is byte-identical', () => {
      const entry = gate(
        { ...sound, raw: { arm: 'full-raw', cells: 1_050, verbatim: 1_050, skipped: 12 } },
        'V46-raw-is-verbatim',
      );
      expect(entry.pass).toBe(true);
      expect(entry.blocking).toBe(true);
      expect(entry.actual).toBe(
        '1050/1050 rendered event(s) byte-identical (full-raw), 12 event(s) skipped as too long',
      );
    });

    it('fails when a single block was rewritten', () => {
      const entry = gate(
        { ...sound, raw: { arm: 'full-raw', cells: 1_050, verbatim: 1_049, skipped: 0 } },
        'V46-raw-is-verbatim',
      );
      expect(entry.pass).toBe(false);
      expect(entry.actual).toContain('1049/1050');
    });

    it('prints the block it rejected, because a count is a verdict and a sample is a diagnosis', () => {
      // The first version of this gate reported `1103/1632` and cost a dispatch to explain: it could
      // not say which of the three fields was being rewritten. The sample is never interpreted.
      const entry = gate(
        {
          ...sound,
          raw: {
            arm: 'full-raw',
            cells: 1_050,
            verbatim: 1_049,
            skipped: 0,
            sample: 'Attempt: SELECT 1',
          },
        },
        'V46-raw-is-verbatim',
      );
      expect(entry.pass).toBe(false);
      expect(entry.actual).toContain('first mismatch: "Attempt: SELECT 1"');
    });

    it('fails when the arm rendered no payload at all, which is none under a second name', () => {
      const entry = gate(
        { ...sound, raw: { arm: 'full-raw', cells: 0, verbatim: 0, skipped: 340 } },
        'V46-raw-is-verbatim',
      );
      expect(entry.pass).toBe(false);
    });
  });

  describe('V47-evidence-ablated', () => {
    const pair = [
      { arm: 'none', prompts: 350, carrying: 350, expected: true },
      { arm: 'none-noevidence', prompts: 350, carrying: 0, expected: false },
      { arm: 'full', prompts: 350, carrying: 350, expected: true },
      { arm: 'full-noevidence', prompts: 350, carrying: 0, expected: false },
    ];

    it('is absent when no arm ablates the sentence', () => {
      // A gate that always passes is a comment, and this one would be worse than a comment: it would
      // say the ablation was verified on runs that never ablated anything.
      expect(buildValidityGates(sound).some((entry) => entry.id === 'V47-evidence-ablated')).toBe(false);
    });

    it('passes when the four cells are what they claim to be', () => {
      const entry = gate({ ...sound, evidence: pair }, 'V47-evidence-ablated');
      expect(entry.pass).toBe(true);
      expect(entry.blocking).toBe(true);
      expect(entry.actual).toBe(
        'none: 350/350, none-noevidence: 0/350 expected none, full: 350/350, ' +
          'full-noevidence: 0/350 expected none',
      );
    });

    it('fails when the ablation left the sentence in, which is none under a second name', () => {
      // The exact failure this record has caught in a framing arm, a dose control and a verbatim
      // checker. Its difference from `none` would be read as "the evidence costs nothing" when the
      // truth is that the evidence was still there.
      const entry = gate(
        {
          ...sound,
          evidence: pair.map((cell) =>
            cell.arm === 'none-noevidence' ? { ...cell, carrying: 12 } : cell,
          ),
        },
        'V47-evidence-ablated',
      );
      expect(entry.pass).toBe(false);
      expect(entry.actual).toContain('disagrees: none-noevidence');
    });

    it('fails when a shipped arm lost the sentence, which would move every published baseline', () => {
      const entry = gate(
        { ...sound, evidence: pair.map((cell) => (cell.arm === 'none' ? { ...cell, carrying: 349 } : cell)) },
        'V47-evidence-ablated',
      );
      expect(entry.pass).toBe(false);
      expect(entry.actual).toContain('disagrees: none');
    });

    it('fails when the ablation reached fewer questions than the arm it ablates', () => {
      // A count alone cannot see this: 0 of 300 is a perfect ablation of a smaller experiment.
      const entry = gate(
        {
          ...sound,
          evidence: pair.map((cell) => (cell.arm === 'full-noevidence' ? { ...cell, prompts: 300 } : cell)),
        },
        'V47-evidence-ablated',
      );
      expect(entry.pass).toBe(false);
      expect(entry.actual).toContain('disagrees: full-noevidence');
    });

    it('fails when nothing carried the sentence at all, which is a broken 2x2 rather than a clean one', () => {
      const entry = gate(
        { ...sound, evidence: pair.map((cell) => (cell.expected ? { ...cell, carrying: 0 } : cell)) },
        'V47-evidence-ablated',
      );
      expect(entry.pass).toBe(false);
    });
  });

  it('leaves exactly one advisory gate, and it is the one about a subset', () => {
    // `V5-resolution` left this list in stage 2 for the reason recorded above it. `V9-subset-size`
    // stays: a small qualifying subset describes how much of a corpus the claim reaches, and the
    // artefact states it rather than refusing to publish the reach.
    const advisory = buildValidityGates({
      ...sound,
      subset: { qualifying: 140, minimum: 100 },
    })
      .filter((entry) => !entry.blocking)
      .map((entry) => entry.id);
    expect(advisory).toEqual(['V9-subset-size']);
  });
});

describe('armPairsAgainstFull', () => {
  it('pairs each control against full on the questions both answered', () => {
    const rows = [
      { full: true, arms: { 'full-plain': true, gated: false } },
      { full: true, arms: { 'full-plain': false, gated: false } },
      { full: false, arms: { 'full-plain': false, gated: false } },
      { full: false, arms: { 'full-plain': false, gated: false } },
    ];
    const pairs = armPairsAgainstFull(rows);
    const plain = pairs.find((pair) => pair.arm === 'full-plain');
    const gated = pairs.find((pair) => pair.arm === 'gated');
    // `full-plain` is right once where `full` is right, and wrong once where it is;
    // `gated` never passes. Both deltas are against `full`, not against `none`.
    expect(plain).toMatchObject({ n: 4, lost: 1, gained: 0, deltaPp: -25 });
    expect(gated).toMatchObject({ n: 4, lost: 2, gained: 0, deltaPp: -50 });
  });

  it('skips questions an arm never answered instead of counting them as failures', () => {
    // A control that was not configured for a case has no outcome. Counting absence
    // as a loss would let a partially-run arm look worse than it measured.
    const rows = [
      { full: true, arms: { gated: undefined } },
      { full: true, arms: { gated: false } },
    ];
    const [pair] = armPairsAgainstFull(rows);
    expect(pair).toMatchObject({ arm: 'gated', n: 1, lost: 1 });
  });

  it('reports no pairs when no control ran', () => {
    expect(armPairsAgainstFull([{ full: true, arms: {} }])).toEqual([]);
  });

  it('leaves the interval touching zero when the two arms never disagree', () => {
    const rows = Array.from({ length: 20 }, () => ({ full: true, arms: { oracle: true } }));
    const [pair] = armPairsAgainstFull(rows);
    expect(pair).toMatchObject({ n: 20, deltaPp: 0, lost: 0, gained: 0, p: 1 });
    expect(pair?.ciLowPp).toBe(0);
    expect(pair?.ciHighPp).toBe(0);
  });
});

describe('armPairBetween', () => {
  it('pairs two controls on the questions both answered', () => {
    // The contrast R25 registers: neither side is `full`, so `armPairsAgainstFull` cannot express it
    // and subtracting two deltas would give a point estimate with no interval.
    const rows = [
      { full: true, none: false, 'full-one': true, 'full-accepted': true },
      { full: false, none: false, 'full-one': true, 'full-accepted': false },
      { full: true, none: true, 'full-one': true, 'full-accepted': false },
      { full: true, none: true, 'full-one': true, 'full-accepted': true },
    ];
    const pair = armPairBetween(rows, 'full-accepted', 'full-one');
    expect(pair).toMatchObject({ arm: 'full-accepted', n: 4, gained: 0, lost: 2, deltaPp: -50 });
  });

  it('reads the left arm as the treatment', () => {
    // The sign convention is the whole report: `deltaPp` is `left - right`, so a positive number
    // means the admission arm beat truncation. A flipped sign here is a published error.
    const rows = [
      { 'full-one': false, 'full-accepted': true },
      { 'full-one': false, 'full-accepted': true },
      { 'full-one': true, 'full-accepted': true },
    ];
    expect(armPairBetween(rows, 'full-accepted', 'full-one')).toMatchObject({ gained: 2, lost: 0 });
    expect(armPairBetween(rows, 'full-one', 'full-accepted')).toMatchObject({ gained: 0, lost: 2 });
  });

  it('skips questions where either side has no outcome', () => {
    // A refused question has an outcome (it was asked with an empty block), but an arm the run never
    // configured has none. The two must not be conflated, or a partially run arm reads as one that
    // answered wrongly on every question it was not asked.
    const rows = [
      { 'full-one': true, 'full-accepted': undefined },
      { 'full-one': false, 'full-accepted': true },
    ];
    expect(armPairBetween(rows, 'full-accepted', 'full-one')).toMatchObject({ n: 1, gained: 1 });
  });

  it('returns nothing when no question carries both arms', () => {
    // Not a zero: a pair nothing measured has no estimate, and a fabricated interval around it would
    // be the most confident possible statement about no data.
    expect(armPairBetween([{ 'full-one': true }], 'full-accepted', 'full-one')).toBeUndefined();
    expect(armPairBetween([], 'a', 'b')).toBeUndefined();
  });

  it('agrees with the against-full pairing when the pair is full and a control', () => {
    // Two estimators over the same rows must give the same answer, or one of them is wrong for the
    // pairs where both apply and a reader has to know which.
    const rows = [
      { full: true, arms: { gated: false } },
      { full: true, arms: { gated: true } },
      { full: false, arms: { gated: false } },
    ];
    const viaFull = armPairsAgainstFull(rows)[0];
    const direct = armPairBetween(
      rows.map((row) => ({ full: row.full, gated: row.arms.gated })),
      'gated',
      'full',
    );
    expect(direct?.deltaPp).toBe(viaFull?.deltaPp);
    expect(direct?.n).toBe(viaFull?.n);
    expect(direct?.lost).toBe(viaFull?.lost);
    expect(direct?.gained).toBe(viaFull?.gained);
  });
});

describe('the critique prompt', () => {
  const base = {
    question: 'How many students?',
    evidence: '',
    ddl: 'CREATE TABLE students (id INTEGER);',
    pack: '{"id":"k1","statement":"x"}',
    stated: false,
    convention: NO_CONVENTION,
  };

  it('asks for one decision per item before the query', () => {
    const prompt = promptFor({ ...base, critique: true });
    expect(prompt).toContain('<id>: apply');
    expect(prompt).toContain('use only the items you marked apply');
    // The instruction has to sit after the block it refers to and before the question,
    // or "that block" names the wrong text.
    expect(prompt.indexOf('decide for each item')).toBeGreaterThan(prompt.indexOf('{"id":"k1"'));
    expect(prompt.indexOf('decide for each item')).toBeLessThan(prompt.indexOf('Question:'));
  });

  it('leaves the ordinary prompt untouched', () => {
    expect(promptFor(base)).not.toContain('decide for each item');
    expect(promptFor({ ...base, critique: false })).not.toContain('decide for each item');
  });

  it('does not ask for decisions about a pack that was not injected', () => {
    // An instruction to judge an empty block is an instruction the model has to invent
    // a subject for, which is the failure mode the empty pack exists to avoid.
    const prompt = promptFor({ ...base, pack: '', critique: true });
    expect(prompt).not.toContain('decide for each item');
  });
});

describe('promptFor pack position', () => {
  const base = {
    question: 'How many students?',
    evidence: '',
    ddl: 'CREATE TABLE s (id INTEGER)',
    pack: '- rule one',
    stated: false,
    convention: undefined,
  };

  it('puts the pack before the question by default, which is what every published number used', () => {
    const prompt = promptFor(base);
    expect(prompt.indexOf('- rule one')).toBeLessThan(prompt.indexOf('Question: How many students?'));
  });

  it('puts the pack after the question when asked, and changes nothing else', () => {
    const early = promptFor(base);
    const late = promptFor({ ...base, packPosition: 'after' });
    expect(late.indexOf('Question: How many students?')).toBeLessThan(late.indexOf('- rule one'));
    // Same lines, one moved: the arm is position, not wording.
    expect(late.split('\n\n').sort()).toEqual(early.split('\n\n').sort());
  });

  it('does not duplicate the question when the pack is empty and placed after it', () => {
    const prompt = promptFor({ ...base, pack: '', packPosition: 'after' });
    expect(prompt.match(/Question:/g)).toHaveLength(1);
  });
});

describe('anchorPromptFor', () => {
  const base = {
    question: 'How many students?',
    evidence: '',
    ddl: 'CREATE TABLE s (id INTEGER)',
    draft: 'SELECT COUNT(*) FROM s',
    pack: '- rule one',
  };

  it('carries the draft verbatim, because the draft is what the model is being asked to keep', () => {
    expect(anchorPromptFor(base)).toContain('SELECT COUNT(*) FROM s');
  });

  it('puts the question before the rules, so the rules cannot shape the reading of it', () => {
    const prompt = anchorPromptFor(base);
    expect(prompt.indexOf('Question: How many students?')).toBeLessThan(prompt.indexOf('- rule one'));
    expect(prompt.indexOf('A first attempt')).toBeLessThan(prompt.indexOf('- rule one'));
  });

  it('makes doing nothing the default, which is the failure the arm exists for', () => {
    const prompt = anchorPromptFor(base);
    expect(prompt).toContain('If none applies, return the first attempt unchanged.');
    expect(prompt).toContain('change only what it justifies');
    expect(prompt).toContain('may not apply to this one');
  });

  it('omits the rules block entirely when the pack is empty', () => {
    const prompt = anchorPromptFor({ ...base, pack: '' });
    expect(prompt).not.toContain('Conventions learned from earlier corrections');
    expect(prompt).not.toContain('If none applies');
  });

  it('keeps the evidence when the benchmark supplies it', () => {
    const prompt = anchorPromptFor({ ...base, evidence: 'rate = count / enrollment' });
    expect(prompt).toContain('Evidence (may be wrong; it is external knowledge):');
  });
});

describe('anchorPromptFor modes', () => {
  const base = {
    question: 'How many students?',
    evidence: '',
    ddl: 'CREATE TABLE s (id INTEGER)',
    draft: 'SELECT COUNT(*) FROM s',
    pack: '- {"when":"the question counts rows","statement":"count with COUNT(*)"}',
  };

  it('keeps the conservative reading as the default, so an existing arm cannot change by accident', () => {
    expect(anchorPromptFor(base)).toBe(anchorPromptFor(base, 'conservative'));
    expect(anchorPromptFor(base)).toContain('return the first attempt unchanged');
  });

  it('changes one sentence between modes and nothing else', () => {
    const conservative = anchorPromptFor(base).split('\n\n');
    const conditional = anchorPromptFor(base, 'conditional').split('\n\n');
    // Same number of blocks, same blocks except the last: the arms differ in the
    // instruction and nothing else, which is what makes the comparison one variable.
    expect(conditional).toHaveLength(conservative.length);
    expect(conditional.slice(0, -1)).toEqual(conservative.slice(0, -1));
    expect(conditional.at(-1)).not.toBe(conservative.at(-1));
  });

  it('tells the conditional arm to act on a condition that holds, and to check it', () => {
    const prompt = anchorPromptFor(base, 'conditional');
    expect(prompt).toContain('Check that condition against the question above.');
    expect(prompt).toContain('apply that item even where the first attempt disagrees with it');
    expect(prompt).toContain('change nothing else');
  });

  it('still makes doing nothing the default when no condition holds', () => {
    expect(anchorPromptFor(base, 'conditional')).toContain('return the first attempt unchanged');
  });

  it('carries no instruction at all when the pack is empty, in either mode', () => {
    for (const mode of ['conservative', 'conditional'] as const) {
      const prompt = anchorPromptFor({ ...base, pack: '' }, mode);
      expect(prompt).not.toContain('first attempt unchanged');
      expect(prompt).not.toContain('Check that condition');
    }
  });

  it('renders the hold instruction with no block, which no other mode can', () => {
    // The arm `full-anchored-hold` is the block's own instruction with the reference to the
    // block removed, so that it can be shown a pack and still be compared with `full-anchored`
    // as one sentence. Reading it with an empty pack is the same prompt `anchor-blank` plus
    // that sentence would carry, which is how the permission is measured on its own.
    const prompt = anchorPromptFor({ ...base, pack: '' }, 'hold');
    expect(prompt).toContain('Change the first attempt only if it is wrong');
    expect(prompt).toContain('return it unchanged');
    expect(prompt).not.toContain('Conventions learned');
  });

  it('keeps the block and changes only the instruction against the conservative arm', () => {
    const conservative = anchorPromptFor(base).split('\n\n');
    const hold = anchorPromptFor(base, 'hold').split('\n\n');
    expect(hold).toHaveLength(conservative.length);
    expect(hold.slice(0, -1)).toEqual(conservative.slice(0, -1));
    expect(hold.at(-1)).not.toBe(conservative.at(-1));
  });

  it('makes a change conditional on being wrong rather than on being justified', () => {
    // The difference the arm exists for: conservative asks whether an item earns the change,
    // hold asks whether the draft needs one. Both end at "return it unchanged".
    expect(anchorPromptFor(base, 'hold')).toContain('only in the way that makes it right');
    expect(anchorPromptFor(base, 'hold')).not.toContain('apply that item');
  });

  it('makes the four cells a square: the two hold prompts differ in the block alone', () => {
    // `anchor-hold` and `full-anchored-hold` are the permissive row; `anchor-blank` and
    // `full-anchored` are the conservative row. For the 2×2 to be readable as two main effects,
    // moving along a row must change the block and nothing else — so the block is removable
    // from one prompt and the rest must be the other prompt, block for block.
    const withBlock = anchorPromptFor(base, 'hold').split('\n\n');
    const withoutBlock = anchorPromptFor({ ...base, pack: '' }, 'hold').split('\n\n');
    expect(withBlock).toHaveLength(withoutBlock.length + 1);
    expect(withBlock.filter((block) => !block.startsWith('Conventions learned'))).toEqual(withoutBlock);
  });
});

describe('retryPromptFor', () => {
  const base = {
    question: 'How many students?',
    evidence: '',
    ddl: 'CREATE TABLE s (id INTEGER)',
    attempt: 'SELECT COUNT(*) FROM missing',
    failure: 'it failed with: no such table: missing',
    pack: '- {"statement":"count rows with COUNT(*)"}',
  };

  it('states the failure in the terms the system observed, not a diagnosis', () => {
    const prompt = retryPromptFor(base);
    expect(prompt).toContain('That attempt did not work: it failed with: no such table: missing');
    // The arm measures the retry, so inventing a cause would make it measure the invention.
    expect(prompt).not.toContain('the table does not exist');
  });

  it('puts the attempt and the failure before the pack, so the failure frames it', () => {
    const prompt = retryPromptFor(base);
    expect(prompt.indexOf('An earlier attempt')).toBeLessThan(prompt.indexOf('Conventions learned'));
    expect(prompt.indexOf('did not work')).toBeLessThan(prompt.indexOf('Conventions learned'));
  });

  it('asks the model to check the conventions against the failure', () => {
    const prompt = retryPromptFor(base);
    expect(prompt).toContain('Check whether one of those conventions explains the failure.');
    expect(prompt).toContain('If none does, write a different query that answers the question.');
  });

  it('carries no conventions block and no instruction when the pack is empty', () => {
    const prompt = retryPromptFor({ ...base, pack: '' });
    expect(prompt).not.toContain('Conventions learned');
    expect(prompt).not.toContain('Check whether one of those conventions');
    expect(prompt).toContain('That attempt did not work');
  });

  it('keeps the evidence line when the benchmark supplies any', () => {
    expect(retryPromptFor({ ...base, evidence: 'rate = count / enrolment' })).toContain(
      'Evidence (may be wrong; it is external knowledge):',
    );
  });

  it('asks for a repair when the block holds repairs', () => {
    const prompt = retryPromptFor({ ...base, packKind: 'repair' });
    expect(prompt).toContain('Repairs of earlier failures, each with the reason it was wrong');
    expect(prompt).toContain('Check whether one of those failures is this failure.');
    expect(prompt).not.toContain('Check whether one of those conventions explains the failure.');
  });

  it('labels a raw block as evidence rather than as advice, and asks a retry to match it', () => {
    // The raw form is the one block whose items are not statements about the workspace, so a retry
    // prompt that called them conventions would be asking the model to generalise from an event.
    const prompt = retryPromptFor({ ...base, packKind: 'raw' });
    expect(prompt).toContain('Earlier questions on this database, each with the query');
    expect(prompt).toContain('Check whether this failure is the one an item shows.');
    expect(prompt).not.toContain('Check whether one of those conventions explains the failure.');
  });

  it('labels nothing when a repair arm has no repair to show', () => {
    // An empty pack under the repair form must render exactly as an empty pack under the
    // rule form: the arm would otherwise differ from `retry-blank` in its instructions
    // rather than in what it was given.
    expect(retryPromptFor({ ...base, pack: '', packKind: 'repair' })).toBe(
      retryPromptFor({ ...base, pack: '' }),
    );
  });
});

describe('mismatchNote', () => {
  const shape = (over: Partial<{ ok: boolean; error: string; rows: number; columns: string[] }>) => ({
    ok: true,
    rows: 1,
    columns: ['count'],
    ...over,
  });

  it('quotes the driver when the attempt did not run', () => {
    expect(mismatchNote(shape({ ok: false, error: 'Error: no such column: t2.raceId' }), shape({}))).toBe(
      'it failed: Error: no such column: t2.raceId',
    );
  });

  it('says so when the driver gave no message', () => {
    // The type allows an absent error, and a note that rendered "undefined" would be
    // indistinguishable from a diagnosis nobody made.
    expect(mismatchNote({ ok: false, rows: 0, columns: [] }, shape({}))).toBe(
      'it failed: the driver gave no message',
    );
  });

  it('compares row counts before column names', () => {
    // A join that multiplies rows also renames them; the count is the cause and the
    // names are the symptom, so the note leads with the count.
    expect(mismatchNote(shape({ rows: 12 }), shape({ rows: 1 }))).toBe(
      'it returned 12 rows where the corrected query returns 1',
    );
  });

  it('names both column lists when only the projection differs', () => {
    expect(mismatchNote(shape({ columns: ['name'] }), shape({ columns: ['forename', 'surname'] }))).toBe(
      'it returned columns [name] where the corrected query returns [forename, surname]',
    );
  });

  it('falls back to the values when the shape agrees', () => {
    expect(mismatchNote(shape({}), shape({}))).toBe(
      "it returned the corrected query's columns and row count, but different values",
    );
  });

  it('does not claim a difference it did not measure when the correction itself failed', () => {
    expect(mismatchNote(shape({}), shape({ ok: false, error: 'boom' }))).toBe(
      'it ran but returned the wrong rows',
    );
  });
});

describe('retrySubset', () => {
  const row = (retried: boolean, base: boolean, arm: boolean) => ({
    retried,
    withoutMemoryCorrect: base,
    arms: { 'retry-blank': arm } as Record<string, boolean | undefined>,
  });

  it('says nothing when no question was retried', () => {
    // An empty block rather than a zero: a run where nothing failed measured no retry arm,
    // and a delta of 0pp would read as a measured null.
    expect(retrySubset([row(false, false, true)])).toEqual([]);
  });

  it('measures the arm on the retried questions only', () => {
    const cases = [
      row(true, false, true),
      row(true, false, false),
      row(true, true, true),
      // Excluded: its first answer worked, so no retry arm touched it.
      row(false, false, false),
    ];
    const rows = retrySubset(cases, 7, 200);
    const blank = rows.find((entry) => entry.arm === 'retry-blank');
    expect(blank).toBeDefined();
    expect(blank?.n).toBe(3);
    expect(blank?.withoutMemoryAccuracy).toBeCloseTo(1 / 3, 6);
    expect(blank?.accuracy).toBeCloseTo(2 / 3, 6);
    expect(blank?.gained).toBe(1);
    expect(blank?.lost).toBe(0);
    expect(blank?.deltaPp).toBeCloseTo(100 / 3, 6);
  });

  it('reports an arm that only some retried questions carry', () => {
    const cases = [
      { retried: true, withoutMemoryCorrect: false, arms: { 'retry-blank': true } },
      { retried: true, withoutMemoryCorrect: false, arms: {} },
    ];
    const rows = retrySubset(cases, 7, 200);
    expect(rows).toHaveLength(1);
    // The question without the arm is not a failure of the arm; it is not a pair.
    expect(rows[0]?.n).toBe(1);
  });
});

describe('the pack is labelled by what it holds', () => {
  const prompt = (packKind?: 'rule' | 'repair') =>
    promptFor({
      question: 'How many races?',
      evidence: '',
      ddl: 'CREATE TABLE races (raceId INT);',
      pack: '{"statement":"x"}',
      stated: false,
      convention: NO_CONVENTION,
      ...(packKind === undefined ? {} : { packKind }),
    });

  it('keeps the rule wording by default, because every published number used it', () => {
    expect(prompt()).toContain('Workspace conventions learned from earlier corrections:');
    expect(prompt('rule')).toBe(prompt());
  });

  it('calls a repair note what it is', () => {
    const text = prompt('repair');
    expect(text).toContain('Repairs of earlier failures, each with the reason it was wrong');
    expect(text).not.toContain('Workspace conventions learned from earlier corrections:');
  });

  it('leaves an empty pack unlabelled either way', () => {
    const empty = promptFor({
      question: 'q',
      evidence: '',
      ddl: 'd',
      pack: '',
      stated: false,
      convention: NO_CONVENTION,
      packKind: 'repair',
    });
    expect(empty).not.toContain('Repairs of earlier failures');
  });
});

describe('is the pack about the question', () => {
  it('reads identifiers out of a statement, not keywords', () => {
    const identifiers = sqlIdentifiers('SELECT s.school, AVG(e.score) FROM schools s JOIN exams e ON s.id = e.schoolId');
    expect(identifiers.has('schools')).toBe(true);
    expect(identifiers.has('exams')).toBe(true);
    expect(identifiers.has('score')).toBe(true);
    expect(identifiers.has('select')).toBe(false);
    expect(identifiers.has('avg')).toBe(false);
  });

  it('finds an identifier at the very start of the claim', () => {
    // The boundary check reads the character before the match, and there is none at position zero.
    // Reading `haystack[-1]` there would be `undefined`, and `/[a-z0-9_]/.test(undefined)` is true,
    // so the first word of a claim would never count — the one position a rule most often puts a
    // table name in.
    expect(mentionsAny('atoms are large', new Set(['atoms']))).toBe(true);
  });

  it('returns no identifiers from a statement that has none', () => {
    expect([...sqlIdentifiers('1 + 2')]).toEqual([]);
  });

  it('matches whole tokens only', () => {
    // `race` inside `races` is a different word about a different table, and a substring match
    // would score every pack as relevant to every question that shares a stem.
    const identifiers = new Set(['race']);
    expect(mentionsAny('the races table keys on raceId', identifiers)).toBe(false);
    expect(mentionsAny('a race is one event', identifiers)).toBe(true);
  });

  it('ignores identifiers too short to be evidence', () => {
    expect(mentionsAny('the id column', new Set(['id']))).toBe(false);
  });

  it('splits accuracy by whether the pack named anything the answer uses', () => {
    const split = relevanceSplit([
      // on-topic and wrong
      { correct: false, withoutMemoryCorrect: true, goldSql: 'SELECT count(*) FROM atoms', injected: ['a rule about atoms'] },
      // off-topic and right
      { correct: true, withoutMemoryCorrect: true, goldSql: 'SELECT count(*) FROM atoms', injected: ['a rule about lap times'] },
      // no pack at all: not part of either half
      { correct: true, withoutMemoryCorrect: true, goldSql: 'SELECT 1', injected: [] },
    ]);
    expect(split.packs).toBe(2);
    expect(split.onTopic).toBe(1);
    expect(split.offTopic).toBe(1);
    expect(split.onTopicAccuracy).toBe(0);
    expect(split.onTopicBaseline).toBe(1);
    expect(split.offTopicAccuracy).toBe(1);
  });

  it('scores an off-topic pack that made the answer wrong as a loss', () => {
    // The other direction of the off-topic half: a pack naming nothing in the gold query, on a
    // question the baseline had right. Without it the split's only off-topic evidence is a gain,
    // and a reader could not tell whether the half was scored at all.
    const split = relevanceSplit([
      // Off-topic and lost: the baseline had it and the pack broke it.
      { correct: false, withoutMemoryCorrect: true, goldSql: 'SELECT count(*) FROM atoms', injected: ['a rule about lap times'] },
      // Off-topic and gained: the baseline missed it and the pack rescued it. Both directions
      // exist in the same half, which is why the half's accuracy is a rate and not a count.
      { correct: true, withoutMemoryCorrect: false, goldSql: 'SELECT count(*) FROM atoms', injected: ['a rule about lap times'] },
      { correct: true, withoutMemoryCorrect: true, goldSql: 'SELECT count(*) FROM atoms', injected: ['a rule about atoms'] },
      // On-topic and gained, which is the only combination that exercises the on-topic baseline
      // counter's negative half inside the loop.
      { correct: true, withoutMemoryCorrect: false, goldSql: 'SELECT count(*) FROM atoms', injected: ['a rule about atoms'] },
    ]);
    expect(split.offTopic).toBe(2);
    expect(split.offTopicAccuracy).toBe(0.5);
    expect(split.offTopicBaseline).toBe(0.5);
    expect(split.onTopic).toBe(2);
    expect(split.onTopicAccuracy).toBe(1);
    expect(split.onTopicBaseline).toBe(0.5);
  });

  it('reports zero for a half no pack landed in, without dividing by it', () => {
    // A run where every pack is off-topic still has an on-topic accuracy, and it is a zero with no
    // denominator behind it. Dividing anyway would produce NaN, which compares false against
    // everything and would quietly pass a threshold.
    const offOnly = relevanceSplit([
      { correct: true, withoutMemoryCorrect: false, goldSql: 'SELECT count(*) FROM atoms', injected: ['a rule about lap times'] },
    ]);
    expect(offOnly.onTopic).toBe(0);
    expect(offOnly.onTopicAccuracy).toBe(0);
    expect(offOnly.onTopicBaseline).toBe(0);
    expect(offOnly.offTopicAccuracy).toBe(1);
    const onOnly = relevanceSplit([
      { correct: false, withoutMemoryCorrect: true, goldSql: 'SELECT count(*) FROM atoms', injected: ['a rule about atoms'] },
    ]);
    expect(onOnly.offTopic).toBe(0);
    expect(onOnly.offTopicAccuracy).toBe(0);
    expect(onOnly.offTopicBaseline).toBe(0);
    expect(onOnly.onTopicAccuracy).toBe(0);
    expect(onOnly.onTopicBaseline).toBe(1);
  });

  it('reports zero rather than dividing by an empty half', () => {
    const split = relevanceSplit([]);
    expect(split).toEqual({
      packs: 0,
      onTopic: 0,
      offTopic: 0,
      onTopicAccuracy: 0,
      offTopicAccuracy: 0,
      onTopicBaseline: 0,
      offTopicBaseline: 0,
    });
  });
});

describe('failureKind', () => {
  it('reads the driver vocabulary the lane actually stores', () => {
    expect(failureKind('it failed with: Error: no such column: t2.raceId')).toBe('missing-column');
    expect(failureKind('it failed with: Error: no such table: missing')).toBe('missing-table');
    expect(failureKind('it failed with: Error: near "FROM": syntax error')).toBe('syntax');
    expect(failureKind('it returned no rows')).toBe('no-rows');
    expect(failureKind('it did not contain a query')).toBe('no-query');
  });

  it('reads the mismatch notes the learning pass writes', () => {
    expect(failureKind('it returned 12 rows where the corrected query returns 1')).toBe('row-count');
    expect(failureKind('it returned columns [name] where the corrected query returns [id]')).toBe('columns');
    expect(failureKind("it returned the corrected query's columns and row count, but different values")).toBe('values');
  });

  it('says other rather than guessing', () => {
    expect(failureKind('the endpoint returned something unexpected')).toBe('other');
    expect(failureKind('')).toBe('other');
  });

  it('classifies the same text the same way in both directions', () => {
    // The key only works because learn-time and retry-time run this function on the same
    // vocabulary; a case-sensitive or prefix-matching version would split one failure into two.
    const note = 'it returned no rows';
    expect(failureKind(note)).toBe(failureKind(`  ${note.toUpperCase()}  `));
  });
});

describe('the two vocabularies have to be one', () => {
  it('says "no rows" in the words the retry uses', () => {
    // The learning pass writes the mismatch note and the retry loop writes the failure; the failure
    // key compares their codes. "0 rows" on one side and "no rows" on the other is two vocabularies,
    // and it cost a whole arm: 22 asks, 0 hits.
    const note = mismatchNote(
      { ok: true, rows: 0, columns: [] },
      { ok: true, rows: 3, columns: ['count'] },
    );
    expect(note).toBe('it returned no rows, where the corrected query returns 3');
    expect(failureKind(note)).toBe(failureKind('it returned no rows'));
  });

  it('still distinguishes a right row count from a zero one', () => {
    expect(
      failureKind(mismatchNote({ ok: true, rows: 2, columns: [] }, { ok: true, rows: 5, columns: [] })),
    ).toBe('row-count');
  });
});

describe('an arm list may name the two required arms', () => {
  it('accepts none and full instead of calling them unknown', () => {
    // The natural way to write a dispatch cost a whole job: install, build, restore the cache, then
    // "Unknown arm 'full'" — because `full` is always measured and therefore never in the optional
    // table the parser searched. Redundant is not wrong.
    expect([...parseArms('none,full,gated')].sort()).toEqual(['full', 'gated', 'none']);
    expect([...parseArms('none')].sort()).toEqual(['full', 'none']);
    expect([...parseArms('full,full,none')].sort()).toEqual(['full', 'none']);
  });

  it('still refuses a name that is not an arm', () => {
    expect(() => parseArms('none,full,oracle2')).toThrow(/Unknown arm 'oracle2'/);
  });
});

describe('schemaLinkSplit', () => {
  const item = (pruned: boolean, base: boolean, linked: boolean) => ({
    schemaTables: { kept: pruned ? 2 : 6, total: 6, pruned },
    withoutMemoryCorrect: base,
    arms: { linked },
  });

  it('separates the questions the linker pruned from the ones it did not', () => {
    // Four pruned questions, three of them broken by the pruning; two untouched, both fine.
    // The population delta is (1/4 - 4/4)/6 * ... — a number dominated by whichever group is
    // larger, which is the reason the split exists.
    const split = schemaLinkSplit([
      item(true, true, false),
      item(true, true, false),
      item(true, true, false),
      item(true, false, true),
      item(false, true, true),
      item(false, true, true),
    ]);
    expect(split).not.toBeNull();
    expect(split?.pruned.questions).toBe(4);
    expect(split?.pruned.withoutMemoryAccuracy).toBe(0.75);
    expect(split?.pruned.accuracy).toBe(0.25);
    expect(split?.pruned.deltaPp).toBeCloseTo(-50, 6);
    expect(split?.pruned.lost).toBe(3);
    expect(split?.unchanged.deltaPp).toBe(0);
  });

  it('counts a gain as a gain and a loss as a loss in the same group', () => {
    const split = schemaLinkSplit([item(true, false, true), item(true, true, false)]);
    expect(split?.pruned.gained).toBe(1);
    expect(split?.pruned.lost).toBe(1);
    expect(split?.pruned.deltaPp).toBe(0);
  });

  it('reports nothing when the arm did not run', () => {
    // A split over an arm that produced no answers would be a table of zeroes claiming to be a
    // measurement, which is the failure mode the null return exists to prevent.
    expect(schemaLinkSplit([{ schemaTables: null, withoutMemoryCorrect: true, arms: {} }])).toBeNull();
    expect(schemaLinkSplit([])).toBeNull();
  });

  it('does not divide by an empty group', () => {
    const split = schemaLinkSplit([item(true, true, true)]);
    expect(split?.unchanged.questions).toBe(0);
    expect(split?.unchanged.deltaPp).toBe(0);
  });
});

describe('samplingSpecOf', () => {
  it('reads the draw count and the selector out of the arm name', () => {
    expect(samplingSpecOf('sample-5')).toEqual({ n: 5, selector: 'majority' });
    expect(samplingSpecOf('sample-5-first')).toEqual({ n: 5, selector: 'first' });
    expect(samplingSpecOf('sample-3-exec')).toEqual({ n: 3, selector: 'exec' });
  });

  it('reads a width the register has never run before, which is R69', () => {
    // The one failure mode a width experiment cannot see from the inside: a `sample-10-*` arm that
    // quietly drew five would report a width effect of exactly zero and look like a saturated pool.
    // The draw count is read from the name, and this pins that it is read rather than assumed.
    expect(samplingSpecOf('sample-10-first')).toEqual({ n: 10, selector: 'first' });
    expect(samplingSpecOf('sample-10-oracle')).toEqual({ n: 10, selector: 'oracle' });
    expect(samplingSpecOf('sample-10-exec')).toEqual({ n: 10, selector: 'exec' });
  });

  it('knows the memory prior, which is a selector that reads other folds', () => {
    // It is parsed here rather than in the lane because two sites read it: the fold that takes the
    // draws and the aggregation that decides afterwards. A second copy of this regex is how an arm
    // came to exist in one file and not the other.
    expect(samplingSpecOf('sample-5-prior')).toEqual({ n: 5, selector: 'prior' });
    expect(samplingSpecOf('sample-5-prior-shape')).toEqual({ n: 5, selector: 'prior-shape' });
  });

  it('refuses a name that is not a sampling arm', () => {
    expect(samplingSpecOf('none-replica')).toBeUndefined();
    expect(samplingSpecOf('sample-5-bogus')).toBeUndefined();
  });

  it('refuses a run that would call one draw a sample, because there is no choice in it', () => {
    expect(samplingSpecOf('sample-1')).toBeUndefined();
    expect(samplingSpecOf('sample-0')).toBeUndefined();
  });
});

describe('priorScopeOf', () => {
  it('maps each prior arm to the memory it reads, and every other selector to none', () => {
    expect(priorScopeOf('prior')).toBe('db-signature');
    expect(priorScopeOf('prior-shape')).toBe('signature');
    expect(priorScopeOf('first')).toBeUndefined();
    expect(priorScopeOf('majority')).toBeUndefined();
    expect(priorScopeOf('oracle')).toBeUndefined();
  });
});

describe('contrastTable', () => {
  it('pairs two arms on the questions both answered, and signs the delta as treatment minus control', () => {
    const rows = [
      { full: true, arms: { 'sample-5-first': false, 'sample-5-shape': true } },
      { full: true, arms: { 'sample-5-first': true, 'sample-5-shape': true } },
      { full: false, arms: { 'sample-5-first': false, 'sample-5-shape': false } },
    ];
    const [row] = contrastTable(rows, [{ label: 'b vs a', treatment: 'sample-5-shape', control: 'sample-5-first' }], 7, 200);
    // One question separates them: b right where a wrong.
    expect(row?.n).toBe(3);
    expect(row?.gained).toBe(1);
    expect(row?.lost).toBe(0);
    expect(row?.deltaPp).toBeGreaterThan(0);
  });

  it('omits a pair whose arms did not both run, rather than measuring half of it', () => {
    const rows = [{ full: true, arms: { 'sample-5-first': true } }];
    expect(contrastTable(rows, [{ label: 'x', treatment: 'sample-5-shape', control: 'sample-5-first' }])).toEqual([]);
  });

  it('pre-registers the pairs the last four iterations argued about', () => {
    // The pairs that decide whether the composite is worth its members, whether memory has a
    // position left, and whether the generator pool was ever a pool.
    const labels = CONTRASTS.map((spec) => spec.label);
    expect(labels).toContain('shape vs first draw');
    expect(labels).toContain('value vs first draw');
    expect(labels).toContain('prior vs first draw');
    expect(labels).toContain('m-schema vs direct');
  });

  it('names a control for every pair that is not the arm itself', () => {
    for (const spec of CONTRASTS) expect(spec.control).not.toBe(spec.treatment);
  });
});

describe('doseMatchedDrop', () => {
  const items = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

  it('drops exactly the count it was asked for', () => {
    for (const count of [0, 1, 2, 3, 4]) {
      expect(doseMatchedDrop(items, count, () => 0.5).size).toBe(count);
    }
  });

  it('is reproducible: the same stream drops the same items', () => {
    // The arm's delta is only meaningful if the control is a function of the artefact's seed, and a
    // control that redraws itself on every run is a second source of noise inside a paired test.
    const first = doseMatchedDrop(items, 2, mulberry32(7));
    const second = doseMatchedDrop(items, 2, mulberry32(7));
    expect([...first].sort()).toEqual([...second].sort());
  });

  it('draws without replacement from the pack it was given', () => {
    const dropped = doseMatchedDrop(items, 3, mulberry32(11));
    expect([...dropped].every((id) => items.some((item) => item.id === id))).toBe(true);
    expect(dropped.size).toBe(3);
  });

  it('drops the whole pack when asked for more than it has, rather than throwing', () => {
    // A clearance that removed every item of a question's pack is a legitimate dose: the control has
    // to reach the same empty pack, and a control that refused to would break the pairing on exactly
    // the questions where the clearance was strongest.
    expect(doseMatchedDrop(items, 9, mulberry32(3)).size).toBe(4);
  });

  it('drops nothing on an empty pack or a negative count', () => {
    expect(doseMatchedDrop([], 2, mulberry32(3)).size).toBe(0);
    expect(doseMatchedDrop(items, -1, mulberry32(3)).size).toBe(0);
  });

  it('takes a whole count, so a caller cannot ask for a fraction of an item', () => {
    expect(doseMatchedDrop(items, 1.9, mulberry32(5)).size).toBe(1);
  });
});

describe('rawEventBlock', () => {
  const event = { taskId: 'db#1', question: 'How many schools?', attempt: 'SELECT count(*) FROM s', fixed: 'SELECT count(1) FROM schools' };

  it('renders the event as three labelled lines, payload untouched', () => {
    expect(rawEventBlock(event)).toBe(
      'Question: How many schools?\nAttempt: SELECT count(*) FROM s\nCorrection: SELECT count(1) FROM schools',
    );
  });

  it('omits the attempt when the reply contained no query', () => {
    // The corpus's most common failure is a reply with no statement in it, and a rendered
    // `Attempt: ` line would read as a parse artefact rather than as the observation.
    expect(rawEventBlock({ ...event, attempt: '' })).toBe(
      'Question: How many schools?\nCorrection: SELECT count(1) FROM schools',
    );
  });
});

describe('renderRawPack', () => {
  const events = [
    { taskId: 'a', question: 'Q one?', attempt: 'SELECT 1', fixed: 'SELECT 2' },
    { taskId: 'b', question: 'Q two?', attempt: 'SELECT 3', fixed: 'SELECT 4' },
    { taskId: 'c', question: 'Q three?', attempt: 'SELECT 5', fixed: 'SELECT 6' },
  ];

  it('admits whole events in retrieval order until the budget is spent', () => {
    const one = rawEventBlock(events[0] as (typeof events)[number]).length;
    const pack = renderRawPack(events, one + 1);
    expect(pack.ids).toEqual(['a']);
    expect(pack.rendered).toBe(rawEventBlock(events[0] as (typeof events)[number]));
    expect(pack.skipped).toBe(2);
  });

  it('never truncates an event to make it fit', () => {
    const one = rawEventBlock(events[0] as (typeof events)[number]).length;
    const pack = renderRawPack(events, one - 1);
    expect(pack.ids).toEqual([]);
    expect(pack.rendered).toBe('');
    expect(pack.skipped).toBe(3);
  });

  it('skips an event that does not fit and keeps going, rather than stopping', () => {
    // One long event must not empty the pack: the budget is a character count, and an arm that
    // rendered nothing because its first event was long would be `none` under a second name.
    const long = { taskId: 'x', question: 'Q?', attempt: 'SELECT 1', fixed: 'SELECT '.repeat(200) };
    const pack = renderRawPack([long, ...events], 400);
    expect(pack.ids).toEqual(['a', 'b', 'c']);
    expect(pack.skipped).toBe(1);
  });

  it('returns an empty pack for an empty event list', () => {
    expect(renderRawPack([], 1200)).toEqual({ rendered: '', ids: [], skipped: 0 });
  });
});

describe('rawEventVerbatim', () => {
  const events = [{ taskId: 'a', question: 'Q one?', attempt: 'SELECT 1', fixed: 'SELECT 2' }];
  const honest = renderRawPack(events, 1200);

  it('counts every block of an honest pack as verbatim', () => {
    expect(rawEventVerbatim(honest.rendered, events)).toEqual({ cells: 1, verbatim: 1 });
  });

  it('catches a reformatted query, which is the failure the gate exists for', () => {
    const rewritten = honest.rendered.replace('SELECT 2', 'select 2');
    expect(rawEventVerbatim(rewritten, events)).toEqual({
      cells: 1,
      verbatim: 0,
      sample: 'Question: Q one?',
    });
  });

  it('catches a truncated payload, so a formatter cannot pass by shortening', () => {
    const cut = honest.rendered.replace('SELECT 1', 'SELECT');
    expect(rawEventVerbatim(cut, events).verbatim).toBe(0);
  });

  it('credits a multi-line query, which the line-split version could not represent', () => {
    // R22's first dispatch failed on this and nothing else: every `Attempt:` in the corpus is SQL, and
    // SQL is written over several lines, so a checker that splits on newlines reads a verbatim query as
    // a rewritten one. The unit is the block for exactly that reason.
    const multiline = [
      { taskId: 'b', question: 'Q two?', attempt: 'SELECT a\nFROM t\nWHERE x = 1', fixed: 'SELECT a FROM t' },
    ];
    const pack = renderRawPack(multiline, 1200);
    expect(rawEventVerbatim(pack.rendered, multiline)).toEqual({ cells: 1, verbatim: 1 });
  });

  it('catches one changed character inside a multi-line query', () => {
    const multiline = [
      { taskId: 'b', question: 'Q two?', attempt: 'SELECT a\nFROM t\nWHERE x = 1', fixed: 'SELECT a FROM t' },
    ];
    const pack = renderRawPack(multiline, 1200);
    const rewritten = pack.rendered.replace('WHERE x = 1', 'WHERE x=1');
    expect(rawEventVerbatim(rewritten, multiline).verbatim).toBe(0);
  });

  it('separates two blocks by the newline the join inserts and nothing else', () => {
    const two = [
      { taskId: 'a', question: 'Q one?', attempt: 'SELECT 1', fixed: 'SELECT 2' },
      { taskId: 'b', question: 'Q two?', attempt: 'SELECT 3', fixed: 'SELECT 4' },
    ];
    const pack = renderRawPack(two, 1200);
    expect(rawEventVerbatim(pack.rendered, two)).toEqual({ cells: 2, verbatim: 2 });
  });

  it('credits a pack against its events whatever order the events are handed over in', () => {
    const two = [
      { taskId: 'a', question: 'Q one?', attempt: 'SELECT 1', fixed: 'SELECT 2' },
      { taskId: 'b', question: 'Q two?', attempt: 'SELECT 3', fixed: 'SELECT 4' },
    ];
    const pack = renderRawPack(two, 1200);
    expect(rawEventVerbatim(pack.rendered, two)).toEqual({ cells: 2, verbatim: 2 });
    expect(rawEventVerbatim(pack.rendered, [two[1]!, two[0]!])).toEqual({ cells: 2, verbatim: 2 });
  });

  it('does not credit a block whose lines were rearranged inside it', () => {
    // The claim is about a block, not about a bag of strings: a renderer that shipped a correction
    // above the attempt it corrects would put every byte of the event in the prompt and still be
    // showing the wrong derivation first.
    const scrambled = honest.rendered.replace(
      'Attempt: SELECT 1\nCorrection: SELECT 2',
      'Correction: SELECT 2\nAttempt: SELECT 1',
    );
    expect(rawEventVerbatim(scrambled, events).verbatim).toBe(0);
  });

  it('treats a heading as a cell it cannot credit, because the pack is what it is handed', () => {
    // The prompt's label is added above the pack and is not part of it, so a caller that passed the
    // whole prompt would fail loudly rather than quietly counting the label as an event.
    const withHeading = `Earlier questions on this database:\n${honest.rendered}`;
    expect(rawEventVerbatim(withHeading, events)).toEqual({
      cells: 2,
      verbatim: 1,
      sample: 'Earlier questions on this database:',
    });
  });

  it('counts nothing in a pack that carries no payload', () => {
    expect(rawEventVerbatim('', events)).toEqual({ cells: 0, verbatim: 0 });
  });

  it('counts a labelled line that is not an event as a cell it could not credit', () => {
    // A renderer that added `Schema: ...` to a raw pack is showing something no event contains, and
    // the count is the only place that shows up.
    expect(rawEventVerbatim('Schema: SELECT 1', events)).toEqual({
      cells: 1,
      verbatim: 0,
      sample: 'Schema: SELECT 1',
    });
  });
});

describe('ceilingAmong', () => {
  // R69's primary estimand was `ceiling(10) − ceiling(5)`, and the lane published one row: the
  // search kept the first oracle arm and the ceiling read the pool whole. These tests are written
  // against that failure rather than around it.
  const verdicts = [
    { correct: false },
    { correct: false },
    { correct: false },
    { correct: false },
    { correct: false },
    { correct: false },
    { correct: true },
    { correct: false },
    { correct: false },
    { correct: false },
  ];

  it('reads only the draws the arm names', () => {
    // The right answer is the seventh draw. A five-draw ceiling must not see it — that is precisely
    // what makes `ceiling(10) − ceiling(5)` a measurement instead of a relabelling.
    expect(ceilingAmong(verdicts, 5)).toBe(verdicts[0]);
    expect(ceilingAmong(verdicts, 10)).toBe(verdicts[6]);
  });

  it('falls back to the first draw when every draw is wrong, so the arm keeps its population', () => {
    const wrong = verdicts.map(() => ({ correct: false }));
    expect(ceilingAmong(wrong, 5)).toBe(wrong[0]);
  });

  it('treats a width below one as one draw rather than as an empty ceiling', () => {
    expect(ceilingAmong(verdicts, 0)).toBe(verdicts[0]);
  });

  it('has no ceiling for a question that produced no draws', () => {
    expect(ceilingAmong([], 5)).toBeUndefined();
  });
});

describe('armCoverageGate', () => {
  // R70 bought four arms and reported all four, and the gate refused the run anyway: it compared the
  // table to the arm *list*, which contains `none`. The tests below are written against that refusal.
  const bought = ['sample-5-first', 'sample-5-exec', 'sample-5-oracle', 'sample-5'];

  it('passes when every bought arm owns a row', () => {
    const gate = armCoverageGate([...bought, 'none'], [...bought, 'full']);
    expect(gate.pass).toBe(true);
    expect(gate.actual).toBe('4/4 bought arm(s) reported, `none` scored as the baseline');
  });

  it('does not require a row for the baseline, because the baseline is not a row', () => {
    // The defect, exactly: `none` is reported once in `paired.baselineAccuracy`, never as a row.
    const gate = armCoverageGate(['none'], []);
    expect(gate.pass).toBe(true);
    expect(gate.actual).toContain('buys no arm beyond `none`');
  });

  it('names the arm whose row is missing and counts only the bought arms', () => {
    const gate = armCoverageGate([...bought, 'none'], ['sample-5-first', 'full']);
    expect(gate.pass).toBe(false);
    expect(gate.actual).toBe('sample-5-exec, sample-5-oracle, sample-5 missing of 4 bought arm(s), `none` scored as the baseline');
  });

  it('is blocking, because a missing row is a paid-for reading that reads as an absence', () => {
    expect(armCoverageGate(bought, []).blocking).toBe(true);
  });

  it('accepts a row nobody bought, because the lane always scores its own control arm', () => {
    expect(armCoverageGate(bought, [...bought, 'full', 'full-unguarded']).pass).toBe(true);
  });

  it('takes its identifier from the caller so a second lane can reuse the rule', () => {
    expect(armCoverageGate(bought, bought, 'V99').id).toBe('V99');
  });

  it('replays from an artefact, which is the only way to re-judge a run already paid for', () => {
    const gate = armCoverageOf({
      config: { arms: ['none', 'full', 'sample-5'] },
      arms: [{ arm: 'full' }, { arm: 'sample-5' }],
    });
    expect(gate.pass).toBe(true);
    expect(gate.actual).toContain('2/2 bought arm(s) reported');
  });

  it('reads an artefact that records no arm as buying nothing, rather than as a failure', () => {
    // Every artefact written before `config.arms` existed. Failing them would make the replay a
    // statement about the file format instead of about the run.
    const gate = armCoverageOf({});
    expect(gate.pass).toBe(true);
    expect(gate.actual).toContain('no arm beyond');
  });
});

describe('looIndex', () => {
  it('is -1 for an empty pack, which is not position zero', () => {
    // A question the retriever offered nothing for has no rule to withhold. Reading that as "drop the
    // first rule" would file every empty pack with the one-item packs.
    expect(looIndex(0, 'anything')).toBe(-1);
    expect(looIndex(-3, 'anything')).toBe(-1);
  });

  it('stays inside the pack', () => {
    for (const count of [1, 2, 3, 5, 9]) {
      for (let index = 0; index < 60; index += 1) {
        const chosen = looIndex(count, `question ${String(index)}`);
        expect(chosen).toBeGreaterThanOrEqual(0);
        expect(chosen).toBeLessThan(count);
      }
    }
  });

  it('is a function of the key alone, which is what makes the run reproducible', () => {
    expect(looIndex(7, 'the same question')).toBe(looIndex(7, 'the same question'));
  });

  it('spreads the choice rather than parking it on one position', () => {
    // A hash that happened to keep the low bit would drop the first rule every time, and the arm
    // would be "without the best-ranked rule" rather than "without one at random".
    const counts = [0, 0, 0, 0, 0];
    for (let index = 0; index < 500; index += 1) {
      const chosen = looIndex(5, `question ${String(index)} about a table`);
      counts[chosen] = (counts[chosen] ?? 0) + 1;
    }
    for (const count of counts) expect(count).toBeGreaterThan(50);
  });
});

describe('targetedLooIndex', () => {
  const plan = new Set(['t1', 't2']);
  const none = new Map<string, number>();

  it('withholds a rule the plan named, never one it did not', () => {
    const ids = ['other', 't1', 'also'];
    expect(targetedLooIndex(ids, plan, none, 'q')).toBe(1);
  });

  it('returns -1 when the pack holds nothing the plan wants', () => {
    expect(targetedLooIndex(['a', 'b'], plan, none, 'q')).toBe(-1);
    expect(targetedLooIndex([], plan, none, 'q')).toBe(-1);
  });

  it('spends the budget on the rule that has been drawn least', () => {
    // The whole point of a top-up: a pack that offers two targets gives its draw to the one that is
    // still short, so 346 draws land as 105 rules brought to five rather than as a hash over the pack.
    const ids = ['t1', 't2'];
    expect(targetedLooIndex(ids, plan, new Map([['t1', 3]]), 'q')).toBe(1);
    expect(targetedLooIndex(ids, plan, new Map([['t2', 3]]), 'q')).toBe(0);
    // Neither at zero, which is the case a comparison against zero would pass by coincidence: the
    // choice has to be between two non-zero counts or the test agrees with a version that only ever
    // looks for an undrawn rule.
    expect(targetedLooIndex(ids, plan, new Map([['t1', 2], ['t2', 3]]), 'q')).toBe(0);
    expect(targetedLooIndex(ids, plan, new Map([['t1', 3], ['t2', 2]]), 'q')).toBe(1);
  });

  it('is deterministic and spreads when two targets are equally short', () => {
    const ids = ['t1', 't2'];
    const first = targetedLooIndex(ids, plan, none, 'q1');
    expect(targetedLooIndex(ids, plan, none, 'q1')).toBe(first);
    // Different questions must not all choose the same rule, or a top-up would give one rule every draw.
    const choices = new Set(['q1', 'q2', 'q3', 'q4', 'q5', 'q6'].map((key) => targetedLooIndex(ids, plan, none, key)));
    expect(choices.size).toBe(2);
  });

  it('ignores a target that is not in this pack', () => {
    expect(targetedLooIndex(['t2'], plan, new Map([['t1', 9]]), 'q')).toBe(0);
  });
});
