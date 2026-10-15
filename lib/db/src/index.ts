import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.SUPABASE_DB_URL) {
  throw new Error(
    "SUPABASE_DB_URL must be set to connect to the configured Supabase database.",
  );
}

const databaseUrl = new URL(process.env.SUPABASE_DB_URL);
databaseUrl.searchParams.set("sslmode", "require");
databaseUrl.searchParams.set("uselibpqcompat", "true");

export const pool = new Pool({ connectionString: databaseUrl.toString() });
export const db = drizzle(pool, { schema });

export * from "./schema";
