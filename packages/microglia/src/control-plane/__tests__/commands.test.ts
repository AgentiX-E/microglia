/**
 * The command table: what a default is, what a command refuses to be, and what a log line can name.
 *
 * The defaults are tested here rather than through a transition because the property is about hashing:
 * `experiment.compare` with and without `draws` must normalise to the same command, or the same request
 * has two spellings and the log stops being an identity for it.
 */
import { describe, expect, it } from 'vitest';
import { MicrogliaError } from '../../protocol/index.js';
import {
  COMMAND_KINDS,
  DEFAULT_DRAWS,
  DEFAULT_MAX_CONTAMINATION,
  isCommandKind,
  labelIdOf,
  normaliseCommand,
  parseCommand,
  type CommandInput,
} from '../commands.js';

describe('the command table', () => {
  it('names thirteen kinds, with no duplicates', () => {
    expect(COMMAND_KINDS).toHaveLength(13);
    expect(new Set(COMMAND_KINDS).size).toBe(13);
  });

  it('fills the optional fields, so one request has one spelling', () => {
    const compare = normaliseCommand({
      kind: 'experiment.compare',
      baselineRunId: 'a',
      candidateRunId: 'b',
    });
    expect(compare).toEqual({
      kind: 'experiment.compare',
      baselineRunId: 'a',
      candidateRunId: 'b',
      draws: DEFAULT_DRAWS,
      contaminationRate: 0,
      maxContamination: DEFAULT_MAX_CONTAMINATION,
    });
    const explicit = normaliseCommand({
      kind: 'experiment.compare',
      baselineRunId: 'a',
      candidateRunId: 'b',
      draws: DEFAULT_DRAWS,
      contaminationRate: 0,
      maxContamination: DEFAULT_MAX_CONTAMINATION,
    });
    expect(explicit).toEqual(compare);
  });

  it('defaults a trace dataset to dedupe, because a repeated trace is one case', () => {
    const traces = normaliseCommand({
      kind: 'dataset.fromTraces',
      datasetId: 'ds',
      name: 'n',
      revision: 'r',
      traceIds: ['t1', 't1'],
    });
    expect(traces).toMatchObject({ dedupe: true });
  });

  it('defaults the cycle ceiling and the rollback force, and leaves required fields alone', () => {
    expect(
      normaliseCommand({
        kind: 'cycle.assess',
        cycleId: 'c',
        suiteRevision: 's',
        baselineRunId: 'a',
        candidateRunId: 'b',
        contaminationRate: 0.2,
      }),
    ).toMatchObject({ draws: DEFAULT_DRAWS, maxContamination: DEFAULT_MAX_CONTAMINATION });
    expect(
      normaliseCommand({ kind: 'rollback.prepare', cycleId: 'c', reason: 'r' }),
    ).toMatchObject({ force: false });
  });

  it('derives a label id from its content, so the same label twice is one label', () => {
    const derived = normaliseCommand({ kind: 'label.attach', target: 'run:1', value: 'good', actor: 'u' });
    expect(derived).toMatchObject({ labelId: labelIdOf('run:1', 'good', 'u') });
    const explicit = normaliseCommand({
      kind: 'label.attach',
      target: 'run:1',
      value: 'good',
      actor: 'u',
      labelId: 'lb_mine',
    });
    expect(explicit).toMatchObject({ labelId: 'lb_mine' });
    expect(labelIdOf('run:1', 'good', 'u')).not.toBe(labelIdOf('run:1', 'bad', 'u'));
  });

  it('passes a command with no optional field through unchanged', () => {
    const command: CommandInput = {
      kind: 'prompt.version',
      promptId: 'p',
      family: 'f',
      body: 'b',
    };
    expect(normaliseCommand(command)).toEqual(command);
  });
});

describe('reading a command back out of a log', () => {
  it('accepts a kind this build knows', () => {
    expect(isCommandKind('gate.evaluate')).toBe(true);
    expect(isCommandKind('dataset.created')).toBe(false);
    expect(isCommandKind(7)).toBe(false);
    expect(isCommandKind(undefined)).toBe(false);
  });

  it('normalises on the way in, so a log written by an older build still applies', () => {
    const parsed = parseCommand({ kind: 'prompt.promote', promptId: 'p_1' });
    expect(parsed).toEqual({ kind: 'prompt.promote', promptId: 'p_1' });
  });

  it('refuses a payload that is not an object, or names no kind', () => {
    expect(() => parseCommand(null)).toThrow(MicrogliaError);
    expect(() => parseCommand([])).toThrow(/not an object/);
    expect(() => parseCommand('dataset.create')).toThrow(/not an object/);
    expect(() => parseCommand({})).toThrow(/unknown kind/);
    expect(() => parseCommand({ kind: 'dataset.delete' })).toThrow(/unknown kind/);
  });
});
