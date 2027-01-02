/**
 * The Node `http` bridge on its own: a Node request becomes the same Fetch request the routes already
 * answer, and a failure in the handler becomes a JSON 500 rather than an unhandled rejection or a
 * hung socket.
 */
import { request as httpRequest, createServer as createNodeServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { toNodeHandler, type FetchApp } from '../node-adapter.js';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function echoApp(): FetchApp & { seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    fetch: async (request: Request): Promise<Response> => {
      const body = await request.text();
      seen.push(`${request.method} ${request.url}`);
      return Response.json({
        method: request.method,
        url: request.url,
        body,
        multi: request.headers.get('x-multi'),
      });
    },
  };
}

describe('toNodeHandler', () => {
  it('forwards method, URL, repeated headers and the body of a real socket request', async () => {
    const app = echoApp();
    const listener = createNodeServer(toNodeHandler(app));
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', () => resolve()));
    try {
      const port = (listener.address() as AddressInfo).port;
      const body = await new Promise<string>((resolve, reject) => {
        const request = httpRequest(
          {
            host: '127.0.0.1',
            port,
            path: '/v1/feedback?x=1',
            method: 'POST',
            // `set-cookie` is the header Node delivers as an array; the bridge flattens it in order.
            headers: {
              'content-type': 'application/json',
              'x-multi': ['one', 'two'],
              'set-cookie': ['a=1', 'b=2'],
            },
          },
          (response) => {
            let raw = '';
            response.on('data', (chunk: Buffer) => {
              raw += String(chunk);
            });
            response.on('end', () => resolve(raw));
          },
        );
        request.on('error', reject);
        request.end('{"a":1}');
      });
      expect(JSON.parse(body)).toEqual({
        method: 'POST',
        url: `http://127.0.0.1:${port}/v1/feedback?x=1`,
        body: '{"a":1}',
        multi: 'one, two',
      });
    } finally {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
    }
  });

  it('fills in the request line and host a bare Node message does not carry, and skips unset headers', async () => {
    const app = echoApp();
    const handler = toNodeHandler(app);
    const response = captureResponse();
    const request = {
      headers: { 'x-unset': undefined },
      url: undefined,
      method: undefined,
      async *[Symbol.asyncIterator]() {
        // no body on a bare request
      },
    } as unknown as IncomingMessage;
    handler(request, response.raw);
    await flush();
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({
      method: 'GET',
      url: 'http://localhost/',
      body: '',
      multi: null,
    });
  });

  it('answers 500 JSON when the handler rejects, instead of leaving the socket open', async () => {
    const handler = toNodeHandler({ fetch: () => Promise.reject(new Error('boom')) });
    const response = captureResponse();
    const request = {
      headers: {},
      url: '/v1/health',
      method: 'GET',
      async *[Symbol.asyncIterator]() {
        // no body
      },
    } as unknown as IncomingMessage;
    handler(request, response.raw);
    await flush();
    expect(response.statusCode).toBe(500);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(JSON.parse(response.body)).toEqual({ error: 'internal', message: 'unexpected failure' });
  });
});

function captureResponse(): { raw: ServerResponse; get statusCode(): number; get body(): string; headers: Map<string, string> } {
  const headers = new Map<string, string>();
  const state = { statusCode: 0, body: '' };
  const raw = {
    set statusCode(value: number) {
      state.statusCode = value;
    },
    get statusCode(): number {
      return state.statusCode;
    },
    setHeader(name: string, value: string): void {
      headers.set(name.toLowerCase(), value);
    },
    end(chunk: unknown): void {
      if (chunk === undefined) return;
      state.body += chunk instanceof Uint8Array ? Buffer.from(chunk).toString('utf8') : String(chunk);
    },
  } as unknown as ServerResponse;
  return {
    raw,
    headers,
    get statusCode(): number {
      return state.statusCode;
    },
    get body(): string {
      return state.body;
    },
  };
}
