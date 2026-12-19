# Photo AI in the Image editor: Beta plan

Owner request 2026-12-10. Written 2026-12-10 (Opus 5.5, read-only on the repo). Builds on
`REPORT.md` (same folder) and on the licence checks of today (§3, with sources). Nothing was
downloaded or run; speeds are derived from the measured upscaler numbers in
`docs/spec/native-compute.md` (feat/native-int) unless marked measured.

## Summary (one page)

**Ship in Beta, ranked by user value ÷ cost**

| #   | Feature (menu row)                              | Model                                                                                                                 | New download (web)                | Web                                     | Desktop             | Licence state                              |
| --- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------- | --------------------------------------- | ------------------- | ------------------------------------------ |
| 1   | **Smart Denoise…** (Filter › Smart)             | NAFNet-SIDD w32 (MIT code, SIDD data MIT) **or** SCUNet real (Apache-2.0; data DIV2K/Flickr2K/WED) — bake-off decides | ≈ 35–40 MB                        | WebGPU good; WASM slow (estimate shown) | GPU via native ONNX | NAFNet clean; SCUNet needs WED ruling (D1) |
| 2   | **Blur Background…** (Filter › Blur)            | none new: the shipped U²-Net small cut-out + a lens blur                                                              | 0 (shared with Remove background) | yes                                     | yes                 | done (already shipped)                     |
| 3   | **Remove Scratches & Dust…** (Filter › Noise)   | none: classical detector + existing Content-aware / Smart fill                                                        | 0                                 | yes                                     | yes                 | none                                       |
| 4   | **Colorize…** (Filter › Smart)                  | DDColor tiny (code + weights Apache-2.0; data ImageNet)                                                               | ≈ 130 MB                          | WebGPU seconds; WASM one pass ≈ 15–60 s | GPU                 | ImageNet ruling (D2), size ruling (D4)     |
| 5   | **Smart Deblur…** (Filter › Smart), conditional | NAFNet-GoPro w32 (MIT; data GoPro CC BY 4.0)                                                                          | ≈ 35–60 MB                        | WebGPU; WASM slow                       | GPU                 | GoPro CC-BY ruling (D3); motion only       |

**Not in Beta:** face restoration (GFPGAN, RestoreFormer++, CodeFormer: FFHQ is CC BY-NC-SA 4.0,
GFPGAN's LICENSE carries NVIDIA NC and DFDNet CC BY-NC-SA parts; owner already refused FFHQ for
MI-GAN), YuNet (WIDER FACE is CC BY-NC-ND; only needed for faces), learned low-light (LOL has no
licence, FiveK research-only, DarkIR weights CC BY 4.0), learned white balance (all sRGB models NC;
Alpha's Auto Color + neutral picker cover it), JPEG model (FBCNN is 144 MB fp16; Smart Upscale's
Keep size already cleans JPEG blocks), relighting (IC-Light: 1.7 GB SD1.5, OpenRAIL-M), depth
(Depth Anything V2 Small is Apache-2.0, 50 MB fp16, but Blur Background does without it; Base/
Large are NC; Depth Pro research-only), old-photo network of Microsoft's "Bringing Old Photos
Back to Life" (README says MIT and "for academic research use only"; private data).

**UI:** a new last group **Smart** in the Filter menu (Smart Denoise…, Colorize…, Smart Deblur…)
plus Blur Background… and Remove Scratches & Dust… beside their classical twins; Image menu
unchanged. One shared dialog generalised from Smart Upscale & Enhance (mode chips, before/after
crop, estimate, first-use download note, background job with progress and Cancel, one undo step,
result as a new layer if the layer changed). Auto Enhance… stays modelless but points to Smart
Denoise… when it measures strong noise.

**Hosting:** each model is a release pack (like `inpaint`), served from our own origin in ≤ 20 MiB
gzipped pieces through `@gladoffice/heavy-files`, on the one onnxruntime-web runtime; no
third-party request. Not precached for offline. Desktop carries Smart Denoise; Colorize's 130 MB is
an owner choice (carry vs page-download).

