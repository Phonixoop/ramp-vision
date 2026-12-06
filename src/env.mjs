import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  /**
   * Specify your server-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars.
   */
  server: {
    DATABASE_URL: z
      .string()
      .url()
      .refine(
        (str) => !str.includes("YOUR_MYSQL_URL_HERE"),
        "You forgot to change the default URL",
      ),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    /**
     * Which env file the process was started with: `dev` -> `.env.<branch>.local`,
     * `prod` -> `.env.<branch>.prod`. Set by scripts/env-file.mjs, which strips
     * the selector from NODE_ENV so Next keeps its standard value. Absent in
     * containers, where configuration comes from the process environment.
     */
    APP_ENV: z.enum(["dev", "prod"]).optional(),
    /** Git branch (sanitised) the selected env file belongs to. Optional. */
    APP_BRANCH: z.string().min(1).optional(),
    NEXTAUTH_SECRET:
      process.env.NODE_ENV === "production"
        ? z.string().min(1)
        : z.string().min(1).optional(),
    NEXTAUTH_URL: z.preprocess(
      // This makes Vercel deployments not fail if you don't set NEXTAUTH_URL
      // Since NextAuth.js automatically uses the VERCEL_URL if present.
      (str) => process.env.VERCEL_URL ?? str,
      // VERCEL_URL doesn't include `https` so it cant be validated as a URL
      process.env.VERCEL ? z.string().min(1) : z.string().url(),
    ),
    SQL_USER: z.string(),
    SQL_PASSWORD: z.string(),
    SQL_SERVERIP: z.string(),
    SQL_PORT: z.number(),
    /**
     * HRS payroll server (AutoNetNNP + PresenceDB) — a DIFFERENT SQL Server than
     * DATABASE_URL. READ-ONLY; used only by /dashboard/sync-users. Value is the
     * desktop app's HrsPersonnelDatabaseConnectionString (ADO.NET style).
     */
    HRS_DATABASE_URL: z.string().optional(),
    /**
     * PERFORMANCE_CONTRACT (V1) connection string for exact-parity Contract rows
     * on /dashboard/sync-users. SELECT-only; prefer a read-only SQL login.
     */
    CONTRACT_V1_DATABASE_URL: z.string().optional(),

    // Add `.min(1) on ID and SECRET if you want to make sure they're not empty
    // DISCORD_CLIENT_ID: z.string(),
    // DISCORD_CLIENT_SECRET: z.string(),
  },

  /**
   * Specify your client-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars. To expose them to the client, prefix them with
   * `NEXT_PUBLIC_`.
   */
  client: {
    // NEXT_PUBLIC_CLIENTVAR: z.string().min(1),
  },

  /**
   * You can't destruct `process.env` as a regular object in the Next.js edge runtimes (e.g.
   * middlewares) or client-side so we need to destruct manually.
   */
  runtimeEnv: {
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: process.env.NODE_ENV,
    APP_ENV: process.env.APP_ENV,
    APP_BRANCH: process.env.APP_BRANCH,
    NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    SQL_USER: process.env.SQL_USER,
    SQL_PASSWORD: process.env.SQL_PASSWORD,
    SQL_SERVERIP: process.env.SQL_SERVERIP,
    SQL_PORT: parseInt(process.env.SQL_PORT),
    HRS_DATABASE_URL: process.env.HRS_DATABASE_URL,
    CONTRACT_V1_DATABASE_URL: process.env.CONTRACT_V1_DATABASE_URL,
  },
  /**
   * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially
   * useful for Docker builds.
   */
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
});
