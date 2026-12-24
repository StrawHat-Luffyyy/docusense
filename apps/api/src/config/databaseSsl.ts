const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

export interface DatabaseSslSettings {
  DATABASE_SSL?: "verify" | "no-verify" | "disable";
  DATABASE_SSL_CA?: string;
}

/**
 * Works out TLS for the database. Remote databases are verified unless
 * DATABASE_SSL, or sslmode in the URL, explicitly says otherwise.
 */
export function resolveDatabaseSsl(
  databaseUrl: string,
  settings: DatabaseSslSettings,
) {
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get("sslmode");

  let mode = settings.DATABASE_SSL;
  if (!mode) {
    if (sslmode === "disable" || sslmode === "no-verify") mode = sslmode;
    else if (!sslmode && LOCAL_HOSTS.includes(url.hostname)) mode = "disable";
    else mode = "verify";
  }

  // pg lets these URL parameters silently replace the ssl option below
  url.searchParams.delete("sslmode");
  url.searchParams.delete("ssl");

  return {
    connectionString: url.toString(),
    ssl:
      mode === "disable"
        ? false
        : {
            rejectUnauthorized: mode === "verify",
            ...(settings.DATABASE_SSL_CA && {
              ca: settings.DATABASE_SSL_CA.replace(/\\n/g, "\n"),
            }),
          },
  };
}
