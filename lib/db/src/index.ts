import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;
// Prefer Netlify's direct PostgreSQL connection string; retain the legacy Supabase alias.
const configuredDatabaseUrl =
  process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;

let poolOptions: ConstructorParameters<typeof Pool>[0];
if (configuredDatabaseUrl) {
  const databaseUrl = new URL(configuredDatabaseUrl);
  databaseUrl.searchParams.set("sslmode", "require");
  databaseUrl.searchParams.set("uselibpqcompat", "true");
  poolOptions = { connectionString: databaseUrl.toString() };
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
