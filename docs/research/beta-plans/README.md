# Beta plans

Plans written on 2026-12-10 for Beta work. Each plan lists the owner decisions it needed; the
owner accepted every recommendation on 2026-12-10 ("all as recommended"). The outcome per plan:

- [photo-ai.md](photo-ai.md) (survey: [photo-ai-survey.md](photo-ai-survey.md)): Smart Denoise
  with NAFNet only (no SCUNet, whose training data includes WED); DDColor's ImageNet training data
  accepted; no Smart Deblur (GoPro training data is CC BY); Colorize downloaded once from our own
  domain on web and desktop, not bundled; no face restoration and no YuNet; the new rows go in the
  Filter menu; the CLI runs Smart Denoise on Node WASM; Blur Background uses U²-Net small.
- [speech-to-text.md](speech-to-text.md): Whisper with Silero VAD; Whisper's training-data note on
  `/licenses` and in `NOTICE.md`; web default model base; the desktop app bundles base and small and
  downloads turbo once from our own domain (native-compute.md's "never downloads" rule gets an
  own-domain exception); on-device transcription is not an AI control; dictation in the second
  batch; no speaker labels in Beta; Chinese output follows the UI language through an OpenCC table;
  SenseVoice and Paraformer stay out, Qwen3-ASR is evaluated after batch 1.
- [cloud-storage.md](cloud-storage.md): Google Drive first, then OneDrive, then Dropbox; a helper
  site of our own (`drive.gladoffice.com`); no token server; web tokens in memory only, Drive calls
  in their own worker; a changed file offers Save as a copy (default), Replace or Cancel; Drive
  stays off the CLI and MCP (parity allowlist). The AGENTS.md wording still needs the owner's
  approval of the exact text.

Not bundling the CUDA build in the Linux package for now; it is decided again after the
speech-to-text proof of concept measures turbo on CUDA.
