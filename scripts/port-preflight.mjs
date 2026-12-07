#!/usr/bin/env node
/**
 * Startup preflight for `npm run dev` and `npm start`: two independent checks,
 * each of which Next otherwise reports as an unhelpful one-liner.
 *
 * ## 1. The port (`preflightPort`)
 *
 * Next's failure mode is a bare `EADDRINUSE` stack trace that names no owner.
 * That is useless in the case that actually happens here: an orphaned dev
 * server from a terminal tab closed earlier still holding 3000. On Windows it is
 * the *normal* outcome rather than a rarity — `child.kill()` reaps only the
 * direct child, so a `next dev` tree can outlive its shell indefinitely.
 *
 * So before spawning, the port is probed by binding it (the same ground truth
 * the server is about to hit), and on conflict the owning process is looked up.
 *
 * ## 2. The dev-server lock (`preflightDevLock`, dev only)
 *
 * Next 16 keeps a per-project singleton at `.next/dev/lock` (`experimental.
 * lockDistDir`, on by default). A second `next dev` in the same directory is
 * refused *even on a different port*, which is why a free port is not enough:
 *
 *     ⨯ Another next dev server is already running.
 *     - Local:        http://localhost:3312
 *
 * The lock is a real OS advisory lock, not just the file's existence, so the
 * question is answered by attempting the same acquisition Next performs — see
 * `probeLock`. A leftover file from a crashed server is therefore not reported
 * as a conflict.
 *
 * Because that lock is keyed on the project rather than the port, "use another
 * port" cannot resolve it; only stopping the other server can.
 *
 * ## Configuration
 *
 * `PORT_PREFLIGHT` selects the behaviour for both checks:
 *   off        skip them
 *   kill       kill the owners without asking
 *   fallback   take the next free port without asking (port only — a lock
 *              conflict has no equivalent, so it fails with instructions)
 * unset        ask when a terminal is available; fail with instructions when
 *              stdin is a pipe, so a conflict in CI stays loud instead of
 *              silently moving the app to a port nobody is watching
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const require = createRequire(import.meta.url);

const DEFAULT_PORT = 3000;

/** How long to sit on the prompt when stdin looks interactive. */
const PROMPT_TIMEOUT_MS = Number(process.env.PORT_PREFLIGHT_TIMEOUT_MS) || 20_000;

const RED = "\u001b[31m";
const YELLOW = "\u001b[33m";
const GREEN = "\u001b[32m";
const DIM = "\u001b[2m";
const BOLD = "\u001b[1m";
const RESET = "\u001b[0m";

/** Ports to try, and how many, when falling back. */
const FALLBACK_ATTEMPTS = 20;

/**
 * Which port the server was asked to use.
 *
 * Precedence mirrors Next: an explicit `-p/--port` on the command line beats
 * `PORT`, which beats Next's default of 3000. `-p3000` is accepted too because
 * npm forwards arguments verbatim and either spelling reaches us.
 */
export function resolvePort(argv = [], fallback = DEFAULT_PORT) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-p" || arg === "--port") {
      const value = argv[index + 1];
      if (value !== undefined && /^\d+$/.test(value)) return Number(value);
      continue;
    }
    const inline = /^--port=(\d+)$/.exec(arg) ?? /^-p(\d+)$/.exec(arg);
    if (inline) return Number(inline[1]);
  }
  const fromEnv = Number(process.env.PORT);
  return Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : fallback;
}

/**
 * Try to listen, then release immediately.
 *
 * A listening socket that never accepted a connection leaves no TIME_WAIT
 * behind, so probing here is free. `null` means "this address is not usable on
 * this host" (IPv6 disabled, for instance) rather than "taken" — the caller
 * then has no opinion from that probe and moves on.
 */
function tryBind(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", (error) => {
      if (error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT") resolve(null);
      else resolve(false);
    });
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

/**
 * Probe every address the server could bind.
 *
 * `::` is what Next uses by default (dual-stack all interfaces). `0.0.0.0` is
 * checked as well because a process that bound IPv4 only still blocks the
 * server on hosts where the two stacks are independent.
 */
async function isPortFree(port) {
  for (const host of ["::", "0.0.0.0"]) {
    const free = await tryBind(port, host);
    if (free === false) return false;
  }
  // Nothing could be probed at all: let the server report the real error.
  return true;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForFree(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortFree(port)) return true;
    await delay(150);
  }
  return isPortFree(port);
}

