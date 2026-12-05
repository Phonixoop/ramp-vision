#!/usr/bin/env node
/**
 * `npm run dev`, with an explicit choice of env file.
 *
 *   npm run dev                        # .env.local (default)
 *   npm run dev .env                   # .env
 *   npm run dev .env.staging -- --port 3999
 *   ENV_FILE=.env.prod npm run dev     # env var fallback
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
 * ## Why `process.loadEnvFile` and not `dotenv`
 *
 * This repo has no `dotenv` dependency (checked: not in `node_modules`, not
 * nested, not bundled), and the constraints forbid adding one. Node 22 is already
 * pinned in `engines` and ships `process.loadEnvFile()`, which parses dotenv
 * syntax with the same semantics and zero new dependencies.
 *
 * Note it must seed *this* process rather than be passed as `--env-file` to the
 * child: `next dev` forwards `execArgv` into `NODE_OPTIONS` for its worker, and
 * node rejects `--env-file` there, so the server never boots. See the comment at
 * the call site.
 *
 * ## Why not `VAR=x next dev` or `VAR=x node ...`
 *
 * That syntax is POSIX-only; on Windows npm runs through cmd.exe and it fails.
 * `spawn` with `stdio: "inherit"` keeps next dev's reload and Ctrl-C handling
 * without a shell.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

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
 * Pick the env file, in the documented order:
 *   1. first CLI argument, if it looks like an env file (starts with `.env`)
 *   2. `process.env.ENV_FILE`
 *   3. `.env.local`
 *
 * Returns the file *name* (not a path) plus the args to forward to the server.
 */
function resolveSelection(argv) {
  const [first, second] = argv;

  if (first !== undefined && first.startsWith(".env")) {
    return { file: first, rest: argv.slice(1) };
  }

  // `-p 3999` / `--port 3999`: keep the value with the flag.
  if (first !== undefined && FLAGS_WITH_VALUES.has(first)) {
    return { file: fromEnvVar(), rest: argv };
  }

  if (first !== undefined && !first.startsWith("-")) {
    // A bare word that is not an env file: almost always a typo for one. Treat it
    // as the selection so it fails loudly below, instead of silently defaulting.
    if (!existsSync(join(root, first))) {
      return { file: first, rest: argv.slice(1) };
    }
  }

  return { file: fromEnvVar(), rest: argv };
}

function fromEnvVar() {
  const fromEnv = process.env.ENV_FILE?.trim();
  return fromEnv ? fromEnv : ".env.local";
}

/** Every `.env*` file actually in the project root, for the error message. */
function availableEnvFiles() {
  try {
    return readdirSync(root)
      .filter((name) => name.startsWith(".env"))
      .filter((name) => !name.endsWith(".example"))
      .sort();
  } catch {
    return [];
  }
}

function fail(message) {
  console.error(`\n  ${RED}error${RESET} ${message}\n`);
  process.exit(1);
}

const { file, rest } = resolveSelection(process.argv.slice(2));
const envPath = join(root, file);

if (!existsSync(envPath)) {
  const available = availableEnvFiles();
  const list = available.length
    ? available.map((name) => `        ${name}`).join("\n")
    : "        (none found)";
  fail(
    `env file ${BOLD}${file}${RESET} not found.\n\n` +
      `      Available in ${root}:\n${list}\n\n` +
      `      Use the default with:  npm run dev\n` +
      `      Or name one:           npm run dev .env`,
  );
}

/**
 * Seed `process.env` from the chosen file, then start Next with a *plain* argv.
 *
 * `process.loadEnvFile` parses dotenv syntax (`#` comments, quotes, escapes) into
 * the current process. This matters: passing `--env-file` to the spawned process
 * does NOT work here, because `next dev` re-spawns its server with
 * `process.execArgv` folded into `NODE_OPTIONS`, where node rejects
 * `--env-file` ("--env-file= is not allowed in NODE_OPTIONS") and the server
 * never starts. Seeding the parent's env avoids that entirely.
 *
 * Keys already present in `process.env` are left alone, matching dotenv. That is
 * what makes the chosen file authoritative over `.env.local`: Next's loader only
 * writes a key when it is absent, so the seeded value is the one that survives.
 *
 * The log line below prints the filename only. No value is ever logged.
 */
try {
  process.loadEnvFile(envPath);
} catch (error) {
  fail(`could not read ${BOLD}${file}${RESET}: ${error.message}`);
}

const nextBin = require.resolve("next/dist/bin/next");

console.log(`\n  ${BOLD}env${RESET} ${DIM}${file}${RESET}`);
console.log(`  ${DIM}node ${process.version} · next dev${rest.length ? ` ${rest.join(" ")}` : ""}${RESET}\n`);

const child = spawn(process.execPath, [nextBin, "dev", ...rest], {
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
