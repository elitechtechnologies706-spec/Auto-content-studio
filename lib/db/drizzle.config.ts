import { defineConfig } from "drizzle-kit";
import path from "path";

if (!process.env.SUPABASE_DB_URL) {
  throw new Error("SUPABASE_DB_URL must be set to push the Supabase schema");
}

const databaseUrl = new URL(process.env.SUPABASE_DB_URL);
databaseUrl.searchParams.set("sslmode", "require");
databaseUrl.searchParams.set("uselibpqcompat", "true");

export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  dialect: "postgresql",
  dbCredentials: {
    url: databaseUrl.toString(),
  },
});
