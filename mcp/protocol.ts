import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createInterface } from 'node:readline';

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const APP_MIME_TYPE = 'text/html;profile=mcp-app';
export const ENDPOINT = '/mcp';
export const DATA_KEY = 'com.sanmouyanwu/data';

const BODY_LIMIT = 1_000_000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

type Json = Record<string, unknown>;

export interface ToolOutput {
  text: string;
  data?: Json;
}

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  annotations?: Json;
  _meta?: Json;
  run: (input: Json) => ToolOutput | Promise<ToolOutput>;
}

export interface Resource {
  uri: string;
  name: string;
  title: string;
  description: string;
  mimeType: string;
  read: () => { text: string; _meta?: Json };
}

export interface ServerSpec {
  info: { name: string; title: string; version: string };
  instructions: string;
  tools: Tool[];
  resources: Resource[];
}

export type Handle = (message: unknown) => Promise<unknown>;

class RpcError extends Error {
  code: number;
  data: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);

const failure = (id: unknown, code: number, message: string, data?: unknown) => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: { code, message, ...(data === undefined ? {} : { data }) },
});

export function createHandler(spec: ServerSpec): Handle {
  const methods: Record<string, (params: Json) => unknown> = {
    initialize: ({ protocolVersion }) => ({
      protocolVersion: PROTOCOL_VERSIONS.includes(protocolVersion as string) ? protocolVersion : PROTOCOL_VERSIONS[0],
      capabilities: { tools: {}, resources: {} },
      serverInfo: spec.info,
      instructions: spec.instructions,
    }),
    ping: () => ({}),
    'tools/list': () => ({ tools: spec.tools.map(({ run: _run, ...tool }) => tool) }),
    'tools/call': async ({ name, arguments: input }) => {
      const tool = spec.tools.find((candidate) => candidate.name === name);
      if (!tool) throw new RpcError(-32602, `Unknown tool: ${String(name)}`);
      try {
        const { text, data } = await tool.run(isRecord(input) ? input : {});
        return { content: [{ type: 'text', text }], ...(data ? { _meta: { [DATA_KEY]: data } } : {}) };
      } catch (error) {
        return { content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true };
      }
    },
    'resources/list': () => ({ resources: spec.resources.map(({ read: _read, ...resource }) => resource) }),
    'resources/templates/list': () => ({ resourceTemplates: [] }),
    'resources/read': ({ uri }) => {
      const resource = spec.resources.find((candidate) => candidate.uri === uri);
      if (!resource) throw new RpcError(-32002, `Resource not found: ${String(uri)}`, { uri });
      return { contents: [{ uri: resource.uri, mimeType: resource.mimeType, ...resource.read() }] };
    },
  };

  const answer = async (message: unknown): Promise<Json | null> => {
    if (!isRecord(message) || message.jsonrpc !== '2.0') return failure(null, -32600, 'Invalid Request');
    const { id, method, params } = message;
    if (typeof method !== 'string' || id === undefined || id === null) return null;
    const run = methods[method];
    if (!run) return failure(id, -32601, `Method not found: ${method}`);
    try {
      return { jsonrpc: '2.0', id, result: await run(isRecord(params) ? params : {}) };
    } catch (error) {
      if (error instanceof RpcError) return failure(id, error.code, error.message, error.data);
      return failure(id, -32603, error instanceof Error ? error.message : 'Internal error');
    }
  };

  return async (message) => {
    if (!Array.isArray(message)) return answer(message);
    const replies: Json[] = [];
    for (const item of message) {
      const reply = await answer(item);
      if (reply) replies.push(reply);
    }
    return replies.length > 0 ? replies : null;
  };
}

export function serveStdio(handle: Handle): void {
  const send = (reply: unknown) => process.stdout.write(`${JSON.stringify(reply)}\n`);
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      send(failure(null, -32700, 'Parse error'));
      return;
    }
    void handle(message).then((reply) => reply && send(reply));
  });
}

const localOrigin = (origin: string): boolean => {
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
};

const readBody = async (request: IncomingMessage): Promise<string | null> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > BODY_LIMIT) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

export function serveHttp(handle: Handle, port: number, onListening: (url: string) => void): void {
  const server = createServer(async (request, response) => {
    const { origin } = request.headers;
    const cors = origin && localOrigin(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const send = (status: number, body?: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, {
        ...cors,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const refuse = (status: number, message: string, headers?: Record<string, string>) =>
      send(status, failure(null, -32000, message), headers);

    try {
      if (origin && !localOrigin(origin)) return refuse(403, 'Forbidden: origin not allowed');
      if (new URL(request.url ?? '/', 'http://localhost').pathname !== ENDPOINT) return refuse(404, 'Not Found');
      if (request.method === 'OPTIONS') {
        return send(204, undefined, {
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': request.headers['access-control-request-headers'] ?? 'content-type',
          'Access-Control-Max-Age': '86400',
        });
      }
      if (request.method !== 'POST') return refuse(405, 'Method Not Allowed', { Allow: 'POST' });
      const version = request.headers['mcp-protocol-version'];
      if (version !== undefined && !PROTOCOL_VERSIONS.includes(String(version))) {
        return refuse(400, `Bad Request: unsupported protocol version (supported: ${PROTOCOL_VERSIONS.join(', ')})`);
      }
      const body = await readBody(request);
      if (body === null) return refuse(413, 'Payload Too Large', { Connection: 'close' });
      let message: unknown;
      try {
        message = JSON.parse(body);
      } catch {
        return send(400, failure(null, -32700, 'Parse error'));
      }
      const reply = await handle(message);
      return reply ? send(200, reply) : send(202);
    } catch (error) {
      if (!response.headersSent) refuse(500, error instanceof Error ? error.message : 'Internal error');
    }
  });
  server.listen(port, '127.0.0.1', () => onListening(`http://127.0.0.1:${(server.address() as AddressInfo).port}${ENDPOINT}`));
}