async function nextFreePort(startPort) {
  for (let offset = 1; offset <= FALLBACK_ATTEMPTS; offset += 1) {
    const candidate = startPort + offset;
    if (candidate > 65535) break;
    if (await isPortFree(candidate)) return candidate;
  }
  return null;
}

/**
 * PowerShell's `-EncodedCommand` wants base64 of UTF-16LE source.
 *
 * Avoids every quoting layer between this process and PowerShell: no cmd
 * escaping, no backtick rules, no newline loss.
 */
function encodePowerShell(script) {
  return Buffer.from(script, "utf16le").toString("base64");
}

/**
 * Who is listening, with the command line that launched them.
 *
 * PowerShell rather than parsing `netstat`: the output is structured, so it
 * survives localized Windows (a German install prints `ABHÖREN`, not
 * `LISTENING`, and a text match would find nothing). PID 0 rows are dropped —
 * those are sockets the kernel has already released, not processes.
 */
function findOwnersWindows(port) {
  const query = [
    // Progress records would otherwise be written to stderr as CLIXML noise.
    "$ProgressPreference = 'SilentlyContinue'",
    "$port = [int]$env:RAMP_PREFLIGHT_PORT",
    // `-State Listen` is deliberately NOT used: on some Windows builds the State
    // column comes back null for a live listener, so the filter matches nothing
    // and the conflict is reported as "owner unknown". PID is the dependable
    // discriminator — closed/TIME_WAIT sockets are the ones reporting PID 0.
    "$rows = @(Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue |",
    "  Where-Object { $_.OwningProcess -ne 0 })",
    "$owners = @($rows | Group-Object OwningProcess | ForEach-Object {",
    "  $pid0 = [int]$_.Name",
    "  $proc = Get-CimInstance Win32_Process -Filter \"ProcessId=$pid0\" -ErrorAction SilentlyContinue",
    "  $port0 = $_.Group | Select-Object -First 1",
    "  [pscustomobject]@{",
    '    local = "$($port0.LocalAddress):$($port0.LocalPort)"',
    "    pid = $pid0",
    "    name = $proc.Name",
    "    command = $proc.CommandLine",
    "  }",
    "})",
    "if ($owners.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject $owners -Compress -Depth 3 }",
  ].join("\n");

  const result = spawnSync(
    "powershell",
    // `-EncodedCommand` (UTF-16LE base64) rather than `-Command`: the script
    // contains `$`, quotes and newlines, and passing it as a plain argument lets
    // cmd/quoting mangle it into a query that silently returns nothing.
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShell(query)],
    {
      encoding: "utf8",
      windowsHide: true,
      env: { ...process.env, RAMP_PREFLIGHT_PORT: String(port) },
    },
  );

  if (result.status !== 0 || !result.stdout?.trim()) return [];

  try {
    const parsed = JSON.parse(result.stdout);
    return (Array.isArray(parsed) ? parsed : [parsed]).filter((row) => row && row.pid);
  } catch {
    return [];
  }
}

function findOwnersPosix(port) {
  const lsof = spawnSync(
    "lsof",
    ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"],
    { encoding: "utf8" },
  );

  if (lsof.status === 0 && lsof.stdout) {
    const owners = [];
    let current = null;
    for (const line of lsof.stdout.split("\n")) {
      if (line.startsWith("p")) {
        current = { pid: Number(line.slice(1)), local: `:${port}`, name: "", command: "" };
        owners.push(current);
      } else if (line.startsWith("c") && current) {
        current.name = line.slice(1);
      }
    }
    for (const owner of owners) {
      const ps = spawnSync("ps", ["-o", "args=", "-p", String(owner.pid)], { encoding: "utf8" });
      owner.command = (ps.stdout ?? "").trim();
    }
    return owners.filter((owner) => Number.isInteger(owner.pid) && owner.pid > 0);
  }

  // `ss` is present on modern Linux where lsof may not be installed.
  const ss = spawnSync("ss", ["-lptnH", `sport = :${port}`], { encoding: "utf8" });
  if (ss.status === 0 && ss.stdout) {
    const owners = [];
    const seen = new Set();
    for (const match of ss.stdout.matchAll(/pid=(\d+)/g)) {
      const pid = Number(match[1]);
      if (seen.has(pid)) continue;
      seen.add(pid);
      const ps = spawnSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf8" });
      owners.push({ pid, local: `:${port}`, name: "", command: (ps.stdout ?? "").trim() });
    }
    return owners;
  }

  return [];
}

function findOwners(port) {
  return process.platform === "win32" ? findOwnersWindows(port) : findOwnersPosix(port);
}

