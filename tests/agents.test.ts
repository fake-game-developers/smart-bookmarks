import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { localAgent } from '../src/agents.ts';
import { AiError, createAi } from '../src/ai.ts';

const schema = z.object({ title: z.string() });
const request = { schema, system: 'Rules', context: 'Library "é" & %PATH% $HOME', prompt: 'Question' };
const fakeAgent = fileURLToPath(new URL('fake-agent.js', import.meta.url));
const command = `"${process.execPath}" "${fakeAgent}"`;

function temporaryFolder(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'smart-bookmarks-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** The environment of a computer where the fake agent is installed under this name. */
function withInstalled(t: TestContext, name: string, more: NodeJS.ProcessEnv) {
  const folder = temporaryFolder(t);
  writeFileSync(join(folder, `${name}.cmd`), `@${command} %*\r\n`);
  writeFileSync(join(folder, name), `#!/bin/sh\nexec ${command} "$@"\n`);
  chmodSync(join(folder, name), 0o755);
  const { PATH, Path, ...env } = process.env;
  return { ...env, PATH: folder + delimiter + (PATH ?? Path), ...more };
}

async function startedWith(env: NodeJS.ProcessEnv) {
  const { title } = await createAi(env)!.generate(request);
  return JSON.parse(title) as { args: string[]; input: string; keys: string[]; config: string | null };
}

const keys = { ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'b', GITHUB_TOKEN: 'c' };

test('Claude Code gets the whole prompt on stdin, no tools and none of the keys', async (t) => {
  const env = withInstalled(t, 'claude', { AI_PROVIDER: 'claude-code', CLAUDE_MODEL: 'opus', ...keys });
  const { args, input, keys: seen } = await startedWith(env);
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--setting-sources') + 1], '');
  assert.ok(args.includes('--strict-mcp-config'));
  assert.equal(args[args.indexOf('--model') + 1], 'opus');
  for (const part of [request.system, request.context, request.prompt, '"title"']) assert.ok(input.includes(part));
  assert.deepEqual(seen, []);
});

test('Codex runs read-only, without commands, web search or the model unless one is set', async (t) => {
  const { args } = await startedWith(withInstalled(t, 'codex', { AI_PROVIDER: 'codex' }));
  assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
  assert.equal(args[args.indexOf('--web-search') + 1], 'disabled');
  assert.ok(args.includes('shell_tool') && args.includes('unified_exec'));
  assert.ok(!args.includes('--model'));
});

test('OpenCode is denied every permission', async (t) => {
  const { config } = await startedWith(withInstalled(t, 'opencode', { AI_PROVIDER: 'opencode' }));
  assert.deepEqual(JSON.parse(config!), { permissions: [{ action: '*', resource: '*', effect: 'deny' }] });
});

test('a custom command works, also when it wraps the JSON in text', async () => {
  const env = { ...process.env, AI_PROVIDER: 'custom', AI_COMMAND: command, FAKE_AGENT: 'chatty' };
  assert.deepEqual(await createAi(env)!.generate(request), { title: 'Hono' });
  assert.throws(() => createAi({ AI_PROVIDER: 'custom' }), /AI_COMMAND/);
});

test('failures become readable errors that keep the details for the log', async () => {
  const agent = (mode: string, line = command) => localAgent({ name: 'Fake', command: line }, { ...process.env, FAKE_AGENT: mode });
  await assert.rejects(agent('signed-out').generate(request), (error: AiError) => {
    assert.ok(error instanceof AiError);
    assert.match(error.message, /installed and signed in/);
    assert.match(String(error.cause), /Not logged in/);
    return true;
  });
  await assert.rejects(agent('wrong').generate(request), /Fake gave no usable answer/);
  await assert.rejects(agent('', 'no-such-agent').generate(request), /installed and signed in/);
});

test('an agent that hangs is stopped', async (t) => {
  const pidFile = join(temporaryFolder(t), 'pid');
  const env = { ...process.env, FAKE_AGENT: 'stuck', FAKE_AGENT_PID: pidFile };
  await assert.rejects(localAgent({ name: 'Fake', command }, env, 1500).generate(request), /took too long/);
  await wait(200);
  assert.throws(() => process.kill(Number(readFileSync(pidFile, 'utf8')), 0), { code: 'ESRCH' });
});
