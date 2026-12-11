// The setup block an engineer pastes to connect an assistant.
//
// Pure, and separate from the screen, because the thing being generated
// contains a live credential and its exact shape decides whether the paste
// works. Both are worth asserting rather than eyeballing.
//
// The format is the MCP server config shared by Claude Desktop, Claude Code
// and Cursor: a named server, a command to run it, and the key in the
// environment rather than on the command line — a command line ends up in
// shell history and in process listings, and an engineer should not have to
// know that to be safe.

export const MCP_PACKAGE = 'gaspilot-mcp';
export const MCP_SERVER_NAME = 'gaspilot';

/**
 * The whole config object, as formatted JSON.
 *
 * Returned as a complete `mcpServers` block rather than just the inner entry,
 * because that is what an empty config file needs and merging into an existing
 * one is obvious from it. Two-space indentation, which is what every editor
 * showing this file will use.
 */
export function buildMcpConfig(apiKey: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        [MCP_SERVER_NAME]: {
          command: 'npx',
          args: ['-y', MCP_PACKAGE],
          env: {GASPILOT_API_KEY: apiKey},
        },
      },
    },
    null,
    2,
  );
}

/**
 * Where that block goes, in one sentence per app.
 *
 * Deliberately short. The screen has room for three lines, and an engineer who
 * needs more than this is better served by the website's setup page than by a
 * wall of text on a phone.
 */
export function describeKeyUse(): string {
  return 'Copy the block below into your assistant’s MCP settings — in Claude Desktop that is Settings → Developer → Edit Config. Your key is already in it.';
}

/**
 * A shell command that proves the key works, for anyone who wants to check.
 *
 * Single-quoted so a pasted key cannot be mangled by the shell, and pointed at
 * /me because it is the one endpoint that reads nothing and changes nothing.
 */
export function buildVerifyCommand(apiKey: string, baseUrl: string): string {
  return `curl -s '${baseUrl}/me' -H 'Authorization: Bearer ${apiKey}'`;
}