const oneLine = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

function truncate(value, max) {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function report(port, owners, projectRoot, command) {
  const lines = ["", `  ${YELLOW}port ${port} is already in use${RESET}`, ""];

  if (owners.length === 0) {
    lines.push(`  ${DIM}the owning process could not be identified${RESET}`);
  } else {
    for (const owner of owners) {
      lines.push(
        `  ${BOLD}${owner.local}${RESET}  ${DIM}pid${RESET} ${owner.pid}` +
          (owner.name ? `  ${DIM}${owner.name}${RESET}` : ""),
      );
      const line = oneLine(owner.command);
      if (line) {
        const mine = Boolean(projectRoot) && line.toLowerCase().includes(projectRoot.toLowerCase());
        lines.push(
          `  ${DIM}${truncate(line, 150)}${RESET}` +
            (mine ? `  ${YELLOW}← this project${RESET}` : ""),
        );
      }
    }
  }

  lines.push("");
  lines.push(`  ${DIM}npm run ${command} needs it.${RESET}`);
  lines.push("");
  console.log(lines.join("\n"));
}

function manualHint(owners) {
  if (owners.length === 0) {
    return process.platform === "win32"
      ? "  netstat -ano | findstr :PORT   then   taskkill /PID <pid> /T /F"
      : "  lsof -nP -iTCP:PORT -sTCP:LISTEN   then   kill <pid>";
  }
  return owners
    .map((owner) =>
      process.platform === "win32"
        ? `  taskkill /PID ${owner.pid} /T /F`
        : `  kill ${owner.pid}`,
    )
    .join("\n");
}

function killOwners(owners, force = false) {
  for (const owner of owners) {
    if (process.platform === "win32") {
      // /T = the whole tree. A lone next worker left behind keeps the port, so
      // reaping only the parent is what caused this problem in the first place.
      spawnSync("taskkill", ["/pid", String(owner.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      continue;
    }
    const signal = force ? "SIGKILL" : "SIGTERM";
    try {
      // Negative pid = the process group, when the owner is its leader.
      process.kill(-owner.pid, signal);
    } catch {
      try {
        process.kill(owner.pid, signal);
      } catch {
        // Already gone.
      }
    }
  }
}

/**
 * Ask, unless stdin cannot answer — a prompt there would hang, or worse, exit
 * silently while the question is still pending.
 *
 * `isTTY` is `undefined` (not `false`) when stdin is a pipe, a file, `/dev/null`
 * or a spawned child, so it has to be tested for truthiness. Comparing against
 * `false` was a real bug: redirected runs still prompted and then died without
 * ever reaching the failure path.
 *
 * `allowFallback` is false for the dev-lock check: the lock is keyed on the
 * project, so moving to another port does not help and offering it would be a
 * dead end.
 */
async function askAction({ allowFallback = true } = {}) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null;

  const rl = createInterface({ input: process.stdin, output: process.stdout });

  let timer;
  let onClose;
  try {
    const choices =
      `  ${BOLD}[k]${RESET} kill it and continue   ` +
      (allowFallback ? `${BOLD}[f]${RESET} next free port   ` : "") +
      `${BOLD}[q]${RESET} quit  ${DIM}(default q)${RESET} › `;
    const answer = rl.question(choices);

    // The prompt must always settle. Three ways it can end: an answer, stdin
    // closing underneath us (Ctrl-D, or a parent that went away), or the
    // timeout. Only racing the answer against the timeout left the `await`
    // permanently pending when the stream closed, and Node then killed the
    // process with an "unsettled top-level await" warning instead of running
    // the failure path. The timer stays ref'd on purpose: it is what keeps the
    // loop alive long enough for the timeout to fire.
    const closed = new Promise((resolve) => {
      onClose = () => resolve(null);
      rl.once("close", onClose);
    });
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), PROMPT_TIMEOUT_MS);
    });

    const result = await Promise.race([answer, closed, timeout]);
    return typeof result === "string" ? result.trim().toLowerCase() : null;
  } finally {
    clearTimeout(timer);
    if (onClose) rl.off("close", onClose);
    rl.close();
  }
}

function fail(port, owners) {
  console.log(`  ${DIM}free it with:${RESET}`);
  console.log(`${manualHint(owners).replace(/PORT/g, String(port))}`);
  console.log("");
  console.log(`  ${DIM}or set PORT_PREFLIGHT=fallback to move the app to another port${RESET}`);
  console.log("");
  process.exit(1);
}

