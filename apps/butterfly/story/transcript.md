# Session: Butterfly HLD, 2026-12-19

Participants: H1 (engineer, Butterfly team at Crustdata) and the HLD agent (a coding agent helping with the high-level design).

**H1:** We're building Butterfly at the hackathon today. It reads our agents' transcripts, pulls out the assumptions behind each decision, and has a proactive agent that keeps checking whether those assumptions still hold. First question: which model runs the proactive agent?

**HLD agent:** The proactive agent has to read long transcripts, reason about what could invalidate an assumption, and decide when a change is worth interrupting someone. That favours a strong reasoning model. The main options are Claude Opus, GPT-6.1, or a cheaper open model such as GLM-9. Opus and GPT-6.1 are close on reasoning. Opus costs about $310 per 1,000 runs on our draft workload, GPT-6.1 about $280 at list price, and the open models much less but with weaker results on multi-step reasoning. What matters most to you?

**H1:** It's a POC, I don't care about cost right now. Opus is the smartest thing out there, so let's just use it.

**HLD agent:** That's reasonable for a demo. Two things to confirm. Will this stay internal, and do we have a commercial agreement for the provider?

**H1:** Internal for the hackathon. We have the Anthropic deal, so we get 20% off anyway. I'm fairly sure Opus will be good at this kind of reasoning.

**HLD agent:** Agreed on fit. How do you want to authenticate? The enterprise Anthropic account needs an admin to create a workspace key.

**H1:** I'll just use my OpenRouter key for now, it's quicker than getting the enterprise account set up.

**HLD agent:** OK. Decision recorded: the proactive agent uses Claude Opus, called through your OpenRouter key. I'll note that the key is a personal account, so it should be swapped before anything leaves the hackathon. Next, the storage for assumptions and their history...

**H1:** Let's keep it in JSON files for now. Move on.
