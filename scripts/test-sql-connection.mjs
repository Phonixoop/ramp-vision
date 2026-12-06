/**
 * Test SQL connectivity from the app server.
 * Usage: node scripts/test-sql-connection.mjs
 * Reads the same env file as the app, chosen by NODE_ENV in .env.
 */
import sql from "mssql";
import { loadAppEnv } from "./env-file.mjs";

loadAppEnv();

const server = process.env.SQL_SERVERIP;
const port = parseInt(process.env.SQL_PORT ?? "1433", 10);
const user = process.env.SQL_USER;
const password = process.env.SQL_PASSWORD;

console.log(`Testing SQL Server at ${server}:${port} as user ${user}...`);

try {
  const pool = await new sql.ConnectionPool({
    user,
    password,
    server,
    port,
    database: "",
    options: {
      encrypt: true,
      trustServerCertificate: true,
    },
  }).connect();

  const result = await pool.request().query("SELECT 1 AS ok");
  console.log("SUCCESS:", result.recordset);
  await pool.close();
  process.exit(0);
} catch (error) {
  console.error("FAILED:", error.message);
  process.exit(1);
}
