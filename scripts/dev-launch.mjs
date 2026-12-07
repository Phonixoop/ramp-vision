#!/usr/bin/env node
/**
 * `npm run dev`, with the env file chosen by `.env`'s `NODE_ENV`.
 *
 *   npm run dev                        # .env.<branch>.local, or .env.<branch>.prod
 *   npm run dev .env.staging -- --port 3999   # one specific file, no selector
 *
 * Port and lock conflicts are checked before Next starts, so the two failures
 * you actually hit here read as themselves instead of a bare stack trace:
 *
 *   - `.next/dev/lock` held  → "another next dev is already running for this
 *     project", with its URL and PID. Next 16 refuses a second dev server in the
 *     same directory *even on another port*, so the prompt offers only [k]ill.
 *   - port taken            → "port 3000 is already in use", with the owning
 *     process, and [k]ill / [f]allback.
 *
 * Non-interactive runs (CI, piped output) fail with the command that fixes it.
 * `PORT_PREFLIGHT=off|kill|fallback` picks the behaviour without a prompt.
 *
 * Selection, precedence and the `NODE_ENV` translation live in `env-file.mjs`
 * and are shared with `run-with-env.mjs` (`npm run build` / `npm start` /
 * `npm run db:push`). This file adds the dev-server plumbing: argument parsing
 * and Windows-safe shutdown.
 *
 * ## The precedence trap this exists to solve
 *
 * Next always loads `.env.local`, `.env`, `.env.development.local`, ... and lets
 * `.env.local` win over everything. So pointing a loader at `.env` is not enough
 * on its own — Next would still let `.env.local` override it.
 *
 * The fix is to seed `process.env` with the chosen file *before* Next starts.
 * Next's loader (`loadEnvConfig` → `processEnv`) only writes a key when it is
 * absent from `process.env`, so seeded values stick and win. Verified, not
 * assumed: see the probe in the commit description / verification notes.
 *
 * Note the seed must happen in *this* process rather than via `--env-file` on
 * the child: `next dev` forwards `execArgv` into `NODE_OPTIONS` for its worker,
 * and node rejects `--env-file` there, so the server never boots.
 *
 * ## Why not `VAR=x next dev` or `VAR=x node ...`
 *
 * That syntax is POSIX-only; on Windows npm runs through cmd.exe and it fails.
 * `spawn` with `stdio: "inherit"` keeps next dev's reload and Ctrl-C handling
 * without a shell.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { BASE_ENV_FILE, loadAppEnv, root } from "./env-file.mjs";
import { preflightDevLock, preflightPort, resolvePort } from "./port-preflight.mjs";

const require = createRequire(import.meta.url);

const RED = "\u001b[31m";
const YELLOW = "\u001b[33m";
const DIM = "\u001b[2m";
const BOLD = "\u001b[1m";
const RESET = "\u001b[0m";

/**
 * Arguments that belong to `next dev`, not to this launcher.
 *
 * `-p/--port` and similar take a value, so a following token must not be mistaken
 * for an env filename.
 */
const FLAGS_WITH_VALUES = new Set(["-p", "--port", "-H", "--hostname"]);

/**
 * Pick the env *pointer* file and the args to forward to the server.
 *
 *   1. first CLI argument, if it looks like an env file (starts with `.env`)
 *   2. `.env`, whose NODE_ENV picks `.env.<branch>.local` / `.env.<branch>.prod`
 *
 * `ENV_FILE` is deliberately not read here: docker-scripts exports it for
 * compose's `env_file:`, and inheriting that in a dev shell would silently
 * bypass the branch selector. Use the CLI argument to override.
 */
function resolveSelection(argv) {
  const [first] = argv;

  if (first !== undefined && first.startsWith(".env")) {
    return { file: first, rest: argv.slice(1) };
  }

  // `-p 3999` / `--port 3999`: keep the value with the flag.
  if (first !== undefined && FLAGS_WITH_VALUES.has(first)) {
    return { file: BASE_ENV_FILE, rest: argv };
  }

  if (first !== undefined && !first.startsWith("-")) {
    // A bare word that is not an existing file: almost always a typo for an env
    // filename. Treat it as the selection so it fails loudly instead of
    // silently defaulting.
    if (!existsSync(join(root, first))) {
      return { file: first, rest: argv.slice(1) };
    }
  }

  return { file: BASE_ENV_FILE, rest: argv };
}

function fail(message) {
  console.error(`\n  ${RED}error${RESET} ${message}\n`);
  process.exit(1);
}

const { file, rest } = resolveSelection(process.argv.slice(2));