/**
 * Resolve a usable port, or exit with an explanation.
 *
 * Returns `{ port, changed }`. On `changed` the chosen port is written to
 * `process.env.PORT` so the spawned server inherits it even when the launcher
 * does not forward a `-p` flag; callers that do forward the flag should append
 * it last, since Next takes the final occurrence.
 */
export async function preflightPort({ port, projectRoot, command }) {
  const mode = (process.env.PORT_PREFLIGHT ?? "").trim().toLowerCase();

  if (mode === "off") return { port, changed: false };
  if (await isPortFree(port)) return { port, changed: false };

  const owners = findOwners(port);
  report(port, owners, projectRoot, command);

  if (mode === "kill") {
    killOwners(owners);
    if (await waitForFree(port, 5000)) {
      console.log(`  ${GREEN}port ${port} released${RESET}\n`);
      return { port, changed: false };
    }
    console.log(`  ${RED}port ${port} is still busy after killing the owner${RESET}\n`);
    fail(port, owners);
  }

  if (mode === "fallback") {
    const fallback = await nextFreePort(port);
    if (fallback === null) {
      console.log(`  ${RED}no free port in ${port + 1}–${port + FALLBACK_ATTEMPTS}${RESET}\n`);
      fail(port, owners);
    }
    process.env.PORT = String(fallback);
    console.log(`  ${YELLOW}using port ${fallback} instead${RESET}\n`);
    return { port: fallback, changed: true };
  }

  const answer = await askAction();

  if (answer === "k" || answer === "kill") {
    if (owners.length === 0) {
      console.log(`  ${RED}nothing to kill; the owner is unknown${RESET}\n`);
      fail(port, owners);
    }
    killOwners(owners);
    if (!(await waitForFree(port, 3000))) {
      killOwners(owners, true);
    }
    if (await waitForFree(port, 3000)) {
      console.log(`  ${GREEN}port ${port} released${RESET}\n`);
      return { port, changed: false };
    }
    console.log(`  ${RED}port ${port} is still busy after killing the owner${RESET}\n`);
    fail(port, owners);
  }

  if (answer === "f" || answer === "fallback") {
    const fallback = await nextFreePort(port);
    if (fallback === null) {
      console.log(`  ${RED}no free port in ${port + 1}–${port + FALLBACK_ATTEMPTS}${RESET}\n`);
      fail(port, owners);
    }
    process.env.PORT = String(fallback);
    console.log(`  ${YELLOW}using port ${fallback} instead${RESET}\n`);
    return { port: fallback, changed: true };
  }

  fail(port, owners);
}

/**
 * Where Next keeps the dev-server lock, and the info it writes into it.
 *
 * In development `distDir` gains a `/dev` suffix (`server/config.js`), so the
 * default is `.next/dev/lock`. A custom `distDir` moves it; that is read from
 * the config when one is set, and `lockDistDir: false` disables the lock
 * entirely — both cases must fall through rather than guess.
 */
