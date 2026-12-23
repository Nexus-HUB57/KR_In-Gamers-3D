#!/usr/bin/env node
// forge-validate-mcp — servidor MCP da Studio (stdio, JSON-RPC 2.0 newline-delimited)
// Convenções (regras 09-17), orçamento G100 e execução das skills nativas.
import { runStdio } from '../src/mcp/server.mjs';
import { createValidateServer } from '../src/mcp/servers.mjs';

runStdio(createValidateServer(), { ctx: { cwd: process.cwd() } }).catch((err) => {
  console.error(`forge-validate-mcp: ${err.message ?? err}`);
  process.exit(1);
});
