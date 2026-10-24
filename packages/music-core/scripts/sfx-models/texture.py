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
# crinkle: micro-transients above 3 kHz per frame (peaks of the 0.5 ms envelope 8 dB over its 10 ms median)
spec=np.fft.rfft(x); f_=np.fft.rfftfreq(len(x),1/sr); hp=np.fft.irfft(np.where(f_>3000,spec,0),len(x))
w=max(1,int(sr*0.0005)); env=20*np.log10(np.sqrt(np.convolve(hp**2,np.ones(w)/w,'same'))+1e-9)
med=np.array([np.median(env[max(0,i-int(sr*0.005)):i+int(sr*0.005)]) for i in range(0,len(env),w)])
e2=env[::w]; pk=[i for i in range(1,len(e2)-1) if e2[i]>e2[i-1] and e2[i]>=e2[i+1] and e2[i]-med[i]>float(__import__("os").environ.get("CRINKLE_DB","8"))]
crackle=[0]*len(frames)
for i in pk:
    k=int(i*w/hop)
    if k<len(crackle): crackle[k]+=1
crackle=[round(c*1000/frame_ms) for c in crackle]
out={'kind':'texture','seconds':sec,'bands':BANDS,'frames':frames,'frame':frame_ms,'q':q,'grains':grains,'grain':grain,'events':[],'eventDb':0,'crackle':crackle,'crackleFrom':float(__import__('os').environ.get('CRINKLE_FROM','4000'))}
if '--print' in sys.argv: print(json.dumps(out))
else: json.dump(out,open('pt.json','w'))
if '--print' not in sys.argv: print(len(frames),'frames x',len(BANDS))
