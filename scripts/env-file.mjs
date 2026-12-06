#!/usr/bin/env node
/**
 * Env-file selection, shared by every entry point (`dev`, `build`, `start`,
 * `db:push`, the SQL scripts and the Docker wrappers).
 *
 * ## The layout
 *
 * `.env` is a pointer, not a config file. It holds nothing but the selector:
 *
 *     NODE_ENV=dev    ->  .env.<branch>.local
 *     NODE_ENV=prod   ->  .env.<branch>.prod
 *
 * `<branch>` is the current git branch (`main`, `feature/login`, ...), so each
 * branch can point at its own database without editing anything when you switch
 * branches. Slashes and other filename-hostile characters become `-`
 * (`feature/login` -> `feature-login`). When git is unavailable or HEAD is
 * detached, the branch falls back to `default`; `ENV_BRANCH` in `.env` overrides
 * both.
 *
 * Exactly one file is loaded. The `.local` / `.prod` file is a *replacement* for
 * every other env file, not an overlay: a key missing there stays unset instead
 * of silently falling back to a value from another branch. Whenever you add a
 * key to one, add it to the others.
 *
 * ## Why the selector's `NODE_ENV` is removed again
 *
 * Next owns `NODE_ENV`: it must be `development` for `next dev` and
 * `production` for `next build` / `next start`. A literal `NODE_ENV=dev` is a
 * "non-standard NODE_ENV" to Next (it warns, and `NODE_ENV=prod` would make
 * React run in development mode inside a production build). So the value is read
 * as a *selector*, copied to `APP_ENV`, and taken back out of the environment;
 * the Next CLI then stamps the standard value itself.
 *
 * ## Why seeding must happen before Next starts
 *
 * `@next/env` loads `.env.local`, `.env.development`, `.env` … on its own and
 * lets `.env.local` win. It only writes keys that are *absent* from
 * `process.env`, and it snapshots the initial env for later resets. Seeding the
 * parent process before spawning `next` therefore makes the selected file
 * authoritative over Next's built-in loader. This module is called by
 * `dev-launch.mjs` and `run-with-env.mjs`, never from inside the app.
 *
 * ## CLI
 *
 *     node scripts/env-file.mjs --print-file
 *
 * Prints the resolved filename (`npm run` scripts and Docker wrappers use this,
 * since Docker resolves `env_file:` itself and cannot run this logic inline).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Project root — this file lives in `<root>/scripts/`. */
export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The pointer file. Holds only the selector; never real config. */
export const BASE_ENV_FILE = ".env";

const MODES = new Map([
  ["dev", "dev"],
  ["development", "dev"],
  ["prod", "prod"],
  ["production", "prod"],
]);

/** `dev` -> `local`, `prod` -> `prod`. */
const SUFFIXES = { dev: "local", prod: "prod" };

/** Used when git cannot name a branch (no repo, detached HEAD, missing git). */
const FALLBACK_BRANCH = "default";

/**
 * Read one top-level key from dotenv text.
 *
 * Only used for the selector keys in `.env`, so a line match is enough; the
 * values themselves are loaded by Node's `process.loadEnvFile`, which handles
 * quoting, escapes and `export`.
 */
function readKey(text, key) {
  const pattern = new RegExp(
    `^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=[ \\t]*(?:"([^"]*)"|'([^']*)'|([^#\\r\\n]*))[ \\t]*(?:#.*)?$`,
    "m",
  );
  const match = pattern.exec(text);
  if (!match) return { found: false };
  const quoted = match[1] ?? match[2];
  return { found: true, value: (quoted ?? match[3] ?? "").trim() };
}

/** Map a selector value to `dev` / `prod`, failing loudly on anything else. */
function normalizeMode(raw, file) {
  const mode = MODES.get(raw.toLowerCase());
  if (mode) return mode;
  throw new Error(
    `NODE_ENV=${JSON.stringify(raw)} in ${file} is not a valid selector. ` +
      `Use NODE_ENV=dev or NODE_ENV=prod (development/production also work).`,
  );
}

/**
 * Make a git branch name safe as a filename component.
 *
 * `feature/login` and `bug/sql#12` both contain characters that are illegal on
 * Windows or would create a subdirectory, so everything outside the safe set is
 * collapsed to `-`. Leading/trailing separators are trimmed so the result can be
 * dropped straight into `.env.<branch>.local`.
 */
