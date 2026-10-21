import fs from "node:fs";
import path from "node:path";

const required = [
  "SUPABASE_URL",
  "SUPABASE_KEY",
  "SUPABASE_DB_URL",
  "DATABASE_URL",
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "CLOUDINARY_UPLOAD_PRESET",
  "VITE_GOOGLE_CLIENT_ID",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
];

function parseDotEnv(contents) {
  const values = {};
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    values[match[1]] = value;
  }
  return values;
}

const dotenvPath = path.resolve(process.cwd(), ".env");
let dotenvValues = {};
if (fs.existsSync(dotenvPath)) {
  dotenvValues = parseDotEnv(fs.readFileSync(dotenvPath, "utf8"));
}

function getValue(name) {
  const fromProcess = process.env[name];
  if (typeof fromProcess === "string" && fromProcess.trim()) return fromProcess.trim();
  const fromFile = dotenvValues[name];
  return typeof fromFile === "string" ? fromFile.trim() : "";
}

const values = Object.fromEntries(required.map((name) => [name, getValue(name)]));
let missingCount = 0;

console.log("Auto Content Studio environment check");
for (const name of required) {
  const present = Boolean(values[name]);
  if (!present) missingCount += 1;
  console.log(`[${present ? "OK" : "MISSING"}] ${name}`);
}

if (missingCount > 0) {
  console.log("MISSING IN REPLIT - Also add to Netlify > Site Settings > Environment Variables and redeploy");
}

async function checkCloudinary() {
  const cloudName = values.CLOUDINARY_CLOUD_NAME || getValue("CLOUDINARY_CLOUD_NAME");
  const apiKey = values.CLOUDINARY_API_KEY || getValue("CLOUDINARY_CLOUD_KEY");
  const apiSecret = values.CLOUDINARY_API_SECRET || getValue("CLOUDINARY_CLOUD_SECRET");
  if (!cloudName || !apiKey || !apiSecret) {
    console.log("[Cloudinary ping] SKIPPED - cloud name, API key, or API secret is missing");
    return;
  }

  try {
    const auth = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/ping`,
      {
        method: "GET",
        headers: { authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(15000),
      },
    );
    console.log(`[Cloudinary ping] HTTP ${response.status}${response.ok ? " OK" : " error"}`);
  } catch (error) {
    const code = error && typeof error === "object" && "cause" in error && error.cause &&
      typeof error.cause === "object" && "code" in error.cause
      ? String(error.cause.code)
      : error instanceof Error
        ? error.name
        : "unknown";
    console.log(`[Cloudinary ping] FAILED (${code})`);
  }
}

checkCloudinary().catch(() => {
  console.log("[Cloudinary ping] FAILED (request error)");
});
