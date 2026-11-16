import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";

const router: IRouter = Router();

export function getPublicDebugEnvironment(env: Record<string, string | undefined> = process.env) {
  const supabaseUrl =
    env.SUPABASE_URL?.trim() ||
    env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    env.VITE_SUPABASE_URL?.trim() ||
    "";
  const supabaseAnonKey =
    env.SUPABASE_ANON_KEY?.trim() ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    env.SUPABASE_KEY?.trim() ||
    env.VITE_SUPABASE_ANON_KEY?.trim() ||
    "";
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  // Supabase must win over Replit's runtime DATABASE_URL in preview.
  const databaseUrl = env.SUPABASE_DB_URL?.trim() || env.DATABASE_URL?.trim() || "";
  let databaseHost = "MISSING";
  if (databaseUrl) {
    try {
      databaseHost = new URL(databaseUrl).hostname || "INVALID";
    } catch {
      databaseHost = "INVALID";
    }
  }
  return {
    SUPABASE_URL: supabaseUrl ? "FOUND" : "MISSING",
    SUPABASE_ANON_KEY: supabaseAnonKey ? "FOUND" : "MISSING",
    SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey ? "FOUND" : "MISSING",
    DATABASE_URL: databaseUrl ? "FOUND" : "MISSING",
    SUPABASE_DB_URL: env.SUPABASE_DB_URL?.trim() ? "FOUND" : "MISSING",
    DATABASE_URL_HOST: databaseHost,
  } as const;
}

export function getEnvironmentHealth() {
  const runtimeEnvironment = {
    SUPABASE_URL: Boolean(process.env.SUPABASE_URL?.trim()),
    SUPABASE_ANON_KEY: Boolean(process.env.SUPABASE_ANON_KEY?.trim()),
    SUPABASE_KEY: Boolean(process.env.SUPABASE_KEY?.trim()),
    VITE_SUPABASE_URL: Boolean(process.env.VITE_SUPABASE_URL?.trim()),
    VITE_SUPABASE_ANON_KEY: Boolean(process.env.VITE_SUPABASE_ANON_KEY?.trim()),
    NEXT_PUBLIC_SUPABASE_URL: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()),
    SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    DATABASE_URL: Boolean(process.env.DATABASE_URL?.trim()),
    SUPABASE_DB_URL: Boolean(process.env.SUPABASE_DB_URL?.trim()),
    SESSION_SECRET: Boolean(process.env.SESSION_SECRET?.trim()),
    JWT_SECRET: Boolean(process.env.JWT_SECRET?.trim()),
    CLOUDINARY_CLOUD_NAME: Boolean(process.env.CLOUDINARY_CLOUD_NAME?.trim()),
    CLOUDINARY_API_KEY: Boolean(process.env.CLOUDINARY_API_KEY?.trim()),
    CLOUDINARY_API_SECRET: Boolean(process.env.CLOUDINARY_API_SECRET?.trim()),
  };
  const cloudinaryStatus = {
    cloud_name: Boolean(process.env.CLOUDINARY_CLOUD_NAME?.trim()),
    api_key: Boolean(process.env.CLOUDINARY_API_KEY?.trim()),
    api_secret: Boolean(process.env.CLOUDINARY_API_SECRET?.trim()),
    upload_preset: Boolean(process.env.CLOUDINARY_UPLOAD_PRESET?.trim()),
  };
  const supabase = {
    url: Boolean((
      process.env.SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL
    )?.trim()),
    key: Boolean(
      process.env.SUPABASE_ANON_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
      process.env.SUPABASE_KEY?.trim() ||
      process.env.VITE_SUPABASE_ANON_KEY?.trim(),
    ),
    db_url: Boolean(process.env.SUPABASE_DB_URL?.trim()),
    database_url: Boolean(process.env.DATABASE_URL?.trim()),
    vite_url: Boolean(process.env.VITE_SUPABASE_URL?.trim()),
    anon_key: Boolean(
      process.env.SUPABASE_ANON_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
      process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
      process.env.SUPABASE_KEY?.trim(),
    ),
    service_role: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
  };
  const google = {
    client_id: Boolean(process.env.VITE_GOOGLE_CLIENT_ID?.trim()),
  };
  const ai = {
    gemini_api_key: Boolean(process.env.GEMINI_API_KEY?.trim()),
    groq_api_key: Boolean(process.env.GROQ_API_KEY?.trim()),
  };
  const cloudinaryReady = Object.values(cloudinaryStatus).every(Boolean);
  const supabaseReady = Boolean(
    supabase.url &&
    supabase.key &&
    (supabase.db_url || supabase.database_url) &&
    supabase.vite_url &&
    supabase.anon_key &&
    supabase.service_role,
  );
  const googleReady = google.client_id;
  const aiReady = ai.gemini_api_key || ai.groq_api_key;

  return {
    runtime_environment: runtimeEnvironment,
    cloudinary: cloudinaryStatus,
    supabase,
    google,
    ai,
    all_ready: cloudinaryReady && supabaseReady && googleReady && aiReady,
  };
}

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

router.get("/health/env", (_req, res) => {
  res.json(getEnvironmentHealth());
});

router.get("/debug", (_req, res) => {
  res.json(getPublicDebugEnvironment());
});

export default router;
