# Agent

Pi with this repo's profile in [profile/](profile/): GPT-5.4 mini, a `web_search` tool and the MCP servers in [profile/mcp.json](profile/mcp.json). The launchers load the repo's `.env`, so set `OPENAI_API_KEY` there first.

Pi starts in [workspace/](workspace/), and files it writes land there. It still has your full file and shell permissions, so only run trusted prompts.

## Terminal

```sh
./pi
```

Try "Search the web for three AI hackathon ideas, summarize them with sources, and save them to ideas.md."

- `/model` switches models. `web_search` always uses GPT-5.4 mini.
- `/mcp` lists, enables and disables MCP servers. Time is on. Gmail is off until you [connect it](GMAIL.md).
- Add a server with `./pi mcp add NAME --url URL` or `./pi mcp add NAME -- COMMAND ARG`, then `/reload`.

## Browser

```sh
./web
```

Open http://127.0.0.1:8787. It listens only on this machine and uses the same profile and workspace as the terminal.

Pi Web UI lists MCP servers but does not always pass their tools to chat. [profile/extensions/web-time.ts](profile/extensions/web-time.ts) adds a `world_time` tool that calls the time MCP directly. Test other MCPs in the terminal first.

## Extensions

[profile/extensions/](profile/extensions/) holds Pi extensions written in TypeScript. Pi loads them on start. Add a file there to give the agent a new tool.
