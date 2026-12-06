/**
 * Shared ADO.NET connection-string parsing for the read-only external servers.
 *
 * The desktop app stores `Data Source=tcp:host,port;Initial Catalog=…;User ID=…`
 * strings, which `mssql` does not accept directly.
 */
import type sql from "mssql";

export function parseAdoConnectionString(
  connectionString: string,
  fallbackDatabase: string,
): sql.config {
  const parts = new Map<string, string>();
  for (const segment of connectionString.split(";")) {
    const separator = segment.indexOf("=");
    if (separator <= 0) continue;
    parts.set(
      segment.slice(0, separator).trim().toLowerCase(),
      segment.slice(separator + 1).trim(),
    );
  }

  let server = (parts.get("data source") ?? parts.get("server") ?? "").replace(
    /^tcp:/iu,
    "",
  );
  let port = 1433;
  const comma = server.lastIndexOf(",");
  if (comma > 0) {
    port = Number(server.slice(comma + 1)) || 1433;
    server = server.slice(0, comma);
  }

  return {
    server,
    port,
    database:
      parts.get("initial catalog") ?? parts.get("database") ?? fallbackDatabase,
    user: parts.get("user id") ?? parts.get("uid") ?? parts.get("user") ?? "",
    password: parts.get("password") ?? parts.get("pwd") ?? "",
    options: {
      encrypt: (parts.get("encrypt") ?? "").toLowerCase() === "true",
      trustServerCertificate: true,
      // Node forbids IP literals as TLS SNI.
      ...(/^\d{1,3}(?:\.\d{1,3}){3}$/u.test(server)
        ? { serverName: "localhost" }
        : {}),
    },
    pool: { max: 5, min: 0, idleTimeoutMillis: 30_000 },
  };
}
