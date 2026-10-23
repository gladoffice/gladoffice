# SPDX-License-Identifier: Apache-2.0
"""Band-envelope texture: half-octave band levels (dB) per frame.
texture.py <wav> <seconds> <frame ms> <q> <grains/s> <grain ms> [--print]"""
import sys, wave, json, numpy as np
argv=[a for a in sys.argv if a!='--print']; p, sec, frame_ms, q, grains, grain = argv[1], float(argv[2]), float(argv[3]), float(argv[4]), float(argv[5]), float(argv[6])
w=wave.open(p); x=np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16)/32767.0; sr=w.getframerate()
BANDS=[round(100*2**(k*0.5)) for k in range(14)]+[10200]
n=512; hop=int(sr*frame_ms/1000)
win=np.hanning(n)
S=np.array([np.abs(np.fft.rfft(np.pad(x[i:i+n],(0,max(0,n-len(x[i:i+n]))))*win))**2 for i in range(0,len(x),hop)])
fr=np.fft.rfftfreq(n,1/sr)
frames=[]
for row in S:
    frames.append([round(float(10*np.log10(row[(fr>=fc/2**0.25)&(fr<fc*2**0.25)].sum()/n+1e-12)),0) for fc in BANDS])
out={'kind':'texture','seconds':sec,'bands':BANDS,'frames':frames,'frame':frame_ms,'q':q,'grains':grains,'grain':grain,'events':[],'eventDb':0}
if '--print' in sys.argv: print(json.dumps(out))
else: json.dump(out,open('pt.json','w'))
if '--print' not in sys.argv: print(len(frames),'frames x',len(BANDS))
