import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const origin = "http://127.0.0.1:3000";
const dir = join(import.meta.dirname, ".bin");
const binary = join(dir, "cloudflared");
const version = "2026.12.2";
const sha256 = file => createHash("sha256").update(readFileSync(file)).digest("hex");

function install() {
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error("This demo installer targets Apple Silicon Macs.");
  mkdirSync(dir, { recursive: true });
  if (!existsSync(binary)) {
    const tmp = mkdtempSync(join(dir, "install-"));
    try {
      const url = `https://github.com/cloudflare/cloudflared/releases/download/${version}/cloudflared-darwin-arm64.tgz`;
      const archive = join(tmp, "cloudflared.tgz");
      execFileSync("/usr/bin/curl", ["-fsSL", "--max-time", "90", "--retry", "2", url, "-o", archive]);
      if (sha256(archive) !== "9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3")
        throw new Error("Cloudflare release checksum mismatch.");
      execFileSync("/usr/bin/tar", ["-xzf", archive, "-C", tmp, "cloudflared"]);
      renameSync(join(tmp, "cloudflared"), binary);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  if (sha256(binary) !== "fc141a98e7ea45a691b9c5b72fde614b1e5f17bf4ae3e499084a8da6d6595082")
    throw new Error("Unexpected cloudflared binary. Remove demo/.bin/cloudflared to reinstall.");
}

async function checkDemo() {
  const password = readFileSync(join(import.meta.dirname, ".local/password"), "utf8").trim();
  if (!password) throw new Error("Empty demo password.");
  const health = headers => fetch(origin + "/api/health", {
    headers, redirect: "error", signal: AbortSignal.timeout(4000),
  });
  const probe = await health({});
  await probe.body?.cancel();
  if (probe.status !== 401) throw new Error("The demo must require a password.");
  const auth = Buffer.from("demo:" + password).toString("base64");
  const response = await health({ Authorization: "Basic " + auth });
  if (response.status !== 200 || (await response.json()).service !== "contextcon-demo")
    throw new Error("The authenticated demo check failed.");
}

function share() {
  const tunnel = spawn(binary, ["tunnel", "--no-autoupdate", "--url", origin], {
    env: { HOME: dir, PATH: "/usr/bin:/bin", TUNNEL_TRANSPORT_PROTOCOL: "http2" },
    stdio: "inherit",
  });
  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    tunnel.kill("SIGTERM");
    setTimeout(() => tunnel.kill("SIGKILL"), 5000).unref();
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
  // Avoid leaving the public URL pointing at another app after dev stops.
  const timer = setInterval(async () => {
    try {
      await checkDemo();
    } catch {
      console.error("Demo health check failed. Closing the tunnel.");
      process.exitCode = 1;
      stop();
    }
  }, 10000);
  tunnel.once("error", () => {
    console.error("Could not start cloudflared.");
    clearInterval(timer);
    process.exitCode = 1;
  });
  tunnel.once("exit", code => {
    clearInterval(timer);
    if (!stopping) process.exitCode = code ?? 1;
  });
}

install();
if (process.argv.includes("--install-only")) {
  execFileSync(binary, ["--version"], { stdio: "inherit" });
} else {
  try {
    await checkDemo();
    if (!process.argv.includes("--check-only")) share();
  } catch {
    console.error("Cannot verify the password-protected demo on port 3000. Start npm run dev first.");
    process.exitCode = 1;
  }
}