function resolveLockPath(projectRoot) {
  let distDir = ".next";
  try {
    // next.config.* would have to be evaluated to know this for certain, and a
    // config with side effects would then run twice. Read the static
    // `distDir: "..."` form only; anything else keeps the default.
    for (const file of ["next.config.js", "next.config.mjs", "next.config.cjs"]) {
      const configPath = join(projectRoot, file);
      if (!existsSync(configPath)) continue;
      const source = readFileSync(configPath, "utf8");
      const match = /\bdistDir\s*:\s*["'`]([^"'`]+)["'`]/.exec(source);
      if (match) distDir = match[1];
      break;
    }
  } catch {
    // Unreadable config: assume the default.
  }
  return join(projectRoot, distDir, "dev", "lock");
}

/**
 * Ask Next's own native binding whether the dev lock is held.
 *
 * The lock is a real OS advisory lock, so probing it must use the same exchange
 * Next does: `lockfileTryAcquireSync` returns `null` when another process holds
 * it and a handle on success, which is released immediately. A stale *file*
 * left by a crashed server therefore reads as free — merely stat-ing the path
 * would produce false conflicts, which is exactly the trap here.
 *
 * Returns `{ state, path }`:
 *   "free"     no server is using this project
 *   "held"     another `next dev` owns it
 *   "unknown"  the binding is unavailable (WASM, load failure) — do not guess
 */
async function probeLock(projectRoot) {
  const lockPath = resolveLockPath(projectRoot);

  let bindings;
  try {
    // dev mode always loads the native bindings; this is the same module the
    // server itself uses, so there is no second source of truth.
    bindings = await require("next/dist/build/swc").loadBindings();
  } catch {
    return { state: "unknown", path: lockPath };
  }

  if (!bindings || bindings.isWasm || typeof bindings.lockfileTryAcquireSync !== "function") {
    return { state: "unknown", path: lockPath };
  }

  let handle;
  try {
    handle = bindings.lockfileTryAcquireSync(lockPath, null);
  } catch {
    // The directory may not exist yet on a first run; that is not a conflict.
    return { state: "free", path: lockPath };
  }

  if (handle === null) return { state: "held", path: lockPath };

  try {
    bindings.lockfileUnlockSync(handle);
  } catch {
    // Releasing is best effort; the OS drops it when this process exits.
  }
  return { state: "free", path: lockPath };
}

/** The metadata Next wrote into the lock, for reporting. */
function readLockInfo(lockPath) {
  try {
    return JSON.parse(readFileSync(lockPath, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Refuse to start when another `next dev` already owns this project.
 *
 * This is separate from the port check because Next keys the lock on the
 * *directory*: a second server is rejected even on a fresh port, so the failure
 * looks unrelated to the port and "try 3001" is not a fix. The only remedies are
 * stopping the other server or starting from a different checkout.
 */
export async function preflightDevLock({ projectRoot, command = "dev" }) {
  const mode = (process.env.PORT_PREFLIGHT ?? "").trim().toLowerCase();
  if (mode === "off") return;

  const { state, path } = await probeLock(projectRoot);
  if (state === "free" || state === "unknown") return;

  const info = readLockInfo(path);
  const pid = Number(info?.pid);
  const url = typeof info?.appUrl === "string" ? info.appUrl : null;
  const alive = Number.isInteger(pid) && pid > 0 && processIsAlive(pid);

  console.log(`\n  ${YELLOW}another next dev is already running for this project${RESET}\n`);
  if (url) console.log(`  ${BOLD}${url}${RESET}`);
  if (Number.isInteger(pid) && pid > 0) {
    console.log(`  ${DIM}pid${RESET} ${pid}${alive ? "" : `  ${YELLOW}(not running — stale lock)${RESET}`}`);
  }
  console.log(`  ${DIM}${path}${RESET}`);
  console.log("");
  console.log(`  ${DIM}the lock is per project, so another port will not help — ${command} cannot share it.${RESET}`);
  console.log("");

  const owners = Number.isInteger(pid) && pid > 0 ? [{ pid }] : [];

  if (mode === "kill") {
    if (owners.length === 0) lockFail(pid);
    killOwners(owners);
    if (await lockReleased(projectRoot)) {
      console.log(`  ${GREEN}previous dev server stopped${RESET}\n`);
      return;
    }
    console.log(`  ${RED}the lock is still held after killing pid ${pid}${RESET}\n`);
    lockFail(pid);
  }

  if (mode === "fallback") {
    // No fallback exists: the constraint is the project, not the port.
    console.log(`  ${DIM}PORT_PREFLIGHT=fallback cannot help here; stop the other server.${RESET}\n`);
    lockFail(pid);
  }

  const answer = await askAction({ allowFallback: false });

  if (answer === "k" || answer === "kill") {
    if (owners.length === 0) lockFail(pid);
    killOwners(owners);
    if (!(await lockReleased(projectRoot, 3000))) killOwners(owners, true);
    if (await lockReleased(projectRoot, 3000)) {
      console.log(`  ${GREEN}previous dev server stopped${RESET}\n`);
      return;
    }
    console.log(`  ${RED}the lock is still held after killing pid ${pid}${RESET}\n`);
    lockFail(pid);
  }

  lockFail(pid);
}

/** Did killing the owner actually free the project's dev lock? */
async function lockReleased(projectRoot, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { state } = await probeLock(projectRoot);
    if (state !== "held") return true;
    await delay(150);
  }
  return false;
}

function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function lockFail(pid) {
  console.log(`  ${DIM}stop it with:${RESET}`);
  console.log(
    Number.isInteger(pid) && pid > 0
      ? `  ${process.platform === "win32" ? `taskkill /PID ${pid} /T /F` : `kill ${pid}`}`
      : `  ${process.platform === "win32" ? "taskkill /IM node.exe /F" : "pkill -f 'next dev'"}`,
  );
  console.log("");
  console.log(`  ${DIM}or run dev from a different checkout${RESET}`);
  console.log("");
  process.exit(1);
}
