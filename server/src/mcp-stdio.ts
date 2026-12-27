/**
 * stdio entry point for the Relapse Agent Guard MCP server.
 *
 * Agents (Claude Code, Cursor, Trae, Band and friends) spawn this and speak MCP
 * over stdin/stdout. It bridges to a Relapse deployment through the SDK, chosen
 * with RELAPSE_API_URL and either RELAPSE_API_SESSION or an email/password pair.
 */
import { runStdioMcpServer } from './mcp.js';

runStdioMcpServer().catch((err) => {
  console.error('[relapse-mcp] fatal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
