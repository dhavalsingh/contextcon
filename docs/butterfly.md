# Butterfly: plan

Butterfly watches the assumptions behind decisions that people and their coding agents make, and warns the right person when an assumption stops holding. It is a hackathon demo built on Pi, in this repo at `apps/butterfly/`.

## Who it is for

CTOs and engineering managers at small and mid-size, AI-first startups. Everyone there manages a few agents of their own. The agents make many small decisions, each resting on assumptions, and nobody writes those assumptions down. When an assumption changes, the decision quietly goes stale, and several stale assumptions together can cause much bigger trouble (cost, compliance, rate limits).

## The demo story

Crustdata is an AI-first company. A team inside it builds Butterfly for a hackathon. One human, H1, works with an HLD (high-level design) agent and makes this decision:

**D1. Use Claude Opus as the model for Butterfly's proactive agent.**

Butterfly reads that agent transcript and pulls out the assumptions behind D1:

| ID | Assumption | Routine cadence | Where the routine looks (simulated unless noted) |
|---|---|---|---|
| A1 | It's a POC, so cost doesn't matter | Daily | Feature flag rollout %, model spend |
| A2 | Opus is the smartest model at a fair price | Every 3 days | Crustdata web search (real), then our evals |
| A3 | We have a deal with Anthropic (20% off) | Monthly | Company inbox and Slack |
| A4 | Opus works well for this task | Weekly | Our eval results |
| A5 | OpenRouter keys are fine to use | Weekly | Vendor agreements and deploy config |

Then the demo moves the clock forward with buttons. Each click is one event:

| Click | Sim day | What happens in the world | What Butterfly should do |
|---|---|---|---|
| 1. Hackathon | 0 | H1 and the HLD agent make D1 | Extract D1 and A1 to A5. All green. |
| 2. Ship to 5% | 7 | Feature is productionized and rolled out to 5% of users behind a flag. Prod still uses OpenRouter keys. | A1 starts to drift (no longer a POC). A5 is critical: user data now goes through a vendor with no DPA or BAA. Urgent alert to H1. |
| 3. Ramp to 10% | 14 | Rollout 10%, spend 2x | A1 amber. Quiet update, no alert. |
| 4. New model | 18 | A new model, "GLM-9.5", launches claiming 100x cheaper and 10x smarter | A2's routine finds it, runs our evals: really 5x cheaper and about as good. Notify H1 with the eval numbers. |
| 5. Ramp to 20% | 21 | Rollout 20%, spend 4x, near the Anthropic rate limit | A1 red. The decision agent combines A1, A2 and A5 and says D1 needs revisiting, with options. |
| 6. Month end | 30 | Anthropic deal still on. A new OpenAI deal gives 40% off premium models | A3 changes. The routine runs evals on the OpenAI models that were too expensive before. Notify with the new comparison. |

The demo ends with D1 marked "needs revisit" and a clear history of why.

## How it works

Three kinds of Pi agents, all built with `@earendil-works/pi-agent-core` the same way as `apps/demo/agent.mjs`:

1. **Extractor.** Reads one agent transcript. Returns the decisions and the assumptions under each one. For each assumption it also writes the routine: the cadence and what change would matter. This is why A1 runs daily and A3 monthly. It runs live on click 1, but the graph uses a committed extraction with fixed IDs A1 to A5, so the later clicks always line up.
2. **Assumption routine.** One per assumption. On each click, every routine whose cadence came due since the last click runs once, in parallel. A3 stays asleep until day 30. The routine calls its tools and ends by calling `record_check` with a status (holding, drifting, at risk, broken), the evidence with links, and what changed since its last check. Checks are append-only, one after another per assumption, like commits in Git.
3. **Decision agent.** One per decision. It runs after the routines on each click. It reads the latest check from every assumption under it and ends by calling `notify` with who to tell, how urgently (none, note, alert, urgent), what to say and suggested next steps. It reasons about combinations: A1 drifting on its own is a quiet note, but A1 plus A5 is urgent.

The `record_check` and `notify` tool schemas are the contract between the agents, the server and the UI. The decision's colour comes from its latest notification.

Every agent prompt says it runs inside a simulation, gives the current sim date, and says the tools return the simulated world.

**Assumptions are data.** Each assumption is one record (statement, cadence, what to watch for). Every routine gets every tool, and the statement steers it. Adding one, such as "our rate limits match the rollout", is a new record and no new code. The UI has an "Add assumption" box that takes one sentence and runs a check right away, so the new node gets a colour.

**The simulated world.** One world object, and six events. Each event has a sim date and a patch to the world: rollout %, spend and rate limit headroom, inbox and Slack messages, vendor agreements and deploy config, eval results, model releases. Agent tools read from this object:

- `crustdata_web_search`: real Crustdata Web Search (`POST https://api.crustdata.com/web/search/live`). On sim day 18 the world adds the fictional GLM-9.5 launch to the results, because a real search will never return it.
- `get_rollout`, `get_spend` (with rate limit headroom), `search_inbox`, `search_slack`, `get_vendors` (agreements plus which provider keys prod uses): simulated stand-ins for PostHog, billing, Gmail, Slack and contracts.
- If Crustdata fails on stage, the tool falls back to a recorded response.
- `run_evals`: returns fixed eval scores from the world for the models being compared. Real evals are out of scope.

**Record and replay.** Each click streams NDJSON events to the UI. A live run saves that stream to one file per click. Replay sends the saved file back with its original timing, so the live show cannot fail. The same files are the fake stream the UI is built against. We can also record a screen capture and speed it up.

## The screen

One page, clean and minimal:

- **Graph** in the middle: the decision node, its assumption nodes around it, and the transcript it came from. Node colour shows status. A fixed radial layout in SVG, with no graph library.
- **Timeline** along the bottom: the six event buttons, the sim date, and a "run live" or "replay" switch.
- **Side panel** when you click a node: the statement, the check history as a list of commits with evidence and links, and the agent's current activity streaming in.
- **Notifications** to H1, as the decision agent wrote them, with urgency and suggested next steps.

## Build plan

Order matters only for step 1. After that, steps 2 and 3 run in parallel, each by its own subagent in its own folder.

1. **Contract** (me, first). The `record_check` and `notify` schemas and the NDJSON event list. The seeded HLD transcript where D1 happens, and its committed extraction. The world object and the six events as data. A hand-written stream for click 1, so the UI has something to render.
2. **Agents, world and server.** Tools over the world object, real Crustdata search with the GLM-9.5 injection and fallback, fixture eval scores. Extractor, routine and decision agents on Pi. The per-click run, recording and replay. A Hono API with NDJSON streaming, with limits sized for five parallel routines.
3. **UI.** React graph screen, timeline, side panel, notifications, add assumption. Built against the recorded streams.
4. **Join and rehearse** (me). Wire it together, run the six clicks live and record them, an elegance review, then the demo video.

Each step ships as its own small PR on the public repo.

## Out of scope

Real Gmail, Slack, PostHog or GitHub connections. More than one decision in the demo. Real model evals. A real scheduler: the sim clock only moves on clicks. Multiple users, logins, a public link or a hosted deployment.

## Privacy

The repo is public. Commit only the seeded transcript and fictional data. Real agent transcripts from our own sessions, keys, and anything copied from real mail or Slack stay in gitignored folders.
