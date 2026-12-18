// Pi runs this to get the OpenAI key. The launchers load it from the repo's .env.
const key = process.env.OPENAI_API_KEY;
if (!key) {
  console.error("OPENAI_API_KEY is missing. Copy .env.example to .env at the repo root and add your key.");
  process.exit(1);
}
process.stdout.write(key);
