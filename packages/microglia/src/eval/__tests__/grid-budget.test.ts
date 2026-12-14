import { describe, expect, it } from 'vitest';
import {
  GRID_CEILINGS,
  GridBudgetError,
  sizeGrid,
  type GridSizeInput,
} from '../grid-budget.js';

function shape(overrides: Partial<GridSizeInput> = {}): GridSizeInput {
  return {
    testTasks: '40',
    trainTasks: '74',
    trials: '1',
    replicates: '1',
    temperature: '0',
    memoryLayer: 'cortex',
    taskSplit: 'official',
    storePin: '',
    storeFile: 'eval/stores/r309-retail.json',
    ...overrides,
  };
}

function refusal(overrides: Partial<GridSizeInput>): GridBudgetError {
  try {
    sizeGrid(shape(overrides));
  } catch (error) {
    if (error instanceof GridBudgetError) return error;
    throw error;
  }
  throw new Error('sizeGrid accepted a shape it should have refused');
}

describe('sizeGrid', () => {
  it('measures a restored-store grid as tasks x replicates x trials', () => {
    const single = sizeGrid(shape());
    expect(single.budget).toBe(40);
    expect(single.ceiling).toBe(GRID_CEILINGS.restoredStore);
    expect(single.episodes).toBe(120);
    expect(single.summary).toContain('grid: 3 arms x 40 test task(s) x 1 replicate(s) x 1 trial(s)');
    expect(single.summary).toContain("memory_layer='cortex'");
    expect(single.summary).toContain("task_split='official'");
    expect(sizeGrid(shape({ replicates: '4' })).budget).toBe(160);
    expect(sizeGrid(shape({ trials: '4' })).budget).toBe(160);
  });

  it('counts trials in the budget and admits the reversed fold at 74 x 4', () => {
    const swapped = sizeGrid(
      shape({ taskSplit: 'official-swapped', testTasks: '74', trainTasks: '40', trials: '4', storeFile: '' }),
    );
    expect(swapped.budget).toBe(296);
    expect(swapped.ceiling).toBe(GRID_CEILINGS.swappedFold);
    expect(swapped.ledger).toContain('reversed official fold');
    expect(swapped.episodes).toBe(888);
    // 41 x 4 on a restored store is 164, which used to pass when trials were left out of the product.
    expect(() => sizeGrid(shape({ trials: '4', testTasks: '41' }))).toThrow(GridBudgetError);
  });

  it('keeps the old ceilings for a pin and for the default learn-half shape', () => {
    const pinned = sizeGrid(shape({ storeFile: '', storePin: 'eval/pins/r92-retail.json' }));
    expect(pinned.ceiling).toBe(GRID_CEILINGS.pinnedStore);
    expect(pinned.summary).toContain("pin='eval/pins/r92-retail.json'");
    const plain = sizeGrid(shape({ storeFile: '', testTasks: '12', temperature: '' }));
    expect(plain.ceiling).toBe(GRID_CEILINGS.default);
    expect(plain.summary).toContain("temperature='provider-default'");
    expect(plain.summary).toContain("store='none'");
  });

  it('refuses the ceiling above each shape with exit 11 and the three factors in the message', () => {
    const error = refusal({ testTasks: '41', trials: '4' });
    expect(error.exitCode).toBe(11);
    expect(error.message).toContain('164 is above the round');
    expect(error.message).toContain('160 is the ceiling');
    expect(refusal({ storeFile: '', storePin: 'eval/pins/r92-retail.json', testTasks: '121' }).exitCode).toBe(11);
    expect(refusal({ storeFile: '', taskSplit: 'official-swapped', testTasks: '81', trials: '4' }).exitCode).toBe(11);
    expect(refusal({ storeFile: '', testTasks: '25' }).exitCode).toBe(11);
  });

  it('refuses every malformed shape with the workflow code it had before', () => {
    expect(refusal({ memoryLayer: 'cortx' }).exitCode).toBe(16);
    expect(refusal({ replicates: '0' }).exitCode).toBe(15);
    expect(refusal({ replicates: '6' }).exitCode).toBe(15);
    expect(refusal({ replicates: 'two' }).exitCode).toBe(15);
    expect(refusal({ trials: '0' }).exitCode).toBe(15);
    expect(refusal({ trials: '5' }).exitCode).toBe(15);
    expect(refusal({ trials: '4.5' }).exitCode).toBe(15);
    expect(refusal({ temperature: '2.1' }).exitCode).toBe(17);
    expect(refusal({ temperature: 'hot' }).exitCode).toBe(17);
    expect(refusal({ taskSplit: 'official-backwards' }).exitCode).toBe(18);
    expect(refusal({ testTasks: '0' }).exitCode).toBe(19);
    expect(refusal({ testTasks: '-1' }).exitCode).toBe(19);
    expect(refusal({ trainTasks: '-1' }).exitCode).toBe(19);
    expect(refusal({ trainTasks: 'all' }).exitCode).toBe(19);
    expect(refusal({ storePin: 'eval/pins/r92-retail.json' }).exitCode).toBe(14);
  });
});