**Ops:** `smartDenoise`, `blurBackground`, `removeScratches`, `colorize`, `smartDeblur` as
`image_apply` ops (app assistant, CLI and MCP through the live tab, like `upscale`);
`blurBackground` and `removeScratches` also run in the file-based CLI (cut-out already runs in Node;
the scratch detector is pure code); `smartDenoise` in Node WASM proposed; `colorize` and
`smartDeblur` on the parity allowlist with the `upscale` reason.

**Owner decisions needed (§8):** D1 WED data (SCUNet) or NAFNet-SIDD only; D2 ImageNet data for
DDColor (same class as DIV2K/Places2, accepted before); D3 GoPro CC BY 4.0 training data vs the
"no CC-BY assets" rule (deblur in or out); D4 Colorize 130 MB (web download OK? desktop carry or
fetch from our domain?); D5 confirm no face restoration / no YuNet in Beta; D6 Filter-menu Smart
group (vs Image menu); D7 CLI runs Smart Denoise in Node WASM or allowlist.

**Effort (agent time):** Phase 0 bake-off + conversions ≈ 3–4 h; shared dialog + Smart Denoise ≈
1 day; Blur Background ≈ 0.5 day; Remove Scratches ≈ 1 day (tuning); Colorize ≈ 0.5–1 day;
Deblur ≈ 0.5 day on top of Denoise (same graph family).

---

## 1. What exists (read on 2026-12-10)

- **Models today** (`packages/cutout`): U²-Net small (Remove background, `u2netp_fp16.onnx`
  2.4 MB, in git), Real-ESRGAN general x4v3 (Smart Upscale & Enhance, 2.4 MB, in git), MI-GAN 512
  (Smart fill, 14.2 MB, `inpaint` release pack). One worker for cut-out + upscale, one for AI fill;
  one onnxruntime-web 1.31.1 (`ort/<hash>/`), WebGPU first, WASM fallback
  (`@gladoffice/heavy-files/ort`, `withBackend`).
- **Heavy files** (`packages/heavy-files`, architecture.md › Heavy files on use): content-hashed
  folders, ≤ 20 MiB gzipped pieces, `files.json`, worker download with progress and Cancel, own
  service-worker cache per folder; `filesInApp()` true in desktop/mobile (no download note there).
- **Native** (feat/native-int, native-compute.md): `native_onnx_load/run/release`, CUDA /
  DirectML / Core ML; workers reach it through `serveNativeOnnx(worker)`; native used only with a
  GPU provider (native CPU ≈ WASM). No float16 tensors at the IPC (fp16 inside the model is fine).
  Measured: Real-ESRGAN 324² tile CUDA 234 ms vs WASM 10–100 s (load 50–70).
- **Image menu** (`editor/menu-rows.ts` on feat/image-auto-adjust): Adjustments ▸ | Auto Tone,
  Auto Color, Auto Enhance… | Image size…, Smart Upscale & Enhance…, Canvas size…, Fit canvas |
  Image rotation ▸ | Remove background…, Recognize text… | Pixel art. **Filter menu** holds
  Gaussian blur, Unsharp mask, Add noise, Reduce noise, Pixelate, Motion blur, High pass, …
- **Auto Enhance…** (Alpha, classical): measures exposure, cast, noise (Immerkaer σ), softness
  (Laplacian), B/W; steps Reduce noise → Levels → Temperature/Tint → Unsharp mask.
- **Ops:** `upscale` and `removeBackground` are `image_apply` ops with `needs: 'model'`; the
  file-based CLI runs the cut-out (onnxruntime-web WASM in Node, `@gladoffice/cutout/node`) and
  refuses `upscale` (live tab instead).

## 2. Candidates per task

Sizes: params from papers/repos; ONNX sizes measured on existing exports where stated, else
derived (fp32 ≈ 4 B/param, fp16 half). Speed classes derived from MACs per pixel against the
measured Real-ESRGAN x4v3 (≈ 1.2 M MACs per input pixel, est.).

### 2.1 Denoise

