# Demo app

A React chat and a Node API around a Pi agent that can search the web and check the time. It has no file, shell or email access, so it is safe to share behind its password.

| File | What it does |
|---|---|
| [agent.mjs](agent.mjs) | The agent: model, system prompt and its two tools. Add tools here. |
| [server.mjs](server.mjs) | The API and password check. Serves the built UI from `dist/`. |
| [src/](src/) | The chat UI. |
| [share.mjs](share.mjs) | Opens a temporary public link with Cloudflare. |
| [smoke.mjs](smoke.mjs) | A live test of the running server. It makes real, billed OpenAI calls. |

## Run

```sh
npm run dev            # build the UI and start http://127.0.0.1:3000
npm run share          # in a second terminal, for a public link
npm test               # with the server running
npm run copy-password  # macOS: copy the password without printing it
```

The username is `demo`. The password is in `.local/password`. To change it, stop the server, delete that file and start again. After editing `src/`, run `npm run build` and refresh. Restart the server after changing `agent.mjs` or `server.mjs`.

The agent reads `OPENAI_API_KEY` from the environment or the repo's `.env`.

## API

`POST /api/agent` with HTTP Basic auth and `Content-Type: application/json`.

```json
{"message": "What time is it there?", "history": [{"role": "user", "content": "I'm visiting Tokyo."}]}
```

`history` is optional. Each entry has `role` (`user` or `assistant`) and `content`. The server uses the last ten.

The response is newline-delimited JSON, one event per line:

```json
{"type":"tool","name":"web_search","status":"start"}
{"type":"tool","name":"web_search","status":"end","isError":false}
{"type":"text","text":"Tokyo is "}
{"type":"done"}
```

Append `text` events as they arrive. Stop on `done` or `error`. Limits on message size, concurrent requests and requests per minute are in [server.mjs](server.mjs).
