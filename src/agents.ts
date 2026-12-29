import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { type Ai, AiError } from './ai.ts';

/** An AI agent installed on this computer. It reads a prompt from stdin and prints its answer. */
export interface Agent {
  name: string;
  /** A shell command line. It never contains anything from a link or a search. */
  command: string;
  /** Files the agent needs in the empty folder it runs in. */
  files?: Record<string, string>;
}

/**
 * The prompts contain text from any website, which could try to give the agent orders. So every
 * agent here runs without tools: it can't run commands, change files or open other pages.
 */
export const agents = {
  'claude-code': (model?: string): Agent => ({
    name: 'Claude Code',
    command: [
      'claude -p --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands',
      '--no-session-persistence --effort low --system-prompt "Answer the request with JSON only."',
      option('--model', model),
    ].join(' '),
  }),
  codex: (model?: string): Agent => ({
    name: 'Codex',
    command: [
      'codex exec --sandbox read-only --disable shell_tool --disable unified_exec --no-subagents',
      '--web-search disabled --ignore-user-config --ignore-rules --skip-git-repo-check --ephemeral',
      '--effort low',
      option('--model', model),
      '-',
    ].join(' '),
  }),
  opencode: (model?: string): Agent => ({
    name: 'OpenCode',
    command: `opencode run --standalone --title "Smart Bookmarks" ${option('--model', model)}`,
    files: {
      '.opencode/opencode.json': JSON.stringify({
        permissions: [{ action: '*', resource: '*', effect: 'deny' }],
      }),
    },
  }),
};

function option(name: string, value?: string) {
  return value ? `${name} "${value}"` : '';
}

export function localAgent({ name, command, files = {} }: Agent, env: NodeJS.ProcessEnv, timeout = 120_000): Ai {
  // The agent uses its own sign-in. Claude Code, for one, would switch to a key it finds here.
  const { ANTHROPIC_API_KEY, OPENAI_API_KEY, GITHUB_TOKEN, ...agentEnv } = env;

  return {
    name,
    async generate({ schema, system, context, prompt }) {
      const folder = await mkdtemp(join(tmpdir(), 'smart-bookmarks-'));
      try {
        for (const [path, content] of Object.entries(files)) {
          await mkdir(dirname(join(folder, path)), { recursive: true });
          await writeFile(join(folder, path), content);
        }
        const shape = JSON.stringify(z.toJSONSchema(schema));
        const input = [
          system,
          context,
          prompt,
          `Answer with one JSON object that matches this JSON Schema, and nothing else:\n${shape}`,
        ];
        const output = await run(name, command, input.filter(Boolean).join('\n\n'), folder, agentEnv, timeout);
        const answer = schema.safeParse(findJson(output));
        if (!answer.success) throw new AiError(`${name} gave no usable answer.`, { cause: output.slice(-1000) });
        return answer.data;
      } finally {
        await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      }
    },
  };
}

function run(name: string, command: string, input: string, cwd: string, env: NodeJS.ProcessEnv, timeout: number) {
  return new Promise<string>((resolve, reject) => {
    // The shell also finds agents that npm installed as .cmd files on Windows.
    const child = spawn(command, {
      shell: true,
      cwd,
      // OpenCode looks for its settings in PWD, which would otherwise still be the app's own folder.
      env: { ...env, PWD: cwd },
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (text) => (output += text));
    child.stderr.setEncoding('utf8').on('data', (text) => (errors += text));

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stop(child.pid!);
    }, timeout);

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new AiError(`${name} couldn't be started.`, { cause: error }));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new AiError(`${name} took too long to answer.`));
      if (code === 0) return resolve(output);
      const details = `${output}\n${errors}`.trim().slice(-1000);
      reject(new AiError(`${name} couldn't answer. Check that it's installed and signed in.`, { cause: details }));
    });

    // An agent that fails early closes its input, and the exit code already tells what happened.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/** Stops the shell and the agent it started. */
function stop(pid: number) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
  else process.kill(-pid, 'SIGKILL');
}

/** Agents sometimes wrap the JSON in a code block or add a sentence around it. */
function findJson(text: string): unknown {
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    return undefined;
  }
}
