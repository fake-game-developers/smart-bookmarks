// Stands in for an installed agent. It reports how it was started, or misbehaves when asked to.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const input = readFileSync(0, 'utf8');
// Like OpenCode, it trusts PWD over the folder it really runs in.
const config = `${process.env.PWD}/.opencode/opencode.json`;
const report = {
  args: process.argv.slice(2),
  input,
  keys: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GITHUB_TOKEN'].filter((key) => key in process.env),
  config: existsSync(config) ? readFileSync(config, 'utf8') : null,
};

switch (process.env.FAKE_AGENT) {
  case 'signed-out':
    console.error('Not logged in');
    process.exit(1);
  case 'chatty':
    console.log('Here you go:\n```json\n{"title":"Hono"}\n```');
    break;
  case 'wrong':
    console.log('{"name":"Hono"}');
    break;
  case 'stuck':
    writeFileSync(process.env.FAKE_AGENT_PID, String(process.pid));
    setInterval(() => {}, 1000);
    break;
  default:
    console.log(JSON.stringify({ title: JSON.stringify(report) }));
}
