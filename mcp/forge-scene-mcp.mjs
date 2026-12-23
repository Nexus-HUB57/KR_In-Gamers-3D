#!/usr/bin/env node
// forge-scene-mcp — servidor MCP da Studio (stdio, JSON-RPC 2.0 newline-delimited)
// O caminho nativo: blueprint → cena → GLB, empacotamento ORM, rig de luz.
import { runStdio } from '../src/mcp/server.mjs';
import { createSceneServer } from '../src/mcp/servers.mjs';

runStdio(createSceneServer(), { ctx: { cwd: process.cwd() } }).catch((err) => {
  console.error(`forge-scene-mcp: ${err.message ?? err}`);
  process.exit(1);
});
