# Photo AI models for Beta: quick survey (Sonnet, 2026-12-10)

Desk research only (GitHub / Hugging Face pages, READMEs); no model downloaded or run.
Inspiration: github.com/vegidio/open-photo-ai (AGPL-3.0; no code copied). Its ONNX files on HF
carry no licence tag: convert from upstream weights ourselves.

## Shortlist (max 6)

Browser + desktop:

1. SCUNet real-image denoise (`scunet_color_real_psnr`): code Apache-2.0 (cszn/SCUNet; KAIR MIT); ~17 M params, ~34 MB fp16, tiled. Weights licence not separate; DIV2K-class data (already accepted precedent). ONNX conversion ours.
2. NAFNet GoPro width32 (motion deblur): MIT; ~17 M params. Weights on Google Drive, no licence line; GoPro_Large is CC BY 4.0 → needs an owner ruling. No defocus.
3. IAT (light adjustment, optional): Apache-2.0; 427 KB; trained on LOL (licence unknown) and MSEC/FiveK (research-only) → owner ruling; else classical exposure only.
4. YuNet face detector (autopilot, face alignment): MIT (opencv_zoo), 232,589 B. WIDER FACE terms unverified.

Desktop native only: 5. DDColor (`paper_tiny` first), colorization: code and weights Apache-2.0 (HF tag). Tiny 210 MB .pth; large 869 MB. Browser fallback: Zhang SIGGRAPH17 colorizer (BSD-2, ~65 MB fp16, weaker). 6. GFPGAN v1.4, face restoration: Apache-2.0 + third-party notices; fp32 ONNX 340 MB. Conditional on an FFHQ ruling (the FFHQ MI-GAN weights were refused earlier); RestoreFormer++ same issue.

White balance: classical only. Autopilot: classical measurements + YuNet.

## Unusable (licence)

CodeFormer (S-Lab NC), Deep White-Balance and mixedillWB (CC BY-NC-SA), Zero-DCE (NC),
Exposure_Correction (CC BY-NC-SA), MPRNet (Academic Public License NC), Stripformer (NC),
pyiqa (PolyForm NC), IceClear CLIP-IQA (S-Lab NC), GPEN (no licence; best models withheld);
AGPL: IFAN, DRBNet, LaKDNet; no licence: SCI, RUAS, PairLIE, Zero-IG, CLIP-LIT, SNR-Aware, MIMO-UNet.
So open-photo-ai's Athens (CodeFormer), Rio and São Paulo (Deep WB family) cannot be mirrored.

## Training-data terms needing an owner ruling

- FFHQ (every face restorer): per-photo CC BY / BY-NC / PD (unverified).
- MIT-Adobe FiveK, MSEC: research only. LOL: no licence found.
- GoPro_Large: CC BY 4.0 (attribution).
- Accepted earlier: DIV2K, Flickr2K, Places2 (research-only, disclosed on /licenses). SIDD: MIT.

## Per category

- Denoise: SCUNet (best overall), NAFNet SIDD w32 (cleanest data: SIDD MIT; w64 desktop), Restormer Real (MIT, slow), FFDNet/DRUNet (MIT, takes a noise level). Classical (NLM/wavelet on luma, median/bilateral on chroma) is enough for mild noise: "Light" classical + SCUNet "Strong".
- Face restoration: GFPGAN v1.4, RestoreFormer++ (Apache-2.0, 294 MB), VQFR; all FFHQ, desktop only. Detector: YuNet (not insightface/SCRFD, NC).
- Colorization: DDColor (best), Zhang ECCV16/SIGGRAPH17 (BSD-2, fast, muted), DeOldify (MIT, archived; quantized ONNX ~61 MB). No classical alternative.
- Low light / exposure: IAT, LYT-Net (MIT, 45 K params), Retinexformer (MIT), CIT-EC (FiveK terms). Classical (auto levels, percentile gamma/S-curve, shadows/highlights, CLAHE on L, multi-scale Retinex) largely enough: default classical, IAT optional; denoise first.
- White balance: classical gray-world / max-RGB / shades-of-gray / gray-edge in linear light + a "pick neutral" eyedropper. Permissive learned models (C5, FC4, FFCC) want raw data; sRGB ones are NC.
- Deblur: NAFNet GoPro w32 (browser) / w64 (desktop), Restormer Motion and Defocus (MIT; DPDD terms not found). Classical unsharp + Richardson-Lucy/Wiener for mild softness.
- Autopilot: classical on a ~1 MP copy: noise (Immerkaer / wavelet MAD, EXIF ISO), blur (Laplacian variance; motion vs defocus by anisotropy), exposure (histogram percentiles, clipping), cast (Lab a*/b* mean), B/W or sepia (chroma), JPEG blockiness, faces (YuNet). Output an ordered plan in the pipeline order denoise → face → colorize → light → colour → sharpen → upscale, an AI step only when a measure crosses its threshold. No clean learned quality scorer worth shipping (LIQE, MUSIQ, NIMA: heavy/unverified/aesthetic only).

## Suggested order

1. Classical analyser + classical tools (denoise Light, auto levels, gray-world WB, unsharp/deconvolve): no weights, no licence risk, CLI parity for free.
2. SCUNet and NAFNet-32 in the browser, in the upscaler's worker.
3. YuNet, then GFPGAN and DDColor on the native ONNX Runtime path (feat/native-onnx).
4. IAT only after the LOL/FiveK ruling.

## Unverified

Separate weights licences for most models (DDColor's is Apache-2.0 by HF tag); data terms of
HIDE, RealBlur, DPDD, WIDER FACE, LOL, ImageNet, FFHQ; several parameter counts; whether
GFPGAN v1.4's inference path still has DFDNet/NVIDIA-licensed parts; speed (nothing run);
community ONNX exports.