/**
 * Seed `process.env` from the selected file, then start Next with a *plain* argv.
 *
 * `loadAppEnv` reads the pointer, resolves `.env.<branch>.<local|prod>`, and
 * removes the selector from `process.env` so Next keeps a standard NODE_ENV. The
 * selected file is authoritative over `.env.local` because Next's loader only
 * writes keys that are absent — see the section in `env-file.mjs`.
 *
 * The log line below prints filenames only. No value is ever logged.
 */
let selection;
try {
  selection = loadAppEnv({ file });
} catch (error) {
  fail(error.message);
}

const nextBin = require.resolve("next/dist/bin/next");

if (selection.loaded) {
  const mode = selection.mode ? ` ${DIM}(${selection.mode}:${selection.branch})${RESET}` : "";
  console.log(`\n  ${BOLD}env${RESET} ${DIM}${selection.loaded}${RESET}${mode}`);
} else {
  console.log(`\n  ${BOLD}env${RESET} ${DIM}(none — using the process environment)${RESET}`);
}

/**
 * Two checks before Next starts, in this order.
 *
 * 1. The dev lock. Next 16 refuses a second `next dev` in the same project even
 *    on a different port, so this is the conflict that "just pick another port"
 *    cannot solve. Checked first so a lock conflict is reported as itself rather
 *    than being masked by a port error.
 * 2. The port, so an orphaned server surfaces as a report with a kill option
 *    instead of a raw `EADDRINUSE` stack.
 *
 * See `port-preflight.mjs`.
 */
await preflightDevLock({ projectRoot: root, command: "dev" });

const requestedPort = resolvePort(rest);
const { port, changed } = await preflightPort({
  port: requestedPort,
  projectRoot: root,
  command: "dev",
});

// `process.env.PORT` was set when the port moved, but an explicit flag beats the
// environment, so the old flag is dropped and the chosen port appended last.
function withPort(rest, port, changed) {
  if (!changed) return rest;
  const cleaned = [];
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg === "-p" || arg === "--port") {
      index += 1; // drop the value that follows
      continue;
    }
    if (/^(--port=|-p)\d/.test(arg)) continue;
    cleaned.push(arg);
  }
  return [...cleaned, "-p", String(port)];
}

const forward = withPort(rest, port, changed);

console.log(`  ${DIM}node ${process.version} · next dev${forward.length ? ` ${forward.join(" ")}` : ""}${RESET}\n`);

const child = spawn(process.execPath, [nextBin, "dev", ...forward], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? "development",
    // Belt and braces: if an outer shell had `--env-file` in NODE_OPTIONS, Next's
    // worker would inherit it and die the same way.
    NODE_OPTIONS: (process.env.NODE_OPTIONS ?? "")
      .split(/\s+/)
      .filter((token) => token && !token.startsWith("--env-file"))
      .join(" "),
  },
});

/**
 * Shutdown.
 *
 * `next dev` spawns workers of its own (`start-server.js` plus build workers), and
 * on Windows `child.kill()` kills only the direct child — the grandchildren keep
 * the port and you get EADDRINUSE on the next run. Verified: that happened while
 * testing this script. So on Windows the whole tree is terminated with
 * `taskkill /T`, and elsewhere the process group is used.
 *
 * The forwarding of SIGTERM/SIGINT lets Next run its own cleanup first; the
 * tree-kill is the backstop after a short grace period, and on a second Ctrl-C.
 */
function killTree() {
  if (process.platform === "win32") {
    // /T = tree, /F = force. Silent: the child may already be gone.
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
    });
    return;
  }
  // Negative pid = the child's process group (it is spawned via a shell here,
  // so next dev and its workers share one).
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

let shuttingDown = false;

function onSignal() {
  if (shuttingDown) {
    killTree();
    process.exit(130);
  }
  shuttingDown = true;
  // Ask politely first so Next can release the port itself, then force the tree
  // if it is still holding the port.
  child.kill();
  setTimeout(() => {
    killTree();
    process.exit(130);
  }, 3000).unref();
}

process.on("SIGINT", onSignal);
process.on("SIGTERM", onSignal);

child.on("exit", (code, signal) => {
  // Propagate the child's status so `npm run dev` reports failures honestly.
  if (signal) {
    process.exit(128 + (signal === "SIGKILL" ? 9 : signal === "SIGTERM" ? 15 : 2));
    return;
  }
  process.exit(code ?? 0);
});

child.on("error", (error) => {
  console.error(`\n  ${RED}error${RESET} failed to start next dev: ${error.message}\n`);
  process.exit(1);
});
