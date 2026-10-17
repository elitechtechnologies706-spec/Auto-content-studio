import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderWhatsAppEndCard } from "../src/lib/media-processing.ts";

function createVideo(hasAudio) {
  const args = [
    "-hide_banner",
    "-loglevel", "error",
    "-f", "lavfi",
    "-i", "color=c=blue:s=320x240:r=25:d=1",
  ];
  if (hasAudio) {
    args.push("-f", "lavfi", "-i", "sine=frequency=1000:duration=1");
  }
  args.push(
    "-t", "1",
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
  );
  if (hasAudio) args.push("-c:a", "aac");
  args.push("-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1");
  return execFileSync("ffmpeg", args, { maxBuffer: 10 * 1024 * 1024 });
}

function probeVideo(input) {
  const directory = mkdtempSync(join(tmpdir(), "whatsapp-end-card-"));
  const path = join(directory, "video.mp4");
  try {
    writeFileSync(path, input);
    const result = execFileSync(
      "ffprobe",
      [
        "-v", "error",
        "-show_entries", "format=duration:format_tags=comment:stream=codec_type",
        "-of", "json",
        path,
      ],
      { maxBuffer: 64 * 1024, encoding: "utf8" },
    );
    return JSON.parse(result);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("WhatsApp end card extends video, preserves audio, and avoids duplicate cards", async () => {
  const source = createVideo(true);
  const ended = await renderWhatsAppEndCard(source, "Milly's Shop", "256700123456");
  const probe = probeVideo(ended);
  assert.ok(Number(probe.format.duration) >= 3.8);
  assert.equal(probe.format.tags.comment, "Auto Content Studio WhatsApp end card 256700123456");
  assert.deepEqual(
    probe.streams.map((stream) => stream.codec_type).sort(),
    ["audio", "video"],
  );
  assert.deepEqual(await renderWhatsAppEndCard(ended, "Milly's Shop", "256700123456"), ended);
});

test("WhatsApp end card adds a silent audio track when the source has no audio", async () => {
  const ended = await renderWhatsAppEndCard(createVideo(false), "Market Garden", "256700123456");
  const probe = probeVideo(ended);
  assert.ok(Number(probe.format.duration) >= 3.8);
  assert.deepEqual(
    probe.streams.map((stream) => stream.codec_type).sort(),
    ["audio", "video"],
  );
});
