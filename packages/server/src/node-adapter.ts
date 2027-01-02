/**
 * The Node `http` bridge: one Fetch handler in, one Node request listener out.
 *
 * A host embedding this server usually already owns an HTTP stack. The stateless app answers a
 * `Request`; this adapter is the whole of what a Node stack or a Connect/Express middleware needs to
 * call it: read the body, build the request, await the response, write it back. Nothing about the
 * routes changes when they are reached through it, which is why the four embedding forms produce the
 * same bytes rather than four implementations that agree until one of them is updated.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

/** A Node request listener, and therefore also a Connect/Express middleware. */
export type NodeHandler = (req: IncomingMessage, res: ServerResponse) => void;

/** The smallest thing this bridge needs from an app: its Fetch handler. */
export type FetchApp = { readonly fetch: (request: Request) => Promise<Response> };

/**
 * Wrap a Fetch handler as a Node request listener.
 *
 * The handler returns immediately (Node's contract) and the promise runs to completion in the
 * background; every failure is answered with a 500 JSON body rather than an unhandled rejection,
 * because a socket that hangs is worse than a socket that says no.
 */
export function toNodeHandler(app: FetchApp): NodeHandler {
  return (req, res) => {
    void handle(app, req, res);
  };
}

async function handle(app: FetchApp, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const target = req.url ?? '/';
    const host = req.headers.host ?? 'localhost';
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const item of value) headers.append(name, item);
      } else {
        headers.set(name, value);
      }
    }
    const request = new Request(`http://${host}${target}`, {
      method: req.method ?? 'GET',
      headers,
      ...(body.length === 0 ? {} : { body: new Uint8Array(body) }),
    });
    const response = await app.fetch(request);
    res.statusCode = response.status;
    response.headers.forEach((value, name) => {
      res.setHeader(name, value);
    });
    res.end(new Uint8Array(await response.arrayBuffer()));
  } catch {
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'internal', message: 'unexpected failure' }));
  }
}