| Model                      | Code / weights                                              | Training data                                                                                                                                       | Size                                                              | Cost                                                    | Notes                                                                                                                              |
| -------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **NAFNet-SIDD w32**        | MIT (weights: no separate statement; Google Drive)          | SIDD (MIT)                                                                                                                                          | params to measure (w32 ≈ 16 GMACs at 256² per paper)              | ≈ 0.25 M MAC/px: ~4× cheaper than Real-ESRGAN per pixel | Pure conv + simple gate: best WebGPU/WASM fit. PSNR SIDD 39.97. SIDD is phone-sensor noise; generalisation to JPEG'd noise to test |
| **SCUNet color real PSNR** | Apache-2.0 (weights in KAIR release, no separate statement) | Gaussian models: WED (non-commercial research), DIV2K (academic research), Flickr2K (no licence); real model: synthetic pairs, source set not named | 17.9 M; fp32 ONNX 77 MB measured (Heliosoph export), fp16 ≈ 37 MB | 67 GFLOPs at 256² ≈ 1 M MAC/px (≈ Real-ESRGAN)          | Best blind real-world denoiser of the permissive set; Swin blocks: WebGPU slower than conv; H, W multiples of 64 after padding     |
| Restormer real denoise     | MIT                                                         | SIDD                                                                                                                                                | 26 M, fp32 ≈ 105 MB                                               | heavy (transposed attention)                            | desktop-only class; no ONNX found                                                                                                  |
| DRUNet color               | MIT                                                         | BSD400, WED, DIV2K, Flickr2K                                                                                                                        | 32.6 M, fp32 131 MB measured                                      | 143 GFLOPs at 256²                                      | needs a noise level; too big                                                                                                       |
| FFDNet                     | MIT                                                         | (unverified)                                                                                                                                        | ≈ 0.85 M, 3.4 MB                                                  | tiny                                                    | needs a noise level map (Auto Enhance's σ can supply it); weak on real noise                                                       |
| CGNet (2024)               | MIT                                                         | SIDD                                                                                                                                                | ckpt on Drive                                                     | —                                                       | only SIDD checkpoint released; no clear win over NAFNet                                                                            |
| MambaIR v2                 | Apache-2.0                                                  | —                                                                                                                                                   | —                                                                 | —                                                       | selective-scan kernels: ONNX/WASM export unlikely                                                                                  |
| PromptIR                   | Academic Public License (no commercial)                     | —                                                                                                                                                   | —                                                                 | —                                                       | **unusable**                                                                                                                       |
| AnyIR, MoCE-IR             | no licence                                                  | —                                                                                                                                                   | —                                                                 | —                                                       | **unusable**                                                                                                                       |

**Recommendation:** Phase 0 bake-off of NAFNet-SIDD w32 vs SCUNet real on 12 real noisy photos
(phone night shots, high-ISO camera JPEGs) + synthetic σ 10/25/50. Ship NAFNet unless SCUNet is
clearly better on real JPEG noise (it often is: SIDD-trained models can over-smooth or leave JPEG
blotches) **and** the owner accepts WED (D1). One model only.

### 2.2 Deblur / sharpen

| Model                                 | Licence                         | Data                                       | Size                        | Notes                                                                                      |
| ------------------------------------- | ------------------------------- | ------------------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------ |
| **NAFNet-GoPro w32**                  | MIT                             | GoPro_Large CC BY 4.0                      | to measure (enc [1,1,1,28]) | motion blur only, PSNR GoPro 32.87; real hand-shake differs from GoPro synthetic averaging |
| Restormer motion / defocus            | MIT                             | GoPro (CC BY 4.0) / DPDD (terms not found) | 26 M, 105 MB fp32           | heavy; defocus data unclear                                                                |
| opencv_zoo NAFNet (REDS w64, 2025-05) | MIT                             | REDS (terms not checked)                   | 91.7 MB ONNX                | deblur on video frames; unverified content                                                 |
| DarkIR (CVPR 2025)                    | code MIT, **weights CC BY 4.0** | LOLBlur, LOL…                              | 3.3 M (m), 13 M (l)         | joint low-light+deblur; weights themselves CC BY: conflicts with "no CC-BY assets"         |

Classical sharpening (Unsharp mask, High pass) already exists. Deblur is **P3, conditional on D3**.

### 2.3 Speed estimates (to be measured in Phase 0)

Anchor (measured, native-compute.md, loaded machine): Real-ESRGAN tile 324² (105 k px):
CUDA 0.23 s, WASM 10–60 s. 1024 × 768 upscale on WASM ≈ 5 min (image-editor.md).

| Job                                          | CUDA (RTX 3050 Ti) | WebGPU (est.) | WASM (est.)                                       |
| -------------------------------------------- | ------------------ | ------------- | ------------------------------------------------- |
| Denoise 12 MP, SCUNet (≈ Real-ESRGAN per px) | ≈ 30 s             | 2–5 min       | 40–80 min: offer, but the estimate makes it clear |
| Denoise 12 MP, NAFNet w32 (~¼ the MACs)      | ≈ 10 s             | 30 s–2 min    | 10–20 min                                         |
| Colorize, one 512² pass, DDColor tiny        | < 0.5 s            | 1–3 s         | 15–60 s                                           |
| Deblur 12 MP, NAFNet w32 GoPro               | ≈ 15 s             | 1–2 min       | 15–30 min                                         |

This is the main argument for NAFNet on the web: denoise is useful on full-size phone photos.

### 2.4 Colorize

| Model                         | Licence                                                                                                 | Data                                               | Size                                                                                             | Notes                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| **DDColor tiny (paper_tiny)** | code Apache-2.0; weights Apache-2.0 (HF tag, piddnad/ddcolor_paper_tiny); repo active (push 2026-01-17) | ImageNet (non-commercial research/education terms) | 55 M; fp32 ≈ 220 MB, fp16 ≈ 130 MB (community export edgetools/ddcolor, fixed 512², float32 I/O) | best quality of the permissive set; official `scripts/export_onnx.py`; we convert ourselves |
| DDColor L / artistic          | as above                                                                                                | ImageNet; artistic adds private data               | 912 MB                                                                                           | too large; artistic: avoid                                                                  |
| Zhang ECCV16 / SIGGRAPH17     | BSD-2 code; weights no statement                                                                        | ImageNet                                           | ≈ 65 MB fp16                                                                                     | muted colours; fallback only                                                                |
| DeOldify                      | MIT code + weights (README); archived 2024-10                                                           | ImageNet                                           | ≈ 243 MB community ONNX                                                                          | older, bigger, no gain                                                                      |

Model input is L at 512² (greyscale of the picture); output ab at 512². We upsample ab bilinearly
to the layer and keep the layer's own L (Lab), so full-resolution detail is untouched and there are
no tiles. **Ship DDColor tiny** on D2 + D4.

### 2.5 Face restoration (not in Beta)

GFPGAN v1.4: LICENSE "Apache-2.0 except for the third-party components", which include NVIDIA
Source Code License (non-commercial) StyleGAN2 ops and DFDNet (CC BY-NC-SA 4.0); the clean path
probably avoids them but weights carry no licence and are FFHQ-trained (dataset CC BY-NC-SA 4.0,
NVlabs/ffhq-dataset). RestoreFormer++: Apache-2.0 code, Drive weights without licence, FFHQ.
CodeFormer: S-Lab NC. Decision of 2026-11-20 already declined FFHQ weights for MI-GAN; the spec
says "There is no face-specific model". Keep it so; revisit only if a face model trained on
licensed data appears.

### 2.6 Old photos (scratches, dust)

Microsoft "Bringing Old Photos Back to Life": README "code and pretrained model … MIT" but also
"for academic research use only"; scratch detector trained on a private dataset; archived. Too
ambiguous. **Plan: classical** detector (white/black top-hat on luma at 2–3 scales, a thin-line
test by structure-tensor coherence for scratches, an area/roundness test for dust; a
Sensitivity slider moves the threshold) → mask → existing fill (PatchMatch Content-aware fill;
Smart fill when the `inpaint` pack is present). Value is high for scanned photos; cost is tuning,
not licences.

### 2.7 Low light, white balance, JPEG

- Low light: IAT (Apache-2.0, 0.09 M), Retinexformer (MIT, ≈ 1.6 M), LYT-Net (MIT), HVI-CIDNet
  (MIT, 2 M) are tiny and permissive in code, but every checkpoint is trained on LOL (no licence
  found), FiveK (Adobe licence: "solely for your own research purposes", not commercial), SICE,
  SID, SMID or SDSD (not checked). Auto Tone + Smart Denoise covers the common case.
  **Not in Beta**; revisit if the owner wants to rule on LOL/FiveK.
- White balance: classical (Alpha). **Nothing to add.**
- JPEG artefacts: Smart Upscale & Enhance › Enhance (keep size) already does it with
  Real-ESRGAN. FBCNN (Apache-2.0, DIV2K/Flickr2K, 144 MB fp16, predicts the quality factor) and
  SwinIR CAR (heavy, WED in data) add size for little gain. **Not in Beta.** (Search aliases:
  add "remove JPEG artifacts" to Smart Upscale's aliases.)

### 2.8 Background blur, depth, relight

- **Blur Background** with the shipped U²-Net small mask: no new model, no licence work.
  Optional later: Depth Anything V2 **Small** (code + weights Apache-2.0, 24.8 M, fp16 50 MB,
  onnx-community export) for depth-graded blur; Base/Large are CC BY-NC 4.0, Depth Pro is Apple
  research-only. MODNet (Apache-2.0, fp16 13 MB, Xenova export) is a better portrait matte than
  U²-Net small if edges (hair) disappoint; its training data is not named in the README.
  BiRefNet (MIT) too large (lite fp32 178 MB). RobustVideoMatting GPL-3.0: unusable.
- Relight: IC-Light (Apache code, OpenRAIL-M SD1.5 weights, 1.7 GB each). **No.**

## 3. Licence register (sources, checked 2026-12-10)

| Item                   | Term                                                                              | Source                                                                |
| ---------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| NAFNet                 | MIT (+ BasicSR Apache text); weights no separate licence                          | raw.githubusercontent.com/megvii-research/NAFNet/main/LICENSE         |
| SIDD                   | MIT                                                                               | abdokamel.github.io/sidd                                              |
| SCUNet                 | Apache-2.0; weights KAIR release v1.0                                             | raw.githubusercontent.com/cszn/SCUNet/main/LICENSE; arxiv 2203.13278  |
| WED                    | "only for non-commercial research and educational purposes"                       | kedema.org/project/exploration                                        |
| DIV2K                  | "academic research purpose only" (accepted 2026-11-18 for Real-ESRGAN)            | data.vision.ee.ethz.ch/cvl/DIV2K                                      |
| DDColor                | Apache-2.0 code; HF weights Apache-2.0                                            | github.com/piddnad/DDColor; huggingface.co/piddnad/ddcolor_paper_tiny |
| ImageNet               | non-commercial research / educational use (terms page unreachable today: confirm) | image-net.org/download                                                |
| GoPro_Large            | CC BY 4.0                                                                         | seungjunnah.github.io/Datasets/gopro                                  |
| FFHQ                   | dataset CC BY-NC-SA 4.0; images CC BY 2.0 / BY-NC 2.0 / PDM / CC0 / USGov         | github.com/NVlabs/ffhq-dataset                                        |
| GFPGAN                 | Apache-2.0 except third-party (NVIDIA NC, DFDNet CC BY-NC-SA)                     | raw.githubusercontent.com/TencentARC/GFPGAN/master/LICENSE            |
| WIDER FACE             | CC BY-NC-ND                                                                       | shuoyang1213.me/WIDERFACE; HF CUHK-CSE/wider_face                     |
| FiveK                  | Adobe research licence, own research only                                         | data.csail.mit.edu/graphics/fivek                                     |
| LOL                    | no licence text                                                                   | daooshee.github.io/BMVC2018website                                    |
| DarkIR                 | code MIT, weights CC BY 4.0                                                       | github.com/cidautai/DarkIR; huggingface.co/Cidaut/DarkIR              |
| Depth Anything V2      | Small Apache-2.0; Base/Large CC BY-NC 4.0                                         | github.com/DepthAnything/Depth-Anything-V2                            |
| Depth Pro              | Apple ML research licence (research only)                                         | huggingface.co/apple/DepthPro                                         |
| Old Photos (Microsoft) | MIT + "academic research use only"; archived                                      | github.com/microsoft/Bringing-Old-Photos-Back-to-Life                 |
| PromptIR               | Academic Public License, no commercial                                            | github.com/va1shn9v/PromptIR                                          |

Rule: convert every model ourselves from upstream weights (provenance script beside
`convert-upscale.py`); never mirror community ONNX files (most carry no licence of their own).
Record each in NOTICE.md, ASSET-MODIFICATIONS.md and /licenses with its training data, as for
Real-ESRGAN and MI-GAN.

## 4. UI

Naming follows Smart Upscale & Enhance and Smart fill (owner, 2026-12-02): a model that runs on
the device needs no AI provider, so it is **Smart …** (or a plain verb), with no AI mark and no
"AI" in the name; Search commands finds it by aliases ("AI denoise", "noise reduction",
"colorize", "deblur", and the same words in each UI language) and each op note lists them.

### 4.1 Menus

Image menu: **unchanged**. Filter menu (existing rows unchanged, so their E2E selectors stay):

```
Filter
  Last filter                       Ctrl/⌘+Alt+F
  ─────────────
  Gaussian blur…  Motion blur…  Blur Background…      ← new, beside the blurs  [P1]
  Unsharp mask…   High pass…
  Add noise…  Reduce noise…  Remove Scratches & Dust… ← new, beside Reduce noise [P1]
  Pixelate…  Find edges …
  ─────────────  Smart
  Smart Denoise…                    data-pe-command-smartDenoise   [P1]
  Colorize…                         data-pe-command-colorize       [P2]
  Smart Deblur…                     data-pe-command-smartDeblur    [P3, D3]
```

(The exact order of the existing classical rows is whatever the Filter menu has now; the new
classical-twin rows go right after their twin.) Rows are disabled with the Auto rows' tooltips on
a non-pixel or locked layer; Colorize also when the layer has colour ("The layer already has
colour.", Auto Enhance's chroma < 3 test); a row whose pack is missing from the build is hidden.

**Auto Enhance…** stays modelless. When noise σ > 8, its Reduce noise row's finding reads
"Strong noise: Filter › Smart Denoise… does better" with a link-button that closes Auto Enhance
unchanged and opens Smart Denoise…. Likewise "Black and white: Filter › Colorize… adds colour".

### 4.2 One shared dialog for every model

Generalise `UpscaleDialog.svelte` into a shared Smart dialog (same package, same chunk family):

```
┌ Smart Denoise ─────────────────────────────────── ✕ ┐
│  Keep grain   ━━━━━━○━━━━━━━  30 %                   │
│  ┌──────── before │ after ──────────┐                │  192 px crop at 100 %, drag the split;
│  │                │                 │                │  click the canvas to move the crop
│  └────────────────┴─────────────────┘                │
│  About 40 s on this device                           │  the estimate (preview's rate × pixels)
│  Downloads about 40 MB, once                         │  web only, until stored
│                              [ Cancel ]  [ Apply ]   │
└──────────────────────────────────────────────────────┘
```

- Same behaviour as Smart Upscale & Enhance (image-editor.md): preview on open (downloading on
  first use), crop run with a real job tile's margin, failure lines and Try again, keys and focus
  kept in the dialog, Apply closes and the job runs in the background with the notice line's
  progress ("Denoising… 3 of 40, about 2 min left") and Cancel, closing the tab asks, the result
  waits for a quiet editor, a changed/locked/deleted layer gets the result as a new layer, one
  undo step named after the command.
- Unlike Upscale, these are filters: they act inside the selection when there is one (mixed by
  its value) and keep the layer's alpha.
- The slider is a page-side mix with the model's output; moving it never reruns the model.

| Dialog                  | Controls                                                                        | Behaviour                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Smart Denoise           | Keep grain 0–100 % (0)                                                          | tiled (tile 256–512 + margin, `upscale-tiles.ts` at scale 1)                                                                                                    |
| Colorize                | Colour strength 0–150 % (100)                                                   | one 512² pass on the layer's luma; ab upsampled, L kept; strength scales ab                                                                                     |
| Smart Deblur            | Amount 0–100 % (100)                                                            | tiled as Denoise; help line "Fixes motion blur from a shaky hand; it does not refocus."                                                                         |
| Blur Background         | Blur 0–100 px (20), Edge feather 0–20 px (4), Blur the subject instead ☐        | U²-Net mask (as Select subject) + disc lens blur with highlight boost; preview on the scaled copy as the filters do; runs in the cut-out worker + filter worker |
| Remove Scratches & Dust | Dust · Scratches · Both chips; Sensitivity 0–100; Max size 1–20 px; Show mask ☐ | detector in the filter worker; mask as red overlay; fill by PatchMatch (or Smart fill if present); Apply one step                                               |

## 5. Web vs desktop, sizes, fetch

| Feature                 | File (shipped)               | Web                                | Desktop                                         |
| ----------------------- | ---------------------------- | ---------------------------------- | ----------------------------------------------- |
| Smart Denoise           | fp16 ≈ 35–40 MB (to measure) | WebGPU; WASM allowed with estimate | GPU provider, else web path; carried in the app |
| Blur Background         | none (U²-Net small, shipped) | yes                                | yes                                             |
| Remove Scratches & Dust | none                         | yes                                | yes                                             |
| Colorize                | fp16 ≈ 130 MB, 7 pieces      | WebGPU; WASM one pass              | GPU; carry or page-download (D4)                |
| Smart Deblur            | fp16 ≈ 35–60 MB              | WebGPU; WASM slow                  | GPU                                             |

- Each model is a **release pack** (as `inpaint`): not in git, `bun run assets:fetch`, build copies
  it into the models' versioned folder (`cutout/<hash>/`), ≤ 20 MiB gzipped pieces, downloaded by
  the worker with progress and Cancel from our own origin, cached in the service worker's
  `gladoffice-cutout` cache. No runtime request to Hugging Face, GitHub or a CDN. The runtime is
  the shared onnxruntime-web.
- Not in `offline-plan.json` (too large; the upscaler's 2.4 MB was the exception).
- Keep fp32 → fp16 conversion with float32 I/O (`keep_io_types`), because the native IPC refuses
  float16 tensors (native-compute.md). Try int8 only if a size decision demands it (quality risk
  on colour and denoise).
- Desktop: Smart Denoise is carried (+≈ 40 MB). Colorize: either carried (+130 MB installer) or
  downloaded by the page from our domain on first use and passed to `native_onnx_load` (keeps
  "native code never downloads", but needs a per-pack exception to `filesInApp`). Recommendation:
  carry Denoise, page-download Colorize.
- Builds without a pack hide the row (`GLADOFFICE_<PACK>=off`, as the AI fill).

## 6. Agent, CLI, MCP (parity)

| Op                       | Fields                                                                 | App                     | File CLI / MCP                                                                                               |
| ------------------------ | ---------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| `smartDenoise`           | `layer?`, `keepGrain` 0–100                                            | model worker            | proposed: Node WASM like `cutout/node` when the pack is installed (slow; prints the estimate); else live tab |
| `blurBackground`         | `layer?`, `blur` px, `feather` px, `invert`                            | cut-out + filter worker | runs (cut-out already runs in Node)                                                                          |
| `removeScratches`        | `layer?`, `kind: dust\|scratches\|both`, `sensitivity`, `maxSize`      | filter worker           | runs (pure code + PatchMatch)                                                                                |
| `colorize`               | `layer?`, `strength` 0–150                                             | model worker            | live tab; allowlist reason "needs its model (130 MB), which runs in the GladOffice app"                      |
| `smartDeblur`            | `layer?`, `amount`                                                     | model worker            | live tab; allowlist as `upscale`                                                                             |
| `autoEnhance` (existing) | `analyse: true` also returns `suggest: ['smartDenoise' \| 'colorize']` | —                       | —                                                                                                            |

All are `image_apply` ops in `packages/image-editor/src/agent/catalog.ts`; model ones carry
`needs: 'model'` and the `NEEDS.model` text becomes "needs its model, which runs in the GladOffice
app". `packages/cli/src/formats/image.ts` refusal text and the MCP `image_apply` description list
them. Same change as each feature (One core, thin shells).

## 7. Test plan

**Fixtures** (CC0/own only): 12 photos from the picture library's `photo` medium (seeded, as
Auto Enhance's tuning) + scripted degradations: Gaussian/Poisson noise σ 10/25/50, ISO-like luma

- chroma noise then JPEG q 80, motion kernels (5 lengths × 4 angles), greyscale copies, synthetic
  scratches/dust (random thin bright/dark curves, blobs). Real ones from the owner: 4 phone night
  shots, 4 scanned old prints (own photos) in `fixtures-local/photo-ai/`; small crops in git.

**Unit (no model):** tile maths at scale 1 with each model's margin and padding multiple (8 or
64); Keep grain / Amount mix; Lab merge keeps luma within 1 level; selection masking; scratch
detector finds ≥ 90 % of synthetic scratch pixels with ≤ 1 % false positives on the clean set;
dust detector ignores stars/specular highlights in 5 night-sky fixtures; disabled states and
tooltips; op validation and refusal texts; menu order
(`the Filter menu ends with the Smart group`).

**Model tests** (Node WASM, run when the pack is present, skipped with a reason otherwise):
`smart denoise raises PSNR on the σ25 fixtures by at least 6 dB and costs a clean photo under 0.5 dB`;
`denoise tiles join without seams` (border difference vs one pass ≤ 2 levels on 512²);
`fp16 matches fp32 within 0.1 dB`; `colorize keeps the luma within one level` and `colorize gives
colour` (mean chroma above a floor); `smart deblur raises PSNR on the motion fixtures by ≥ 2 dB
median`. Metrics: own PSNR/SSIM code (no pyiqa: PolyForm NC). Colour quality and real-photo
denoise are an owner eyeball review (side-by-side sheet under `../tmp/photo-ai-bench/`).

**Native:** `the denoise model matches the WASM reference` (as the upscaler); CUDA vs WASM table
(3 runs, load noted) appended to native-compute.md.

**E2E** (Chromium first, port 4174, `--workers=1`): `smart denoise previews, applies in the
background and undoes`; `a failed model download says so and Try again works` (served 404);
`colorize is disabled on a colour layer`; `blur background keeps the subject sharp`;
`remove scratches shows its mask and applies as one step`.

**Budgets:** nothing in first open; command, dialog and client join the `upscale` chunk family
(`onUseAfterOpen`); `node tools/check-web-build.mjs` passes with no budget change.

## 8. Owner decisions

| #   | Question                                                                                                                                               | Recommendation                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| D1  | Smart Denoise: accept SCUNet's training data (WED non-commercial, DIV2K, Flickr2K no licence) if it wins the bake-off, or NAFNet-SIDD (SIDD MIT) only? | Bake-off first; prefer NAFNet unless SCUNet is clearly better on real photos   |
| D2  | DDColor's ImageNet training data (non-commercial research terms), same class as DIV2K (2026-11-18) and Places2 (2026-11-20)                            | Accept, disclose on /licenses                                                  |
| D3  | Smart Deblur: GoPro_Large is CC BY 4.0 training data; the weights are not the images, but the "no CC-BY assets" rule may cover it                      | Accept with attribution on /licenses, or drop Deblur (classical sharpen stays) |
| D4  | Colorize's 130 MB: web first-use download OK? Desktop: carry (+130 MB) or page-download from our domain?                                               | Web OK with the note; desktop page-download                                    |
| D5  | No face restoration and no YuNet in Beta (FFHQ BY-NC-SA, WIDER FACE BY-NC-ND)                                                                          | Confirm                                                                        |
| D6  | New rows in the Filter menu (Smart group + twins) rather than the Image menu                                                                           | Filter                                                                         |
| D7  | File CLI runs Smart Denoise in Node WASM (slow) vs allowlist                                                                                           | Run it (parity), allowlist Colorize/Deblur                                     |
| D8  | Blur Background with U²-Net small only; MODNet (13 MB) or Depth Anything V2 Small (50 MB) later if edges disappoint                                    | U²-Net now                                                                     |

## 9. Order of work

1. Phase 0 (≈ 3–4 h): convert NAFNet-SIDD w32, SCUNet real, DDColor tiny (fp16, float32 I/O) with
   provenance scripts; Node WASM + CUDA timings on 1, 4, 12 MP; bake-off sheet for the owner.
2. Shared Smart dialog + Smart Denoise + ops (≈ 1 day).
3. Blur Background (≈ 0.5 day) and Remove Scratches & Dust (≈ 1 day, tuning) — independent, can run
   in parallel worktrees.
4. Colorize after D2/D4 (≈ 0.5–1 day).
5. Smart Deblur after D3 (≈ 0.5 day).
   Each: spec section in `docs/spec/image-editor.md` first, failing tests, then code; one Codex/Sonnet
   review per the review economy.
