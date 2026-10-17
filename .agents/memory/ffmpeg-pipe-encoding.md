---
name: FFmpeg pipe encoding
description: Constraints for generating playable MP4 media directly from an FFmpeg stdout pipe.
---

When writing MP4 output to stdout, use fragmented MP4 flags such as `frag_keyframe+empty_moov`; `faststart` requires a seekable output and fails on a pipe. Keep FFmpeg filter-graph text simple and sanitize dynamic labels rather than relying on fragile multi-layer escaping. For input piped to FFmpeg, treat stdin `EPIPE` as a normal early close and wait for the child exit code; frame extraction can finish successfully before consuming the entire upload.

**Why:** App-generated media is buffered in memory and written to private object storage, so FFmpeg output is streamed through stdout instead of a temporary file. Unseekable output and filter escaping caused real encode failures; treating successful early input closure as an error also prevented video thumbnails and media analysis from completing.

**How to apply:** For future FFmpeg transformations that write to `pipe:1`, verify muxer flags with a short generated sample, and test both media with audio and media without audio.
