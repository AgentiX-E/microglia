import { describe, expect, it } from 'vitest';
import {
  TAU2_MEMORY_LAYERS,
  cortexMemoryLayerRecord,
  cortexStorageDist,
  cortexStorageFile,
  embeddedMemoryLayerRecord,
  resolveMemoryLayer,
} from '../memory-layer.js';

describe('which journal the τ² driver serves from', () => {
  it('defaults to the embedded journal when the switch is unset or blank', () => {
    expect(resolveMemoryLayer({})).toBe('embedded');
    expect(resolveMemoryLayer({ TAU_MEMORY_LAYER: '' })).toBe('embedded');
    expect(resolveMemoryLayer({ TAU_MEMORY_LAYER: '   ' })).toBe('embedded');
    expect(TAU2_MEMORY_LAYERS).toEqual(['embedded', 'cortex']);
  });

  it('returns an explicit layer, trimming the value a shell would pass', () => {
    expect(resolveMemoryLayer({ TAU_MEMORY_LAYER: 'embedded' })).toBe('embedded');
    expect(resolveMemoryLayer({ TAU_MEMORY_LAYER: ' cortex ' })).toBe('cortex');
  });

  it('refuses a misspelt layer before a paid episode can run under the wrong journal', () => {
    expect(() => resolveMemoryLayer({ TAU_MEMORY_LAYER: 'cortx' })).toThrow(
      /TAU_MEMORY_LAYER must be unset or one of embedded, cortex, not 'cortx'/,
    );
    expect(() => resolveMemoryLayer({ TAU_MEMORY_LAYER: 'CORTEX' })).toThrow(/not 'CORTEX'/);
  });

  it('records the embedded journal as gate-less rather than with a zero gate', () => {
    expect(embeddedMemoryLayerRecord()).toEqual({
      kind: 'embedded',
      storage: 'MemoryJournal',
      admit: null,
    });
  });

  it('records cortex with its storage class and the admission threshold it was handed', () => {
    expect(cortexMemoryLayerRecord(0.5)).toEqual({
      kind: 'cortex',
      storage: 'SqliteStorage',
      admit: 0.5,
    });
    expect(cortexMemoryLayerRecord(0).admit).toBe(0);
  });

  it('refuses an admission threshold outside the unit interval', () => {
    expect(() => cortexMemoryLayerRecord(-0.1)).toThrow(/in \[0, 1\]/);
    expect(() => cortexMemoryLayerRecord(1.1)).toThrow(/in \[0, 1\]/);
    expect(() => cortexMemoryLayerRecord(Number.NaN)).toThrow(/in \[0, 1\]/);
    expect(() => cortexMemoryLayerRecord(Number.POSITIVE_INFINITY)).toThrow(/in \[0, 1\]/);
  });

  it('requires the cortex storage module path when cortex is named', () => {
    expect(cortexStorageDist({ CORTEX_STORAGE_DIST: '/opt/cortex/sqlite.js' })).toBe(
      '/opt/cortex/sqlite.js',
    );
    expect(() => cortexStorageDist({})).toThrow(/requires CORTEX_STORAGE_DIST/);
    expect(() => cortexStorageDist({ CORTEX_STORAGE_DIST: '  ' })).toThrow(/requires CORTEX_STORAGE_DIST/);
  });

  it('reads an optional sqlite filename, treating blank as in-memory', () => {
    expect(cortexStorageFile({})).toBeUndefined();
    expect(cortexStorageFile({ TAU_CORTEX_STORAGE: '' })).toBeUndefined();
    expect(cortexStorageFile({ TAU_CORTEX_STORAGE: ' /tmp/cortex.sqlite ' })).toBe(
      '/tmp/cortex.sqlite',
    );
  });
});
