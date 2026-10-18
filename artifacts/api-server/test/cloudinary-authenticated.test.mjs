import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  cloudinaryMediaRoute,
  createCloudinaryDeliveryUrl,
  createCloudinaryUploadSignature,
} from "../src/lib/cloudinary.ts";

const originalEnv = {
  cloudName: process.env.CLOUDINARY_CLOUD_NAME,
  apiKey: process.env.CLOUDINARY_API_KEY,
  cloudKey: process.env.CLOUDINARY_CLOUD_KEY,
  apiSecret: process.env.CLOUDINARY_API_SECRET,
  cloudSecret: process.env.CLOUDINARY_CLOUD_SECRET,
};

test("Cloudinary upload signatures require authenticated delivery", () => {
  process.env.CLOUDINARY_CLOUD_NAME = "demo";
  process.env.CLOUDINARY_CLOUD_KEY = "test-key";
  process.env.CLOUDINARY_CLOUD_SECRET = "test-secret";
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;

  const signed = createCloudinaryUploadSignature({
    folder: "autocontentstudio/test-client/images",
    resourceType: "image",
  });
  const expectedPayload = [
    `overwrite=false`,
    `public_id=${signed.publicId}`,
    `timestamp=${signed.timestamp}`,
    "type=authenticated",
  ].sort().join("&");
  const expectedSignature = createHash("sha1")
    .update(`${expectedPayload}test-secret`)
    .digest("hex");

  assert.equal(signed.deliveryType, "authenticated");
  assert.equal(signed.signature, expectedSignature);
  assert.match(signed.uploadUrl, /\/image\/upload$/);
  assert.equal(signed.publicId.startsWith(`${signed.folder}/`), true);
});

test("authenticated Cloudinary delivery URLs are signed and scoped API URLs stay stable", () => {
  process.env.CLOUDINARY_CLOUD_NAME = "demo";
  process.env.CLOUDINARY_CLOUD_KEY = "test-key";
  process.env.CLOUDINARY_CLOUD_SECRET = "test-secret";
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;

  const url = createCloudinaryDeliveryUrl({
    publicId: "autocontentstudio/test-client/videos/sample",
    resourceType: "video",
    deliveryType: "authenticated",
    version: 123,
    variant: "thumbnail",
  });

  assert.match(url, /^https:\/\/res\.cloudinary\.com\/demo\/video\/authenticated\/s--[^/]+--\/[^/]*f_jpg,/);
  assert.match(url, /\/v123\/autocontentstudio\/test-client\/videos\/sample\.jpg/);
  assert.equal(url.includes("test-secret"), false);
  assert.equal(url.includes("?_a="), false);
  assert.equal(cloudinaryMediaRoute("test-id", "content"), "/api/media-assets/test-id/content");
});

test.after(() => {
  const restore = (key, value) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  restore("CLOUDINARY_CLOUD_NAME", originalEnv.cloudName);
  restore("CLOUDINARY_API_KEY", originalEnv.apiKey);
  restore("CLOUDINARY_CLOUD_KEY", originalEnv.cloudKey);
  restore("CLOUDINARY_API_SECRET", originalEnv.apiSecret);
  restore("CLOUDINARY_CLOUD_SECRET", originalEnv.cloudSecret);
});
