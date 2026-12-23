// Forge3D Studio · núcleo MCP (Model Context Protocol sobre stdio, JSON-RPC 2.0)
//
// Espelha o protocolo já provado no W1 (apps/zforge_node/src/mcp/server.js):
// newline-delimited, initialize → tools/list → tools/call, resources e
// prompts. A Studio adiciona os 3 servidores planejados no README para a R4
// (forge-asset-mcp, forge-scene-mcp, forge-validate-mcp) sobre o núcleo
// genérico daqui — sem dependências, sem rede (a regra "fetch proibido"
// do grafo agêntico vale para o caminho crítico inteiro da Studio).

export const PROTOCOL_VERSION = '2024-11-05';

/** Cria um servidor MCP puro/testável: handleMessage(msg, ctx) é injeção de contexto. */
export function createMcpServer({ name, version, tools, resources = [], prompts = [], resourcesRead = {}, callTool }) {
  if (!name || !version) throw new TypeError('createMcpServer precisa de name e version');
  if (!Array.isArray(tools) || tools.length === 0) throw new TypeError('createMcpServer precisa de tools');

  const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });
  const toolError = (msg) => ({ content: [{ type: 'text', text: JSON.stringify({ error: String(msg) }) }], isError: true });

  async function handleMessage(msg, ctx) {
    if (!msg || typeof msg !== 'object') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'requisição inválida' } };
    }
    const { method, id, params = {} } = msg;
    const reply = (result) => (id === undefined || id === null ? null : { jsonrpc: '2.0', id, result });
    const fail = (code, message) => (id === undefined || id === null ? null : { jsonrpc: '2.0', id, error: { code, message } });

    switch (method) {
      case 'initialize':
        return reply({
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {}, resources: {}, prompts: {} },
          serverInfo: { name, version },
        });
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools });
      case 'tools/call': {
        try {
          const r = await callTool(params.name, params.arguments ?? {}, ctx);
          // tool sem content (retorno cru ou vazio) é envolvido no ok() padrão
          if (r && r.content) return reply(r);
          const payload = r && Object.keys(r).length > 0 ? r : { ok: true };
          return reply(ok(payload));
        } catch (err) {
          return reply(toolError(err.message ?? err));
        }
      }
      case 'resources/list':
        return reply({ resources });
      case 'resources/read': {
        const uri = String(params.uri ?? '');
        const read = resourcesRead[uri];
        if (!read) return fail(-32602, `recurso desconhecido: ${uri}`);
        return reply({ contents: [{ uri, mimeType: read.mimeType, text: typeof read.text === 'function' ? read.text(ctx) : read.text }] });
      }
      case 'prompts/list':
        return reply({ prompts });
      case 'prompts/get': {
        const p = prompts.find((x) => x.name === params.name);
        if (!p) return fail(-32602, `prompt desconhecido: ${params.name}`);
        return reply({ messages: [{ role: 'user', content: { type: 'text', text: p.text ?? p.description } }] });
      }
      default:
        return fail(-32601, `método desconhecido: ${method}`);
    }
  }
  return { name, version, tools, handleMessage };
}

/** Loop stdio (newline-delimited JSON): usada pelos binários em mcp/. */
export async function runStdio(server, { input = process.stdin, output = process.stdout, ctx } = {}) {
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input, terminal: false });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } })}\n`);
      continue;
    }
    const reply = await server.handleMessage(msg, ctx);
    if (reply) output.write(`${JSON.stringify(reply)}\n`);
  }
}
