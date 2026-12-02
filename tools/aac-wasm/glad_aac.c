// SPDX-License-Identifier: Apache-2.0
// GladOffice's C interface to the unmodified fdk-aac-free 2.0.3 encoder (AAC-LC only) for
// WebAssembly (tools/aac-wasm/README.md). One encoder per instance: the JS side
// (packages/audio-core/src/encoders/fdk-aac.ts) instantiates the module once per file.
// Input: interleaved Float32 PCM in [-1, 1]. Output: raw AAC access units, one per call at
// most, as an MP4 holds them; the AudioSpecificConfig is the MP4's decoder description.
#include <stdlib.h>
#include <string.h>
#include "aacenc_lib.h"

#define EXPORT(name) __attribute__((export_name(#name)))

static HANDLE_AACENCODER enc;
static AACENC_InfoStruct info;
static float *in_f32;
static INT_PCM *in_pcm;
static UCHAR *out_buf;
static int channels_;

// 0 on success, else the step that failed (1 to 12)
EXPORT(glad_aac_open)
int glad_aac_open(int sampleRate, int channels, int bitrate, int afterburner) {
  if (channels < 1 || channels > 2) return 1;
  if (aacEncOpen(&enc, 0x01 /* AAC core only */, channels) != AACENC_OK) return 1;
  if (aacEncoder_SetParam(enc, AACENC_AOT, 2 /* AAC-LC */) != AACENC_OK) return 2;
  if (aacEncoder_SetParam(enc, AACENC_SAMPLERATE, sampleRate) != AACENC_OK) return 3;
  if (aacEncoder_SetParam(enc, AACENC_CHANNELMODE, channels == 1 ? MODE_1 : MODE_2) != AACENC_OK) return 4;
  if (aacEncoder_SetParam(enc, AACENC_CHANNELORDER, 1 /* WAV order */) != AACENC_OK) return 5;
  if (aacEncoder_SetParam(enc, AACENC_BITRATEMODE, 0 /* CBR */) != AACENC_OK) return 6;
  if (aacEncoder_SetParam(enc, AACENC_BITRATE, bitrate) != AACENC_OK) return 7;
  if (aacEncoder_SetParam(enc, AACENC_TRANSMUX, TT_MP4_RAW) != AACENC_OK) return 8;
  if (aacEncoder_SetParam(enc, AACENC_AFTERBURNER, afterburner) != AACENC_OK) return 9;
  if (aacEncEncode(enc, NULL, NULL, NULL, NULL) != AACENC_OK) return 10;
  if (aacEncInfo(enc, &info) != AACENC_OK) return 11;
  channels_ = channels;
  in_f32 = (float *)malloc(sizeof(float) * info.frameLength * channels);
  in_pcm = (INT_PCM *)malloc(sizeof(INT_PCM) * info.frameLength * channels);
  out_buf = (UCHAR *)malloc(info.maxOutBufBytes);
  return (in_f32 && in_pcm && out_buf) ? 0 : 12;
}

EXPORT(glad_aac_frame_length) int glad_aac_frame_length(void) { return info.frameLength; }
EXPORT(glad_aac_delay) int glad_aac_delay(void) { return info.nDelay; }
EXPORT(glad_aac_asc_ptr) UCHAR *glad_aac_asc_ptr(void) { return info.confBuf; }
EXPORT(glad_aac_asc_size) int glad_aac_asc_size(void) { return info.confSize; }
EXPORT(glad_aac_in_ptr) float *glad_aac_in_ptr(void) { return in_f32; }
EXPORT(glad_aac_out_ptr) UCHAR *glad_aac_out_ptr(void) { return out_buf; }

// frames: samples per channel in in_f32 (at most frameLength); 0 flushes the encoder's tail.
// Returns the bytes of one access unit in out_buf (0: none yet), -1 at the end, -2 on error.
EXPORT(glad_aac_encode)
int glad_aac_encode(int frames) {
  if (frames < 0 || frames > (int)info.frameLength) return -2;
  int n = frames * channels_;
  for (int i = 0; i < n; i++) {
    float s = in_f32[i];
    // NaN and infinities become silence; the rest is clamped to the 16-bit range
    if (s - s != 0.0f) s = 0.0f;
    s *= 32768.0f;
    s = s > 32767.0f ? 32767.0f : (s < -32768.0f ? -32768.0f : s);
    in_pcm[i] = (INT_PCM)(s < 0 ? s - 0.5f : s + 0.5f);
  }
  AACENC_BufDesc ib = {0}, ob = {0};
  AACENC_InArgs ia = {0};
  AACENC_OutArgs oa = {0};
  void *ip = in_pcm, *op = out_buf;
  INT iid = IN_AUDIO_DATA, isz = n * sizeof(INT_PCM), iel = sizeof(INT_PCM);
  INT oid = OUT_BITSTREAM_DATA, osz = info.maxOutBufBytes, oel = 1;
  ib.numBufs = 1; ib.bufs = &ip; ib.bufferIdentifiers = &iid; ib.bufSizes = &isz; ib.bufElSizes = &iel;
  ob.numBufs = 1; ob.bufs = &op; ob.bufferIdentifiers = &oid; ob.bufSizes = &osz; ob.bufElSizes = &oel;
  ia.numInSamples = frames ? n : -1;
  AACENC_ERROR e = aacEncEncode(enc, &ib, &ob, &ia, &oa);
  if (e == AACENC_ENCODE_EOF) return -1;
  if (e != AACENC_OK) return -2;
  return oa.numOutBytes;
}

EXPORT(glad_aac_close)
void glad_aac_close(void) {
  aacEncClose(&enc);
  free(in_f32); free(in_pcm); free(out_buf);
  in_f32 = 0; in_pcm = 0; out_buf = 0;
}
