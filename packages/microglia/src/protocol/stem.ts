/**
 * Porter stemming, in NLTK's default `NLTK_EXTENSIONS` mode, word for word.
 *
 * Retrieval over a memory store matches tokens, and a host that writes "research" in one turn and
 * "Researching" in another has written one fact twice as far as a token match can tell. The stemmer
 * turns both into `research`, so an opt-in stemmed recall finds the turn a surface match ranked 132nd
 * (LoCoMo conv-26, question 0; measured offline in R378 and recorded beside the lane fixture). It is
 * exported here because the tokenizer lives in `./similarity.ts` and the two belong to the same
 * lexical layer; the LoCoMo lane adapter imports the same function for its official F1 scorer, so the
 * project carries one stemmer rather than two that could drift.
 *
 * The rules reproduce NLTK's `PorterStemmer` with `NLTK_EXTENSIONS` enabled: the irregular table, the
 * length-four `ies`/`ied` rules, the two-letter vowel-consonant `cvc` clause and the `logi` rule's
 * condition on the unstripped word. The lane adapter's test pins it against a 2,143-word vocabulary
 * from the committed conversation with zero differences.
 */
const PORTER_VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);
const PORTER_IRREGULAR = new Map<string, string>([
  ['sky', 'sky'],
  ['skies', 'sky'],
  ['dying', 'die'],
  ['lying', 'lie'],
  ['tying', 'tie'],
  ['news', 'news'],
  ['innings', 'inning'],
  ['inning', 'inning'],
  ['outings', 'outing'],
  ['outing', 'outing'],
  ['cannings', 'canning'],
  ['canning', 'canning'],
  ['howe', 'howe'],
  ['proceed', 'proceed'],
  ['exceed', 'exceed'],
  ['succeed', 'succeed'],
]);

function isConsonant(word: string, index: number): boolean {
  const character = word[index]!;
  if (PORTER_VOWELS.has(character)) return false;
  if (character === 'y') return index === 0 ? true : !isConsonant(word, index - 1);
  return true;
}

function porterMeasure(stem: string): number {
  let sequence = '';
  for (let index = 0; index < stem.length; index += 1) sequence += isConsonant(stem, index) ? 'c' : 'v';
  let count = 0;
  for (let index = 0; index + 1 < sequence.length; index += 1) {
    if (sequence[index] === 'v' && sequence[index + 1] === 'c') count += 1;
  }
  return count;
}

function porterContainsVowel(stem: string): boolean {
  for (let index = 0; index < stem.length; index += 1) if (!isConsonant(stem, index)) return true;
  return false;
}

function porterEndsDouble(word: string): boolean {
  return word.length >= 2 && word[word.length - 1] === word[word.length - 2] && isConsonant(word, word.length - 1);
}

function porterEndsCvc(word: string): boolean {
  if (word.length >= 3) {
    return (
      isConsonant(word, word.length - 3) &&
      !isConsonant(word, word.length - 2) &&
      isConsonant(word, word.length - 1) &&
      !['w', 'x', 'y'].includes(word[word.length - 1]!)
    );
  }
  return word.length === 2 && !isConsonant(word, 0) && isConsonant(word, 1);
}

function replaceSuffix(word: string, suffix: string, replacement: string): string {
  return suffix === '' ? word + replacement : word.slice(0, -suffix.length) + replacement;
}

type PorterRule = readonly [suffix: string, replacement: string, condition: ((stem: string) => boolean) | null];

function applyPorterRules(word: string, rules: readonly PorterRule[]): string {
  for (const [suffix, replacement, condition] of rules) {
    if (suffix === '*d') {
      if (!porterEndsDouble(word)) continue;
      const stem = word.slice(0, -2);
      return condition === null || condition(stem) ? stem + replacement : word;
    }
    if (!word.endsWith(suffix)) continue;
    const stem = replaceSuffix(word, suffix, '');
    return condition === null || condition(stem) ? stem + replacement : word;
  }
  return word;
}

function porterStep1a(word: string): string {
  if (word.endsWith('ies') && word.length === 4) return replaceSuffix(word, 'ies', 'ie');
  return applyPorterRules(word, [
    ['sses', 'ss', null],
    ['ies', 'i', null],
    ['ss', 'ss', null],
    ['s', '', null],
  ]);
}

function porterStep1b(word: string): string {
  if (word.endsWith('ied')) return word.length === 4 ? replaceSuffix(word, 'ied', 'ie') : replaceSuffix(word, 'ied', 'i');
  if (word.endsWith('eed')) {
    const stem = replaceSuffix(word, 'eed', '');
    return porterMeasure(stem) > 0 ? stem + 'ee' : word;
  }
  let intermediate = '';
  let succeeded = false;
  for (const suffix of ['ed', 'ing']) {
    if (word.endsWith(suffix)) {
      intermediate = replaceSuffix(word, suffix, '');
      if (porterContainsVowel(intermediate)) succeeded = true;
      break;
    }
  }
  if (!succeeded) return word;
  const last = intermediate[intermediate.length - 1]!;
  return applyPorterRules(intermediate, [
    ['at', 'ate', null],
    ['bl', 'ble', null],
    ['iz', 'ize', null],
    ['*d', last, () => last !== 'l' && last !== 's' && last !== 'z'],
    ['', 'e', () => porterMeasure(intermediate) === 1 && porterEndsCvc(intermediate)],
  ]);
}

