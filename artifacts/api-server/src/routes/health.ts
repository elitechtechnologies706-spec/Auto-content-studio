import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";

const router: IRouter = Router();

export function getEnvironmentHealth() {
  const cloudinaryStatus = {
    cloud_name: Boolean(process.env.CLOUDINARY_CLOUD_NAME?.trim()),
    api_key: Boolean(process.env.CLOUDINARY_API_KEY?.trim()),
    api_secret: Boolean(process.env.CLOUDINARY_API_SECRET?.trim()),
    upload_preset: Boolean(process.env.CLOUDINARY_UPLOAD_PRESET?.trim()),
  };
  const supabase = {
    url: Boolean(process.env.SUPABASE_URL?.trim()),
    key: Boolean(process.env.SUPABASE_KEY?.trim()),
    db_url: Boolean(process.env.SUPABASE_DB_URL?.trim()),
    database_url: Boolean(process.env.DATABASE_URL?.trim()),
    vite_url: Boolean(process.env.VITE_SUPABASE_URL?.trim()),
    anon_key: Boolean(process.env.VITE_SUPABASE_ANON_KEY?.trim()),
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

export default router;
