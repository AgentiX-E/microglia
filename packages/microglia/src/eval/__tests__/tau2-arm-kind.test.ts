import { describe, expect, it } from 'vitest';
import {
  HELD_FIRST_PACK,
  SCAFFOLD_EMPTY_PACK,
  TAU2_ARM_KINDS,
  declaresEmptyStore,
  holdsAnswerFixed,
  resolveArmKind,
} from '../tau2-arm-kind.js';

describe('which arm a dispatch is', () => {
  it('leaves the two arms that existed exactly where they were', () => {
    // Every committed τ² artefact was produced by this mapping. A default that moved would make the
    // lane's history incomparable to its future, which is the one thing an additive switch must not do.
    expect(resolveArmKind({})).toBe('memory');
    expect(resolveArmKind({ TAU_MEMORY: 'true' })).toBe('memory');
    expect(resolveArmKind({ TAU_MEMORY: 'false' })).toBe('reference');
    expect(resolveArmKind({ TAU_MEMORY: '', TAU_SCAFFOLD: '' })).toBe('memory');
  });

  it('reads the scaffold arm from the word, not from a boolean', () => {
    // `true` would say the store is empty without saying it was declared empty, and the declaration is
    // the whole difference between this arm and a run whose distillation happened to produce nothing.
    expect(resolveArmKind({ TAU_SCAFFOLD: SCAFFOLD_EMPTY_PACK })).toBe('scaffold');
    expect(resolveArmKind({ TAU_MEMORY: 'true', TAU_SCAFFOLD: SCAFFOLD_EMPTY_PACK })).toBe('scaffold');
  });

  it('trims, because a hand-set variable carries the whitespace it was typed with', () => {
    expect(resolveArmKind({ TAU_SCAFFOLD: ` ${SCAFFOLD_EMPTY_PACK} ` })).toBe('scaffold');
  });

  it('refuses two arms at once instead of picking one', () => {
    // The losing variable leaves no trace in the artefact, so a silent precedence would produce a
    // record whose `arm` disagrees with the dispatch and cannot be audited afterwards.
    expect(() =>
      resolveArmKind({ TAU_MEMORY: 'false', TAU_SCAFFOLD: SCAFFOLD_EMPTY_PACK }),
    ).toThrow(/TAU_MEMORY=false name two different arms/);
  });

  it('refuses a spelling it would otherwise resolve to the memory arm', () => {
    // `TAU_SCAFFOLD=true` is the value an operator will try first. Read as "not empty-pack" it would
    // run the memory arm while the dispatch believed it had bought the control.
    expect(() => resolveArmKind({ TAU_SCAFFOLD: 'true' })).toThrow(/not 'true'/);
    expect(() => resolveArmKind({ TAU_SCAFFOLD: 'empty' })).toThrow(/not 'empty'/);
  });

  it('states which arms declare an empty store, and only that one does', () => {
    expect(TAU2_ARM_KINDS.filter(declaresEmptyStore)).toEqual(['scaffold']);
  });

  it('reads the held arm from the word, and nothing else resolves to it', () => {
    // R307. `TAU_HELD=true` is what an operator will try first; read as "not first-pack" it would run the
    // memory arm while the dispatch believed it had bought the one with a fixed pack.
    expect(resolveArmKind({ TAU_HELD: HELD_FIRST_PACK })).toBe('held');
    expect(resolveArmKind({ TAU_MEMORY: 'true', TAU_HELD: ` ${HELD_FIRST_PACK} ` })).toBe('held');
    expect(() => resolveArmKind({ TAU_HELD: 'true' })).toThrow(/not 'true'/);
    expect(() => resolveArmKind({ TAU_HELD: 'first' })).toThrow(/not 'first'/);
    expect(TAU2_ARM_KINDS.filter(holdsAnswerFixed)).toEqual(['held']);
  });

  it('refuses the held arm beside the two arms that remove its store', () => {
    // Three ways to be a different arm, all of them silent if resolved by precedence: no store
    // (`reference`), an empty store (`scaffold`). The held arm's whole claim is which answer it holds, and
    // an arm with nothing to answer cannot make it.
    expect(() => resolveArmKind({ TAU_MEMORY: 'false', TAU_HELD: HELD_FIRST_PACK })).toThrow(
      /TAU_HELD and TAU_MEMORY=false name two different arms/,
    );
    expect(() =>
      resolveArmKind({ TAU_SCAFFOLD: SCAFFOLD_EMPTY_PACK, TAU_HELD: HELD_FIRST_PACK }),
    ).toThrow(/TAU_SCAFFOLD and TAU_HELD name two different arms/);
  });

  it('orders the refusals so an unset variable cannot be read as a spelling', () => {
    // The empty string is what a workflow variable renders as when it is not configured, so `''` must be
    // the baseline and not "a spelling that is not first-pack".
    expect(resolveArmKind({ TAU_HELD: '' })).toBe('memory');
    expect(resolveArmKind({ TAU_HELD: '', TAU_MEMORY: 'false' })).toBe('reference');
    expect(resolveArmKind({ TAU_HELD: '', TAU_SCAFFOLD: SCAFFOLD_EMPTY_PACK })).toBe('scaffold');
  });
});
