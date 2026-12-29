# Smart Bookmarks

Save links to GitHub repos, YouTube videos and any other page. An AI writes a short description of each one, so you can see what it is without opening it. AI agents such as Claude Code search your links on their own, and suggest a saved repo when it could help with what you're building.

## Run it

You need Docker and an API key for [Claude](https://platform.claude.com/settings/keys). You can also [use an agent on your computer](#use-a-local-agent) instead of a key.

1. In a new folder, download two files. In Windows PowerShell, write `curl.exe` instead of `curl`.

   ```sh
   curl -o compose.yaml https://raw.githubusercontent.com/fake-game-developers/smart-bookmarks/master/compose.yaml
   curl -o .env https://raw.githubusercontent.com/fake-game-developers/smart-bookmarks/master/.env.example
   ```

2. Open `.env` and add your key after `ANTHROPIC_API_KEY=`.
3. Start the app:

   ```sh
   docker compose up -d
   ```

4. Open http://localhost:8420, paste a link and save it.
5. [Connect your AI agents](#connect-your-ai-agents), so they can suggest what you saved.

The image runs on 64-bit Intel, AMD and ARM computers, including Apple silicon and Raspberry Pi.

## Update

```sh
docker compose pull
docker compose up -d
```

[Releases](https://github.com/fake-game-developers/smart-bookmarks/releases) lists what changed. To stay on one version, set `SMART_BOOKMARKS_VERSION` in `.env`.

Links live in the `smart-bookmarks_data` Docker volume, so restarts and updates keep them, and the database is upgraded on start. `docker compose down -v` deletes them.

## Categories

Every link can have one category, such as "Development". Type it when you save a link, or click it on a saved link to change it. A category exists as long as a link uses it, and the bar above the links shows one category at a time.

## Settings

Settings go in `.env`, and [.env.example](.env.example) explains each one. Run `docker compose up -d` after a change.

- **AI provider:** Claude by default. For ChatGPT, set `AI_PROVIDER=chatgpt` and `OPENAI_API_KEY`. For an agent on your computer, see [below](#use-a-local-agent).
- **Model:** the providers' strongest general models by default. Set `CLAUDE_MODEL` or `OPENAI_MODEL` to use a cheaper one.
- **GitHub token:** only needed for private repos, or to save many repos at once.
- **Address and port:** `BIND_ADDRESS` and `HOST_PORT`.

**There is no sign-in.** Anyone who can reach the app can read and add links, so keep it on your own computer or a private network you trust.

Without an AI the app still works, but links have no descriptions, and agents can't find them. They get their descriptions once you set one up and restart.

To fill the library with a script, send each link to `POST /api/links` as JSON, such as `{"url": "https://github.com/owner/repo", "category": "Development"}`. You can add a `title` and `description` you already have. Agents can then find the link right away, and the AI replaces them later.

## Use a local agent

An AI agent on your computer can write the descriptions and run the search, with its own sign-in and no API key. Set one of these in `.env`:

| `AI_PROVIDER` | Agent | Sign in first with |
| --- | --- | --- |
| `claude-code` | [Claude Code](https://code.claude.com/docs) | `claude auth login` |
| `codex` | [Codex CLI](https://developers.openai.com/codex) | `codex login` |
| `opencode` | [OpenCode](https://opencode.ai) | `opencode auth login` |
| `custom` | The command in `AI_COMMAND` | |

The Docker image doesn't contain these agents, so run the app directly, with Git and Node.js 26 or newer. Its `.env` goes in the folder that this creates.

```sh
git clone https://github.com/fake-game-developers/smart-bookmarks.git
cd smart-bookmarks
npm ci --omit=dev
npm start           # http://localhost:8420, with its data in ./data
```

This library is separate from the one in Docker, and both use port 8420, so run one of them at a time.

**Check your plan's terms first.** Using an agent this way counts towards your subscription's limits, and it's up to you whether your plan allows it. Anthropic [recommends API keys for apps](https://code.claude.com/docs/en/legal-and-compliance), and OpenAI [recommends them for automation](https://developers.openai.com/codex/auth). Never let other people use the app through your subscription.

**Agents run without tools.** Pages you save could contain hidden instructions, so the app starts Claude Code, Codex and OpenCode without the ability to run commands, change files or browse. They don't get the API keys or the GitHub token from `.env` either.

**Custom commands.** The command gets the prompt on stdin and must print the answer, for example `AI_COMMAND=ollama run <model>`. The app can't switch off the tools of an agent it doesn't know, so do that in the command itself.

## Connect your AI agents

The app is also an MCP server, at http://localhost:8420/mcp. Connect each agent once, for all your projects.

**Claude Code**

```sh
claude mcp add --scope user --transport http smart-bookmarks http://localhost:8420/mcp
```

**OpenCode**, in `~/.config/opencode/opencode.json`

```json
{
  "mcp": {
    "smart-bookmarks": { "type": "remote", "url": "http://localhost:8420/mcp", "enabled": true }
  }
}
```

**Any other agent:** add an MCP server of the type "HTTP" or "streamable HTTP" with the same address.

The server tells each agent when to search and how to suggest a link, so there is nothing else to set up. If an agent doesn't search on its own, paste [agent-instructions.md](agent-instructions.md) into its global instructions file, such as `CLAUDE.md` or `AGENTS.md`.

### Agents tried

Each agent got ordinary requests that never mentioned bookmarks: start a new project, add a feature, continue an existing project in a new conversation, and one request that no saved link fits.

| Agent | Suggests a fitting repo | Stays quiet otherwise | Extra setup |
| --- | --- | --- | --- |
| Claude Code 2.1.358 | Yes | Yes | None |
| OpenCode 2.1.4 (Big Pickle) | Yes | Yes | None |

## Development

You need Node.js 26 or newer. It runs the TypeScript files directly, so there is no build step.

```sh
npm install
npm run dev         # http://localhost:8420, with its data in ./data
npm test
npm run typecheck
```

It reads `.env` too. Set `PORT` to use another port than Docker.

To try the Docker image with your changes, build it, set `SMART_BOOKMARKS_VERSION=dev` in `.env` and start it:

```sh
docker build -t ghcr.io/fake-game-developers/smart-bookmarks:dev .
docker compose up -d
```

Every push to `master` runs the tests, then publishes a release and its Docker image. The [Conventional Commits](https://www.conventionalcommits.org) since the last release decide its version: `fix` raises the last number, `feat` the middle one, and a breaking change the first.

## License

[MIT with Attribution](LICENSE). If you share the app or something based on it, credit Arman Ossi Loko and Fake Game Developers.