function porterStep1c(word: string): string {
  if (!word.endsWith('y')) return word;
  const stem = replaceSuffix(word, 'y', '');
  return stem.length > 1 && isConsonant(stem, stem.length - 1) ? stem + 'i' : word;
}

const PORTER_POSITIVE = (stem: string): boolean => porterMeasure(stem) > 0;

function porterStep2(word: string): string {
  if (word.endsWith('alli') && PORTER_POSITIVE(replaceSuffix(word, 'alli', ''))) {
    return porterStep2(replaceSuffix(word, 'alli', 'al'));
  }
  return applyPorterRules(word, [
    ['ational', 'ate', PORTER_POSITIVE],
    ['tional', 'tion', PORTER_POSITIVE],
    ['enci', 'ence', PORTER_POSITIVE],
    ['anci', 'ance', PORTER_POSITIVE],
    ['izer', 'ize', PORTER_POSITIVE],
    ['bli', 'ble', PORTER_POSITIVE],
    ['alli', 'al', PORTER_POSITIVE],
    ['entli', 'ent', PORTER_POSITIVE],
    ['eli', 'e', PORTER_POSITIVE],
    ['ousli', 'ous', PORTER_POSITIVE],
    ['ization', 'ize', PORTER_POSITIVE],
    ['ation', 'ate', PORTER_POSITIVE],
    ['ator', 'ate', PORTER_POSITIVE],
    ['alism', 'al', PORTER_POSITIVE],
    ['iveness', 'ive', PORTER_POSITIVE],
    ['fulness', 'ful', PORTER_POSITIVE],
    ['ousness', 'ous', PORTER_POSITIVE],
    ['aliti', 'al', PORTER_POSITIVE],
    ['iviti', 'ive', PORTER_POSITIVE],
    ['biliti', 'ble', PORTER_POSITIVE],
    ['fulli', 'ful', PORTER_POSITIVE],
    ['logi', 'log', () => PORTER_POSITIVE(word.slice(0, -3))],
  ]);
}

function porterStep3(word: string): string {
  return applyPorterRules(word, [
    ['icate', 'ic', PORTER_POSITIVE],
    ['ative', '', PORTER_POSITIVE],
    ['alize', 'al', PORTER_POSITIVE],
    ['iciti', 'ic', PORTER_POSITIVE],
    ['ical', 'ic', PORTER_POSITIVE],
    ['ful', '', PORTER_POSITIVE],
    ['ness', '', PORTER_POSITIVE],
  ]);
}

const PORTER_GT1 = (stem: string): boolean => porterMeasure(stem) > 1;

function porterStep4(word: string): string {
  return applyPorterRules(word, [
    ['al', '', PORTER_GT1],
    ['ance', '', PORTER_GT1],
    ['ence', '', PORTER_GT1],
    ['er', '', PORTER_GT1],
    ['ic', '', PORTER_GT1],
    ['able', '', PORTER_GT1],
    ['ible', '', PORTER_GT1],
    ['ant', '', PORTER_GT1],
    ['ement', '', PORTER_GT1],
    ['ment', '', PORTER_GT1],
    ['ent', '', PORTER_GT1],
    ['ion', '', (stem) => porterMeasure(stem) > 1 && (stem.endsWith('s') || stem.endsWith('t'))],
    ['ou', '', PORTER_GT1],
    ['ism', '', PORTER_GT1],
    ['ate', '', PORTER_GT1],
    ['iti', '', PORTER_GT1],
    ['ous', '', PORTER_GT1],
    ['ive', '', PORTER_GT1],
    ['ize', '', PORTER_GT1],
  ]);
}

function porterStep5a(word: string): string {
  if (!word.endsWith('e')) return word;
  const stem = replaceSuffix(word, 'e', '');
  if (porterMeasure(stem) > 1) return stem;
  if (porterMeasure(stem) === 1 && !porterEndsCvc(stem)) return stem;
  return word;
}

function porterStep5b(word: string): string {
  return applyPorterRules(word, [['ll', 'l', () => porterMeasure(word.slice(0, -1)) > 1]]);
}

/** One word through Porter's algorithm in NLTK's default mode; lower-cased, idempotent on stems. */
export function stemToken(word: string): string {
  const irregular = PORTER_IRREGULAR.get(word);
  if (irregular !== undefined) return irregular;
  const lowered = word.toLowerCase();
  if (word.length <= 2) return lowered;
  return porterStep5b(
    porterStep5a(porterStep4(porterStep3(porterStep2(porterStep1c(porterStep1b(porterStep1a(lowered))))))),
  );
}