function sanitizeBranch(branch) {
  const safe = branch
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  return safe || FALLBACK_BRANCH;
}

/** Current git branch, or `null` when git cannot tell us (detached HEAD too). */
function gitBranch() {
  try {
    const name = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    // `HEAD` means detached: a hash-named env file would be useless.
    return name && name !== "HEAD" ? name : null;
  } catch {
    return null;
  }
}

/** Every `.env*` file in the root, for error messages. */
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

/**
 * Work out which file the pointer selects, without loading it.
 *
 * @returns {{ mode: "dev" | "prod", branch: string, file: string }}
 */
function resolveTarget(pointerText, pointerFile) {
  const selector = readKey(pointerText, "NODE_ENV");
  const mode = selector.found ? normalizeMode(selector.value, pointerFile) : "dev";

  const override = readKey(pointerText, "ENV_BRANCH");
  const branch = sanitizeBranch(
    (override.found && override.value) || gitBranch() || FALLBACK_BRANCH,
  );

  return { mode, branch, file: `${BASE_ENV_FILE}.${branch}.${SUFFIXES[mode]}` };
}

/**
 * Load the env file selected by `.env`.
 *
 * @param {object} [options]
 * @param {string} [options.file] Explicit env filename. Defaults to `.env`.
 *   Any name other than `.env` is loaded as-is (no branch, no suffix), which
 *   keeps the `npm run dev .env.staging` escape hatch working.
 * @returns {{ mode: "dev" | "prod" | undefined, branch: string | undefined, loaded: string | null }}
 *   `loaded: null` means there was no `.env` at all — the container case, where
 *   configuration comes from the process environment.
 */
export function loadAppEnv({ file = BASE_ENV_FILE } = {}) {
  const explicit = file !== BASE_ENV_FILE;
  const basePath = join(root, file);

  if (!existsSync(basePath)) {
    if (explicit) {
      throw new Error(`env file ${file} not found in ${root}`);
    }
    return { mode: undefined, branch: undefined, loaded: null };
  }

  const pointerText = readFileSync(basePath, "utf8");

  if (explicit) {
    process.loadEnvFile(basePath);
    delete process.env.NODE_ENV;
    return { mode: undefined, branch: undefined, loaded: file };
  }

  const { mode, branch, file: target } = resolveTarget(pointerText, file);
  const targetPath = join(root, target);

  if (!existsSync(targetPath)) {
    const available = availableEnvFiles();
    const list = available.length
      ? available.map((name) => `        ${name}`).join("\n")
      : "        (none found)";
    throw new Error(
      `NODE_ENV=${mode} on branch "${branch}" selects ${target}, but that file ` +
        `does not exist.\n\n      Existing env files in ${root}:\n${list}\n\n` +
        `      Create it (see .env.example), or pin another name with ` +
        `ENV_BRANCH=<branch> in ${BASE_ENV_FILE}.`,
    );
  }

  const inheritedNodeEnv = process.env.NODE_ENV;
  process.loadEnvFile(targetPath);

  // The pointer's NODE_ENV is a selector, not Next's runtime mode. Hand
  // NODE_ENV back to whoever owns it: the shell value if one was supplied
  // (loadEnvFile never overrides the environment), otherwise leave it unset so
  // the Next CLI stamps the standard development/production value for the
  // command being run.
  if (inheritedNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = inheritedNodeEnv;
  }

  process.env.APP_ENV = mode;
  process.env.APP_BRANCH = branch;

  return { mode, branch, loaded: target };
}

// `node scripts/env-file.mjs --print-file` — used by the Docker wrappers, which
// must hand Docker a concrete filename before any of this can run in-process.
const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  if (!process.argv.includes("--print-file")) {
    console.error(
      "\n  error  no action given\n\n" +
        "  usage: node scripts/env-file.mjs --print-file\n",
    );
    process.exit(1);
  }
  try {
    const { loaded } = loadAppEnv();
    if (!loaded) {
      console.error(`\n  error  ${BASE_ENV_FILE} not found in ${root}\n`);
      process.exit(1);
    }
    process.stdout.write(`${loaded}\n`);
  } catch (error) {
    console.error(`\n  error  ${error.message}\n`);
    process.exit(1);
  }
}
