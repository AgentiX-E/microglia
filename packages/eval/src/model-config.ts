/**
 * Provider-agnostic call configuration for the evidence probes (R267b).
 *
 * The benchmark lanes resolve their backbone from `SOTA_ENDPOINT` / `SOTA_MODEL` / `SOTA_API_KEY`
 * and refuse a misrouted credential through `planCredential`. The evidence probes in `bin/lib.ts`
 * did not: they read three literals and one `process.env.DEEPSEEK_API_KEY`, so the same probe could
 * not be pointed at a second backbone without a code edit — the single-provider lock-in the
 * provider abstraction exists to prevent. This module is the shared, pure, testable resolution the
 * probes use instead.
 *
 * Two invariants make this a zero-regression refactor:
 *  1. With no `SOTA_*` variables, the URL, model id and key are byte-for-byte what `lib.ts` used.
 *     A published artefact re-read under the default describes the same call it always did.
 *  2. The model id sent to the endpoint goes through `splitProvider`, so a `zhipu:` routing prefix
 *     is stripped exactly as the catalogue lanes strip it. The configured id is kept separately for
 *     the artefact's `model` field.
 *
 * Credential safety is not reimplemented here: `planCredential` decides which key may be spent on
 * which host, including the refusal that stops a borrowed DeepSeek key crossing to a foreign host.
 * No key is ever echoed into a returned string other than `key` itself, and the config is data the
 * caller uses to build a request — never logged.
 */
import { hostOf, planCredential } from './credential.js';
import { splitProvider } from './model-id.js';

/** The URL and model id the evidence probes have used since their first published run. */
export const DEEPSEEK_CHAT_URL = 'https://api.deepseek.com/chat/completions';
export const DEEPSEEK_CHAT_MODEL = 'deepseek-flash';

export type ChatConfigInput = {
  /** `SOTA_ENDPOINT`; a blank string means "no override". */
  readonly endpoint: string | undefined;
  /** `SOTA_MODEL`; a blank string means "no override". */
  readonly model: string | undefined;
  /** `SOTA_API_KEY`, the backbone lane's own credential. */
  readonly sotaKey: string | undefined;
  /** `DEEPSEEK_API_KEY`, lent only to the DeepSeek host or a loopback stand-in. */
  readonly deepseekKey: string | undefined;
};

export type ChatConfig = {
  /** The resolved endpoint URL, with no query token in it. */
  readonly endpoint: string;
  /** Host for diagnostics; `unparseable` when the URL cannot be parsed. */
  readonly endpointHost: string;
  /** The configured model id, including a provider prefix if one was given. */
  readonly model: string;
  /** The id actually sent to the endpoint (provider prefix stripped). */
  readonly modelSent: string;
  /** The credential to spend. */
  readonly key: string;
  /** Where the credential came from, for the artefact's accounting. */
  readonly keySource: 'lane' | 'deepseek' | 'none';
};

const trimmed = (value: string | undefined): string | undefined => {
  const text = (value ?? '').trim();
  return text === '' ? undefined : text;
};

/**
 * Resolve one probe call from its environment. Pure: no fetch, no clock, no mutation.
 * The default (all overrides absent) is the historical DeepSeek configuration.
 */
export function resolveChatConfig(input: ChatConfigInput): ChatConfig {
  const endpoint = trimmed(input.endpoint) ?? DEEPSEEK_CHAT_URL;
  const model = trimmed(input.model) ?? DEEPSEEK_CHAT_MODEL;
  const endpointHost = hostOf(endpoint);
  const plan = planCredential({
    sotaKey: input.sotaKey,
    deepseekKey: input.deepseekKey,
    endpointHost,
  });
  return {
    endpoint,
    endpointHost,
    model,
    modelSent: splitProvider(model).sent,
    key: plan.key,
    keySource: plan.source,
  };
}

export type ProbeConfigInput = {
  /** `SOTA_MODEL`. */
  readonly model: string | undefined;
  /** `SOTA_ENDPOINT`. */
  readonly endpoint: string | undefined;
  /** `DEEPSEEK_ENDPOINT`, used only when `SOTA_ENDPOINT` is absent. */
  readonly endpointFallback: string | undefined;
  readonly sotaKey: string | undefined;
  readonly deepseekKey: string | undefined;
};

export type ProbeConfig = {
  /** The configured model id, trimmed; equals the old `(SOTA_MODEL ?? 'deepseek-flash').trim()`. */
  readonly configured: string;
  /** The raw resolved endpoint, possibly `''` — the sentinel both probes pass to their guards. */
  readonly endpoint: string;
  /** The URL actually fetched: `endpoint` or the historical DeepSeek default. */
  readonly url: string;
  /** The model id sent, after `restModelOf`/`splitProvider` alias stripping. */
  readonly modelSent: string;
  readonly key: string;
  readonly keySource: 'lane' | 'deepseek' | 'none';
  /** The host passed to the credential guard: `''` when the endpoint was the sentinel. */
  readonly credentialHost: string;
};

/**
 * Reproduce the two evidence probes' resolution byte for byte, in one place.
 *
 * `cache-probe.ts` and `backbone-probe.ts` each read `SOTA_MODEL`, then
 * `SOTA_ENDPOINT ?? DEEPSEEK_ENDPOINT`, trim both, keep `''` as a sentinel for the credential guard, and
 * call `planCredential`. Their differences are only in what they do with a missing key (throw vs an
 * `unlistable` reading) and with `''` (fall back to the default URL vs pass `''` to the catalogue probe) —
 * both preserved here as returned fields so each probe keeps its own control flow. This is deliberately a
 * *separate* resolver from `resolveChatConfig`: the probes' `''` sentinel and `DEEPSEEK_ENDPOINT` fallback
 * are not the `chat()` contract, and conflating them would change published bytes.
 */
export function resolveProbeConfig(input: ProbeConfigInput): ProbeConfig {
  // Exact probe semantics: `(SOTA_MODEL ?? 'deepseek-flash').trim()`. A whitespace-only override
  // trims to '' and is rejected by restModelOf rather than silently becoming the default — the
  // `trimmed` helper would conflate that with "absent" and change the probe's behaviour.
  const configured = (input.model ?? DEEPSEEK_CHAT_MODEL).trim();
  const endpoint = (input.endpoint ?? input.endpointFallback ?? '').trim();
  const url = endpoint === '' ? DEEPSEEK_CHAT_URL : endpoint;
  const credentialHost = endpoint === '' ? '' : hostOf(endpoint);
  const plan = planCredential({
    sotaKey: input.sotaKey,
    deepseekKey: input.deepseekKey,
    endpointHost: credentialHost,
  });
  const sent = splitProvider(configured).sent;
  if (sent === '') {
    throw new Error('A model id is required for the model endpoint');
  }
  return {
    configured,
    endpoint,
    url,
    modelSent: sent,
    key: plan.key,
    keySource: plan.source,
    credentialHost,
  };
}
