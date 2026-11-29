/**
 * R267b — provider-agnostic call configuration for the evidence probes.
 *
 * `bin/lib.ts` is the shared plumbing for the live POC scripts. Its `chat()` used to read the
 * endpoint, model and key from three hardcoded literals and one `process.env.DEEPSEEK_API_KEY`
 * read, which made it impossible to point the same probe at a different backbone — the exact
 * single-provider lock-in the abstraction layer exists to prevent. The benchmark lanes already
 * resolve these variables (`SOTA_ENDPOINT` / `SOTA_MODEL` / `SOTA_API_KEY`); this module brings the
 * probes onto the same contract, reusing `planCredential` so a borrowed DeepSeek key can never be
 * sent to a foreign host.
 *
 * The default (no SOTA_* variables) is byte-for-byte the old behaviour: the same DeepSeek URL, the
 * same `deepseek-flash` model id, the same key. That invariant is what makes this a zero-regression
 * refactor rather than a behaviour change — a published arm re-read under the default must produce
 * the same artefact it always did.
 */
import { describe, expect, it } from 'vitest';

import {
  DEEPSEEK_CHAT_URL,
  DEEPSEEK_CHAT_MODEL,
  resolveChatConfig,
  resolveProbeConfig,
  type ChatConfigInput,
} from '../model-config.js';

const input = (extra: Partial<ChatConfigInput> = {}): ChatConfigInput => ({
  endpoint: undefined,
  model: undefined,
  sotaKey: undefined,
  deepseekKey: 'ds-default-key',
  ...extra,
});

describe('R267b constants pin the default backbone', () => {
  it('the registered URL and model are the ones the evidence probes have always used', () => {
    expect(DEEPSEEK_CHAT_URL).toBe('https://api.deepseek.com/chat/completions');
    expect(DEEPSEEK_CHAT_MODEL).toBe('deepseek-flash');
  });
});

describe('R267b default configuration is byte-for-byte the old behaviour', () => {
  it('resolves the DeepSeek URL, model and borrowed key with no SOTA overrides', () => {
    const c = resolveChatConfig(input());
    expect(c.endpoint).toBe('https://api.deepseek.com/chat/completions');
    expect(c.model).toBe('deepseek-flash');
    expect(c.key).toBe('ds-default-key');
    expect(c.keySource).toBe('deepseek');
    expect(c.modelSent).toBe('deepseek-flash');
  });

  it('records the endpoint host for diagnostics without echoing a token', () => {
    const c = resolveChatConfig(input());
    expect(c.endpointHost).toBe('api.deepseek.com');
    expect(JSON.stringify(c)).not.toContain('Bearer');
  });
});

describe('R267b the same probe can be pointed at a different backbone', () => {
  it('honours a SOTA endpoint and model while keeping the prompt-shape fields separate', () => {
    const c = resolveChatConfig(input({
      endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
      model: 'glm-4.7-flashx',
      sotaKey: 'zhipu-lane-key',
    }));
    expect(c.endpoint).toBe('https://open.bigmodel.cn/api/paas/v4/chat/completions');
    expect(c.endpointHost).toBe('open.bigmodel.cn');
    expect(c.key).toBe('zhipu-lane-key');
    expect(c.keySource).toBe('lane');
    expect(c.modelSent).toBe('glm-4.7-flashx');
    expect(c.model).toBe('glm-4.7-flashx');
  });

  it('strips only a known alias prefix, never a bare or unknown-prefixed name', () => {
    expect(resolveChatConfig(input({ model: 'deepseek/deepseek-flash' })).modelSent).toBe('deepseek-flash');
    expect(resolveChatConfig(input({ model: 'deepseek-flash' })).modelSent).toBe('deepseek-flash');
    // `zhipu:` is workflow routing syntax, not a model-id alias; it must survive untouched.
    expect(resolveChatConfig(input({ model: 'zhipu:glm' })).modelSent).toBe('zhipu:glm');
  });

  it('an empty model override falls back to the registered default', () => {
    expect(resolveChatConfig(input({ model: '   ' })).model).toBe('deepseek-flash');
  });

  it('an empty endpoint override falls back to the registered default', () => {
    expect(resolveChatConfig(input({ endpoint: '   ' })).endpoint).toBe(DEEPSEEK_CHAT_URL);
  });
});

