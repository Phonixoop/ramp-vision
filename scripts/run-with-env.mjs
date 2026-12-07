#!/usr/bin/env node
/**
 * `npm run build` / `npm start` / `npm run db:push`, with the same env selection
 * as `npm run dev`: `.env` picks `.env.<branch>.local` or `.env.<branch>.prod`.
 *
 *   npm run build      # branch-local or branch-prod, per .env's NODE_ENV
 *   npm start          # same rule, so a prod build can be started locally
 *   npm run db:push    # prisma reads the same selection instead of always .env
 *
 * `start` gets the same port preflight as `npm run dev` (see
 * `port-preflight.mjs`); `build` and `db:push` listen on nothing and skip it.
 *
 * The selection logic lives in `env-file.mjs` and is identical to the dev
 * launcher's; the only difference is that this wrapper has no dev-server
 * concerns (argument guessing, Windows tree kill).
 *
 * Prisma is included because its CLI loads `.env` itself with dotenv and ignores
 * the selector — with NODE_ENV=prod, `db:push` would silently target the local
 * branch database. Seeding here makes it hit the same server the app uses.
 *
 * Seeding happens here, in the parent process, before the child starts:
 * `@next/env` snapshots `process.env` on first load and only fills keys that are
 * absent, so a value seeded here wins over `.env.local` and over the CLI's own
 * built-in file loader.
 *
 * Containers don't go through this script: the image's CMD runs the Next binary
 * directly and all values arrive as process environment (compose `env_file:`).
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { loadAppEnv, root } from "./env-file.mjs";
import { preflightPort, resolvePort } from "./port-preflight.mjs";

const require = createRequire(import.meta.url);

/**
 * command -> [entry module, argv builder].
 *
 * Both CLIs are resolved through `require.resolve` instead of PATH: npm's
 * `.bin` shims are shell/batch files, and spawning those on Windows needs a
 * shell, which reintroduces the quoting problems this wrapper avoids. The two
 * packages also differ in where their entry point lives, hence the explicit
 * paths rather than a shared `${pkg}/dist/bin/${bin}` pattern.
 */
const COMMANDS = {
  build: ["next/dist/bin/next", (rest) => ["build", ...rest]],
  start: ["next/dist/bin/next", (rest) => ["start", ...rest]],
  "db:push": ["prisma/build/index.js", (rest) => ["db", "push", ...rest]],
};

const [command, ...rest] = process.argv.slice(2);
const entry = COMMANDS[command];

if (!entry) {
  console.error(
    `\n  error  expected one of ${Object.keys(COMMANDS).map((c) => JSON.stringify(c)).join(", ")}, ` +
      `got ${JSON.stringify(command ?? "")}\n` +
      `\n  usage: node scripts/run-with-env.mjs <command> [...args]\n`,
  );
  process.exit(1);
}

const [modulePath, toArgv] = entry;

let selection;
try {
  selection = loadAppEnv();
} catch (error) {
  console.error(`\n  error  ${error.message}\n`);
  process.exit(1);
}

if (selection.loaded) {
  const mode = selection.mode ? ` (${selection.mode}:${selection.branch})` : "";
  console.log(`\n  env ${selection.loaded}${mode}  ·  ${command}\n`);
}

const binPath = require.resolve(modulePath);

/**
 * `next start` listens too, so it gets the same port guard as `npm run dev`.
 * `build` and `db:push` take no port, and probing 3000 for them would be noise.
 */
const LISTENS = new Set(["start"]);
const forward = [...toArgv(rest)];

if (LISTENS.has(command)) {
  const { port, changed } = await preflightPort({
    port: resolvePort(forward),
    projectRoot: root,
    command,
  });
  if (changed) {
    // An explicit flag wins over process.env, so the old one is replaced.
    for (let index = 0; index < forward.length; index += 1) {
      if (forward[index] === "-p" || forward[index] === "--port") {
        forward.splice(index, 2);
        index -= 1;
      } else if (/^(--port=|-p)\d/.test(forward[index])) {
        forward.splice(index, 1);
        index -= 1;
      }
    }
    forward.push("-p", String(port));
  }
}

const child = spawn(process.execPath, [binPath, ...forward], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});

// Forward the shutdown signals so `next start` can close listeners and Prisma
// pools before exiting. On Windows there is no process group to signal; the
// direct child still receives the signal through Node's kill emulation.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("exit", (code, signal) => {
  process.exit(signal ? 128 + 15 : code ?? 0);
});

child.on("error", (error) => {
  console.error(`\n  error  failed to start ${command}: ${error.message}\n`);
  process.exit(1);
});
