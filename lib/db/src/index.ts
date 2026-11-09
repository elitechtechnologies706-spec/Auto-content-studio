import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;
// Supabase is the canonical application database in preview and production.
// Netlify may expose it as DATABASE_URL, but never accept a non-Supabase host.
const databaseUrlCandidates = [process.env.SUPABASE_DB_URL, process.env.DATABASE_URL]
  .filter((value): value is string => Boolean(value?.trim()));
const configuredDatabaseUrl = databaseUrlCandidates.find((value) => {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host.endsWith(".supabase.co") || host.endsWith(".pooler.supabase.com");
  } catch {
    return false;
  }
});

let poolOptions: ConstructorParameters<typeof Pool>[0];
if (configuredDatabaseUrl) {
  const databaseUrl = new URL(configuredDatabaseUrl);
  // Pass TLS through pg directly so a connection-string sslmode query cannot
  // replace this configuration. Supabase poolers may use a pooler certificate.
  databaseUrl.searchParams.delete("sslmode");
  databaseUrl.searchParams.delete("ssl");
  databaseUrl.searchParams.set("uselibpqcompat", "true");
  poolOptions = {
    connectionString: databaseUrl.toString(),
    ssl: { rejectUnauthorized: false },
  };
} else {
  // Keep the serverless app bootable when database secrets have not been set.
  // Database-backed endpoints will fail explicitly until a database is configured.
  poolOptions = {
    host: "127.0.0.1",
    port: 1,
    connectionTimeoutMillis: 1000,
  };
}

export const pool = new Pool(poolOptions);
export const db = drizzle(pool, { schema });

export * from "./schema";