describe('R267b the borrowed key never crosses to a foreign host', () => {
  it('refuses a DeepSeek key sent to a non-DeepSeek, non-loopback host', () => {
    expect(() => resolveChatConfig(input({
      endpoint: 'https://some.vendor.example/v1/chat',
    }))).toThrow();
  });

  it('allows a DeepSeek key against a loopback stand-in', () => {
    const c = resolveChatConfig(input({ endpoint: 'http://127.0.0.1:4573/v1/chat' }));
    expect(c.keySource).toBe('deepseek');
  });

  it('a named lane key is spent wherever the lane points', () => {
    const c = resolveChatConfig(input({
      endpoint: 'https://some.vendor.example/v1/chat',
      sotaKey: 'lane-key',
    }));
    expect(c.key).toBe('lane-key');
    expect(c.keySource).toBe('lane');
  });

  it('reports no credential as source none, leaving the refusal to the caller', () => {
    const c = resolveChatConfig(input({ deepseekKey: undefined }));
    expect(c.key).toBe('');
    expect(c.keySource).toBe('none');
  });

  it('reports an unparseable endpoint host as such rather than echoing it', () => {
    // A lane key may be spent anywhere, so it gets past the credential guard and lets us observe the host field.
    const c = resolveChatConfig(input({ endpoint: '::::', sotaKey: 'lane-key' }));
    expect(c.endpointHost).toBe('unparseable');
  });

  it('still refuses a borrowed key against an unparseable host', () => {
    expect(() => resolveChatConfig(input({ endpoint: '::::' }))).toThrow();
  });
});


describe('R267b probe config reproduces the two probes byte for byte', () => {
  it('default resolution matches cache-probe/backbone-probe literals', () => {
    const c = resolveProbeConfig({ model: undefined, endpoint: undefined, endpointFallback: undefined,
      sotaKey: undefined, deepseekKey: 'ds-key' });
    expect(c.configured).toBe('deepseek-flash');
    expect(c.endpoint).toBe('');
    expect(c.url).toBe('https://api.deepseek.com/chat/completions');
    expect(c.modelSent).toBe('deepseek-flash');
    expect(c.key).toBe('ds-key');
    expect(c.keySource).toBe('deepseek');
    expect(c.credentialHost).toBe('');
  });

  it('DEEPSEEK_ENDPOINT fallback is used when SOTA_ENDPOINT is absent', () => {
    const c = resolveProbeConfig({ model: undefined, endpoint: undefined,
      endpointFallback: 'https://api.deepseek.com/chat/completions',
      sotaKey: undefined, deepseekKey: 'ds-key' });
    expect(c.endpoint).toBe('https://api.deepseek.com/chat/completions');
    expect(c.url).toBe('https://api.deepseek.com/chat/completions');
    expect(c.credentialHost).toBe('api.deepseek.com');
  });

  it('SOTA_ENDPOINT wins over the fallback and a lane key may go anywhere', () => {
    const c = resolveProbeConfig({ model: 'glm-4.6', endpoint: 'https://vendor.example/v1',
      endpointFallback: 'https://api.deepseek.com/chat/completions',
      sotaKey: 'lane-key', deepseekKey: 'ds-key' });
    expect(c.endpoint).toBe('https://vendor.example/v1');
    expect(c.url).toBe('https://vendor.example/v1');
    expect(c.modelSent).toBe('glm-4.6');
    expect(c.configured).toBe('glm-4.6');
    expect(c.key).toBe('lane-key');
    expect(c.keySource).toBe('lane');
  });

  it('a borrowed key to a foreign host is refused by the same credential guard', () => {
    expect(() => resolveProbeConfig({ model: undefined, endpoint: 'https://vendor.example/v1',
      endpointFallback: undefined, sotaKey: undefined, deepseekKey: 'ds-key' })).toThrow();
  });

  it('reproduces restModelOf alias stripping and rejects an empty model', () => {
    expect(resolveProbeConfig({ model: 'deepseek/deepseek-flash', endpoint: undefined,
      endpointFallback: undefined, sotaKey: 'lane', deepseekKey: undefined }).modelSent).toBe('deepseek-flash');
    expect(() => resolveProbeConfig({ model: '   ', endpoint: undefined, endpointFallback: undefined,
      sotaKey: 'lane', deepseekKey: undefined })).toThrow();
  });

  it('reports no credential as an empty key, letting each probe keep its own error text', () => {
    const c = resolveProbeConfig({ model: undefined, endpoint: undefined, endpointFallback: undefined,
      sotaKey: undefined, deepseekKey: undefined });
    expect(c.key).toBe('');
    expect(c.keySource).toBe('none');
  });
});
