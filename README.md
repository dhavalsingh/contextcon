# ContextCon

An AI agent that searches the web, reads and writes files, and calls MCP tools. Use it from the terminal, from a browser chat, or through an HTTP API behind your own UI.

The agent is [Pi](https://pi.dev). It runs GPT-5.4 mini through your OpenAI key.

## What's in the repo

| Folder | What it is | Start it with |
|---|---|---|
| [agent](agent/) | Pi in the terminal and in [Pi Web UI](https://github.com/xing-shuyin/pi-web-ui), with web search, a time MCP and optional read-only Gmail. It has full file and shell access on your machine. | `npm run pi` or `npm run web-ui` |
| [apps/demo](apps/demo/) | A custom React chat and a small Node API that streams the agent's answers. The agent here can only search the web and check the time. Safe to share with a password. | `npm run dev` |
| [apps/butterfly](apps/butterfly/) | The hackathon project. Agents pull the assumptions out of a coding session, check them as a simulated company grows, and warn the decision's owner. Needs `CRUSTDATA_API_KEY` too. | `cd apps/butterfly && npm ci && npm run dev` |

New apps go in `apps/`, for example a Python backend in `apps/api/`. Each app keeps its own dependencies.

## Keys

| Key | Needed for | Where to get it |
|---|---|---|
| `OPENAI_API_KEY` | Everything. Chat and web search both use it. | [OpenAI API keys](https://platform.openai.com/api-keys) |
| `CRUSTDATA_API_KEY` | Butterfly's model-release check (web search) | [Crustdata](https://crustdata.com) |
| Google OAuth client | Only the optional Gmail MCP | See [agent/GMAIL.md](agent/GMAIL.md) |

Every chat and search bills the OpenAI account that owns the key.

## Run it

You need macOS or Linux, [Node.js](https://nodejs.org) 24 or newer and [uv](https://docs.astral.sh/uv/getting-started/installation/) (it runs the MCP servers).

```sh
git clone https://github.com/dhavalsingh/contextcon.git
cd contextcon
cp .env.example .env      # then add your OPENAI_API_KEY
npm run setup             # installs agent/ and apps/demo/
```

Then pick one:

```sh
npm run pi        # terminal agent
npm run web-ui    # Pi Web UI at http://127.0.0.1:8787
npm run dev       # custom chat at http://127.0.0.1:3000
```

The custom chat asks for a login. The username is `demo`. The password is generated on first start and saved in `apps/demo/.local/password`.

Or hand it to a coding agent:

```
Set up https://github.com/dhavalsingh/contextcon on this machine. Follow the "Run it" section of its README. Ask me for an OpenAI API key and put it in .env.
```

## Share the custom chat

With `npm run dev` running, run this in a second terminal:

```sh
npm run share
```

It prints a temporary `https://….trycloudflare.com` link to your local server. Keep your computer awake while people use it. Press Ctrl+C to close the link. The built-in installer downloads `cloudflared` for Apple Silicon Macs. On other machines, install [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) and run `cloudflared tunnel --url http://127.0.0.1:3000`.

Share only `apps/demo`. The Pi CLI and Pi Web UI can run shell commands as you.

## Call the agent from code

The demo API takes a message and optional history, and streams newline-delimited JSON. See [apps/demo/README.md](apps/demo/README.md#api).

```sh
curl -N -u demo:"$(cat apps/demo/.local/password)" \
  -H 'Content-Type: application/json' \
  -d '{"message":"What is new in MCP this week?"}' \
  http://127.0.0.1:3000/api/agent
```

The terminal agent also runs one-off prompts: `./agent/pi --no-session -p "Research the latest developments in MCP"`. Add `--mode json` for tool events.
