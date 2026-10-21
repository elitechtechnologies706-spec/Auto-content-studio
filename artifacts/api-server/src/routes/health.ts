import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getCloudinaryConfig } from "../lib/cloudinary";

const router: IRouter = Router();

export function getEnvironmentHealth() {
  const cloudinary = getCloudinaryConfig();
  const cloudinaryStatus = {
    cloud_name: Boolean(process.env.CLOUDINARY_CLOUD_NAME?.trim()),
    api_key: Boolean((process.env.CLOUDINARY_API_KEY || process.env.CLOUDINARY_CLOUD_KEY)?.trim()),
    api_secret: Boolean((process.env.CLOUDINARY_API_SECRET || process.env.CLOUDINARY_CLOUD_SECRET)?.trim()),
  };
  const supabase = {
    url: Boolean((process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL)?.trim()),
    anon_key: Boolean((process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_KEY)?.trim()),
    service_role: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
  };
  const google = {
    client_id: Boolean(process.env.VITE_GOOGLE_CLIENT_ID?.trim()),
  };
  const openai = {
    api_key: Boolean(process.env.OPENAI_API_KEY?.trim()),
  };
  const cloudinaryReady = Boolean(cloudinary);
  const supabaseReady = Object.values(supabase).every(Boolean);
  const googleReady = Object.values(google).every(Boolean);
  const openaiReady = Object.values(openai).every(Boolean);
  const uploadPresetReady = Boolean(process.env.CLOUDINARY_UPLOAD_PRESET?.trim());

  return {
    cloudinary: cloudinaryStatus,
    supabase,
    google,
    openai,
    all_ready: cloudinaryReady && uploadPresetReady && supabaseReady && googleReady && openaiReady,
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
