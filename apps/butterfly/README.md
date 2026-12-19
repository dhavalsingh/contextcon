# Butterfly

Butterfly finds the assumptions behind decisions that people and their coding agents make, keeps checking whether they still hold, and tells the decision's owner when they don't. This folder is a hackathon demo. Each scenario in `story/` is a transcript with decisions in it, a simulated world, and six events you click through. Butterfly's own scenario has one decision, D1 "Use Claude Opus for Butterfly's proactive agent". Driftwatch has several, which the extractor finds on the first click. The full plan is in [docs/butterfly.md](../../docs/butterfly.md).

![Butterfly after the Ramp to 20% click](../../docs/butterfly-screens/ramp-20-real-server.png)

## Run it

From the repo root, with `OPENAI_API_KEY` and `CRUSTDATA_API_KEY` in `.env`:

```sh
cd apps/butterfly
npm ci
npm run dev        # builds the UI and serves http://127.0.0.1:3100
```

Set `PORT` to serve on another port.

Click the next step on the timeline. **Replay** (the default) plays the committed run from `recordings/<scenario>/`, makes no API calls and can't fail on stage. **Live** runs the agents for real, takes about a minute per click and overwrites that click's recording if every agent finished. Reset starts over.

- **Act** changes a decision, from one of a notification's next steps or a typed sentence. An action agent turns it into a new decision title and a patch to the world, then the decision's routines and its decision agent run once. After a change, every click runs live and leaves the recordings alone. Before each scripted event, a world agent fits the event to the changes so far, for example lower spend after a switch to a cheaper model.
- A notification with urgency `none` was held back. Its message says why it was not sent.
- **Add assumption** turns one sentence into a new assumption and checks it right away. Added assumptions are only checked again on live clicks.
- **Real session** runs the extractor on our own coding session. **Run checks** then runs every assumption's routine once against the real world (live Crustdata search, public pages, and this repo's files and commits), followed by each decision's agent. Each card shows when its routine is due next. Make the file first, as it isn't in the repo: `node server/real-session.mjs <session.jsonl>` writes a key-redacted copy to `.local/real-session.md`. Redaction is best-effort, so read the file before you demo it.
- `npm test` checks replay and the routine schedule without API calls. `npx vite` with `?mock` runs the UI from the recordings without the server. Scenarios without recordings yet, such as Driftwatch, play the hand-written streams in `src/dev-fixtures/<scenario>/`. Next steps and "Change this decision" work there too: one action per scenario is hand-written, and any other is made up from the decision's latest checks.

## How it works

| Part | File |
|---|---|
| The extractor, assumption routines and decision agent, on Pi Agent Core with GPT-6.2 Sol | [server/agents.mjs](server/agents.mjs) |
| Each click: apply the event, run the routines that are due, then the decision agent, then record | [server/engine.mjs](server/engine.mjs) |
| The simulated world and its tools, plus real Crustdata web search | [server/world.mjs](server/world.mjs) |
| The tool schemas and stream format shared with the UI | [contract.mjs](contract.mjs) |
| The scenarios: transcript, starting world, six events, and for Butterfly the assumptions | [story/](story/) |
| The UI and its one reducer | [src/](src/) |

To add a scenario, add a folder to `story/` with `scenario.json`, `transcript.md`, `world.json` and `events.json`, then run its six clicks live once to record them. Patches may only `set` or `append` at paths that already exist in `world.json`. Without `extraction.json`, the first click records the live extractor's result. To add an event, add a patch to that scenario's `events.json` and run the click live.
