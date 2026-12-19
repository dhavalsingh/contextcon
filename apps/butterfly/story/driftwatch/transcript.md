# Session: Driftwatch kickoff, 2027-02-01

Participants: Priya (staff engineer at Kestrel) and her coding agent. Later joined briefly by Sam (founder).

**Priya:** Morning. We've got two weeks to get Driftwatch in front of a couple of design partners. The pitch: it reads every PR, compares it against our architecture notes, and comments when something drifts. Can you sketch the pieces?

**Agent:** Sure. Four parts. A GitHub app that receives PR webhooks. A store of the team's architecture notes and past PRs, embedded so we can find relevant context. A reasoning step that compares the diff against that context. And a comment writer. The reasoning step is the expensive one, because diffs plus context get long.

**Priya:** Long context is exactly why I was thinking Gemini 3.1 Pro. We got the Google for Startups credits last month, so for now it's basically free. Can we just call it straight from AI Studio?

**Agent:** We can. An AI Studio key is the fastest path. Note that AI Studio keys are tied to a personal Google account and the free tier terms allow Google to use prompts to improve products. Vertex AI has the enterprise terms, but setup takes longer.

**Priya:** It's a prototype. My AI Studio key is fine for now, we'll sort out Vertex when it matters. Honestly with the credits we could run it on every PR and not think about it.

**Agent:** OK. I'll default to gemini-3.1-pro with your key from the environment. For the embeddings and context store, do you have a preference?

**Priya:** Let's use VectorHub's free tier, I've used it before and it's zero setup. We'll only have our own repos in there for now.

**Agent:** VectorHub free tier gives 2 GB and a shared cluster. Their free plan has no DPA. Fine for our own code.

**Priya:** Yep. Customers will connect their repos later, we'll deal with that then.

**Sam:** Quick drive-by. If design partners like it, I'd love to open the beta fast. Like, a few weeks. Don't over-engineer.

**Priya:** Noted. So no queue, no rate limiting for now. One worker on Fly, calls Gemini directly per PR.

**Agent:** One worker means PRs are processed one at a time. At a few PRs per hour that's fine. Gemini 3.1 Pro's default quota on a new project is 2,000 requests per minute, which is far above what we need right now.

**Priya:** Great. Also, I looked at Claude and GPT for this last week. They're good but without credits they'd be three times the price for us. Gemini is the best deal by a mile.

**Agent:** Understood. I'll write the eval harness so we can compare models later on the same PR set. Starting with the webhook handler.

**Priya:** Go.
