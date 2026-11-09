---
name: External editor audio sources
description: Cross-origin audio source and licensing constraints for the browser editor.
---

Do not depend on direct Pixabay-hosted MP3 URLs in the browser editor unless a live request confirms cross-origin access. The direct URLs checked for this build returned HTTP 403, so the editor uses direct free-license Archive.org and Freesound streams with source and license links; no audio files are bundled.

**Why:** A direct external source can be licensed yet still deny browser hotlinking, making the preview and export fail.

**How to apply:** Before adding an audio URL, verify that it returns an audio content type with a range request and supports cross-origin playback. Keep attribution and license terms visible beside the track.
