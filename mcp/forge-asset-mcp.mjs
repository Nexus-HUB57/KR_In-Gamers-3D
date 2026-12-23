#!/usr/bin/env node
// forge-asset-mcp — servidor MCP da Studio (stdio, JSON-RPC 2.0 newline-delimited)
// Inventário e inspeção de assets: fontes CC0-first, GLBs, auditoria G100.
import { runStdio } from '../src/mcp/server.mjs';
import { createAssetServer } from '../src/mcp/servers.mjs';

runStdio(createAssetServer(), { ctx: { cwd: process.cwd() } }).catch((err) => {
  console.error(`forge-asset-mcp: ${err.message ?? err}`);
  process.exit(1);
});
