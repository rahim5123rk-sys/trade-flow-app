import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMcpConfig,
  buildVerifyCommand,
  MCP_PACKAGE,
  MCP_SERVER_NAME,
} from '../src/utils/mcpConfig';

/**
 * The block an engineer pastes to connect an assistant.
 *
 * It contains a live credential and a single wrong character stops it working,
 * with no useful error — the assistant simply fails to start. So the shape is
 * asserted rather than eyeballed.
 */
const KEY = 'gp_live_Ab3-_xyz789';

test('the config parses as JSON', () => {
  // Pasted into a config file, so it has to actually be valid.
  assert.doesNotThrow(() => JSON.parse(buildMcpConfig(KEY)));
});

test('it is a complete mcpServers block', () => {
  // An empty config file needs the wrapper; merging into an existing one is
  // obvious from it either way.
  const parsed = JSON.parse(buildMcpConfig(KEY));
  assert.ok(parsed.mcpServers, 'missing the mcpServers wrapper');
  assert.ok(parsed.mcpServers[MCP_SERVER_NAME], `missing the ${MCP_SERVER_NAME} server`);
});

test('the key goes in the environment, not the command line', () => {
  // A command line lands in shell history and in process listings. An
  // engineer should not have to know that in order to be safe.
  const server = JSON.parse(buildMcpConfig(KEY)).mcpServers[MCP_SERVER_NAME];
  assert.equal(server.env.GASPILOT_API_KEY, KEY);
  assert.ok(!JSON.stringify(server.args).includes(KEY), 'the key leaked into args');
  assert.ok(!server.command.includes(KEY));
});

test('it runs the published package without a global install', () => {
  const server = JSON.parse(buildMcpConfig(KEY)).mcpServers[MCP_SERVER_NAME];
  assert.equal(server.command, 'npx');
  assert.deepEqual(server.args, ['-y', MCP_PACKAGE]);
});

test('a key with base64url characters survives the round trip', () => {
  // Keys are base64url, so they contain - and _ and must not be escaped.
  for (const key of ['gp_live_a-b_c', 'gp_live_---___', 'gp_live_' + 'Z'.repeat(43)]) {
    const parsed = JSON.parse(buildMcpConfig(key));
    assert.equal(parsed.mcpServers[MCP_SERVER_NAME].env.GASPILOT_API_KEY, key);
  }
});

test('the config is indented, because a person reads it', () => {
  assert.match(buildMcpConfig(KEY), /\n {2}"mcpServers"/);
});

test('the verify command quotes the key', () => {
  // Single quotes so a shell cannot interpret anything in a pasted key.
  const cmd = buildVerifyCommand(KEY, 'https://example.test/api');
  assert.ok(cmd.includes(`'Authorization: Bearer ${KEY}'`));
  assert.ok(cmd.includes("'https://example.test/api/me'"));
});
