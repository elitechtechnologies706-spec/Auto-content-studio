import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderWhatsAppEndCard, runWithInput } from "../src/lib/media-processing.ts";

function createVideo(hasAudio, width = 320, height = 240) {
  const args = [
    "-hide_banner",
    "-loglevel", "error",
    "-f", "lavfi",
    "-i", `color=c=blue:s=${width}x${height}:r=25:d=1`,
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

test("media processing accepts EPIPE when a tool exits successfully before consuming all input", async () => {
  const output = await runWithInput("head", ["-c", "1"], Buffer.alloc(32 * 1024 * 1024, 97), 16);
  assert.deepEqual(output, Buffer.from("a"));
});

function createTrimmedWebm() {
  const source = createVideo(true);
  return execFileSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel", "error",
      "-i", "pipe:0",
      "-ss", "0.2",
      "-t", "0.55",
      "-map", "0:v:0",
      "-map", "0:a:0",
      "-c:v", "libvpx-vp9",
      "-deadline", "realtime",
      "-cpu-used", "8",
      "-crf", "38",
      "-b:v", "0",
      "-c:a", "libopus",
      "-b:a", "48k",
      "-f", "webm",
      "pipe:1",
    ],
    { input: source, maxBuffer: 10 * 1024 * 1024 },
  );
}

function createLogo() {
  return execFileSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel", "error",
      "-f", "lavfi",
      "-i", "color=c=red:s=64x32:d=1",
      "-frames:v", "1",
      "-c:v", "png",
      "-f", "image2pipe",
      "pipe:1",
    ],
    { maxBuffer: 1024 * 1024 },
  );
}

function readPixel(input, timeSeconds, x, y) {
  const pixels = execFileSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel", "error",
      "-i", "pipe:0",
      "-ss", String(timeSeconds),
      "-vf", `crop=2:2:${x}:${y},format=rgb24`,
      "-frames:v", "1",
      "-f", "rawvideo",
      "pipe:1",
    ],
    { input, maxBuffer: 1024 },
  );
  return pixels.subarray(0, 3);
}

function countBrightPixels(input, timeSeconds, x, y, width, height) {
  const pixels = execFileSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel", "error",
      "-i", "pipe:0",
      "-ss", String(timeSeconds),
      "-vf", `crop=${width}:${height}:${x}:${y},format=rgb24`,
      "-frames:v", "1",
      "-f", "rawvideo",
      "pipe:1",
    ],
    { input, maxBuffer: width * height * 3 },
  );
  let count = 0;
  for (let index = 0; index + 2 < pixels.length; index += 3) {
    if (pixels[index] > 150 && pixels[index + 1] > 150 && pixels[index + 2] > 150) count += 1;
  }
  return count;
}

function readAudioRms(input, startSeconds, durationSeconds) {
  const samples = execFileSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel", "error",
      "-i", "pipe:0",
      "-ss", String(startSeconds),
      "-t", String(durationSeconds),
      "-map", "0:a:0",
      "-f", "s16le",
      "-ac", "1",
      "-ar", "8000",
      "pipe:1",
    ],
    { input, maxBuffer: 64 * 1024 },
  );
  if (samples.length < 2) return 0;
  let sum = 0;
  let count = 0;
  for (let index = 0; index + 1 < samples.length; index += 2) {
    const value = samples.readInt16LE(index);
    sum += value * value;
    count += 1;
  }
  return Math.sqrt(sum / count);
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
        "-show_entries", "format=duration:format_tags=comment:stream=codec_type,width,height",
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

function assertPlayable(input) {
  execFileSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-f", "null", "-"],
    { input, maxBuffer: 1024 * 1024 },
  );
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

test("WhatsApp end card keeps portrait, square, and widescreen footage and closing text in frame", async () => {
  for (const { label, width, height } of [
    { label: "portrait", width: 360, height: 640 },
    { label: "square", width: 360, height: 360 },
    { label: "widescreen", width: 640, height: 360 },
  ]) {
    const ended = await renderWhatsAppEndCard(
      createVideo(true, width, height),
      "Market Garden",
      "256700123456",
    );
    const probe = probeVideo(ended);
    const video = probe.streams.find((stream) => stream.codec_type === "video");
    assert.equal(video.width, width, `${label} output width`);
    assert.equal(video.height, height, `${label} output height`);
    assert.ok(Number(probe.format.duration) >= 3.8, `${label} closing screen duration`);
    assert.ok(Number(probe.format.duration) <= 4.2, `${label} playable duration`);
    assert.deepEqual(
      probe.streams.map((stream) => stream.codec_type).sort(),
      ["audio", "video"],
      `${label} audio and video streams`,
    );
    assert.ok(readAudioRms(ended, 0.1, 0.4) > 100, `${label} source audio remains audible`);

    const footage = readPixel(ended, 0.5, Math.floor(width / 2), Math.floor(height / 2));
    assert.ok(footage[2] > footage[0] + 100, `${label} source footage remains visible`);

    const titleY = Math.floor(height * 0.33);
    const titleHeight = Math.ceil(height * 0.09);
    assert.ok(
      countBrightPixels(ended, 2.5, 0, titleY, width, titleHeight) > 30,
      `${label} closing title is rendered`,
    );
    assert.ok(
      countBrightPixels(ended, 2.5, 0, Math.floor(height * 0.43), width, Math.ceil(height * 0.1)) > 30,
      `${label} business name is rendered`,
    );
    assert.ok(
      countBrightPixels(ended, 2.5, 0, Math.floor(height * 0.53), width, Math.ceil(height * 0.1)) < 30,
      `${label} WhatsApp number is not rendered`,
    );
    assertPlayable(ended);
  }
});

test("a trimmed Create-flow WebM keeps its audio and receives exactly one WhatsApp ending", async () => {
  const trimmed = createTrimmedWebm();
  const ended = await renderWhatsAppEndCard(trimmed, "Market Garden", "256700123456");
  const probe = probeVideo(ended);
  assert.equal(probe.format.tags.comment, "Auto Content Studio WhatsApp end card 256700123456");
  assert.ok(Number(probe.format.duration) >= 3.4);
  assert.ok(Number(probe.format.duration) <= 3.8);
  assert.deepEqual(
    probe.streams.map((stream) => stream.codec_type).sort(),
    ["audio", "video"],
  );
  assert.ok(readAudioRms(ended, 0.1, 0.3) > 100);
  const trimmedFootage = readPixel(ended, 0.2, 160, 120);
  assert.ok(trimmedFootage[2] > trimmedFootage[0] + 100);
  assert.ok(countBrightPixels(ended, 2, 0, 70, 320, 40) > 30);
  assert.deepEqual(await renderWhatsAppEndCard(ended, "Market Garden", "256700123456"), ended);
  assertPlayable(ended);
});

test("WhatsApp end card uses saved brand colors and overlays the saved logo", async () => {
  const ended = await renderWhatsAppEndCard(
    createVideo(true),
    "Market Garden",
    "256700123456",
    {
      brandColors: ["#123456", "#ffcc00"],
      logoAsset: { bytes: createLogo(), extension: "png" },
    },
  );
  const background = readPixel(ended, 2, 10, 120);
  assert.ok(Math.abs(background[0] - 0x12) < 12);
  assert.ok(Math.abs(background[1] - 0x34) < 12);
  assert.ok(Math.abs(background[2] - 0x56) < 12);
  const logoCenter = readPixel(ended, 2, 160, 60);
  assert.ok(logoCenter[0] > logoCenter[1] + 50);
  assert.ok(logoCenter[0] > logoCenter[2] + 50);
});
