# SPDX-License-Identifier: Apache-2.0
"""Crowd model of applause: the mean clap spectrum, the level per 100 ms and the clap
shape.  crowd.py <wav> <claps/s> <attack ms> <decay ms> <tail ms> <spread oct> <bed dB> <q> [--print]"""
import sys, wave, json, numpy as np
argv=[a for a in sys.argv if a!='--print']; p=argv[1]; D=float(argv[2]); att=float(argv[3]); dec=float(argv[4]); tail=float(argv[5]); spread=float(argv[6]); bed=float(argv[7]); q=float(argv[8]); step=0.1
w=wave.open(p); x=np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16)/32767.0; sr=w.getframerate()
BANDS=[round(100*2**(k*0.5)) for k in range(14)]+[10200]
N=2048; sp=np.zeros(N//2+1)
for i in range(0,len(x)-N,N//2): sp+=np.abs(np.fft.rfft(x[i:i+N]*np.hanning(N)))**2
fr=np.fft.rfftfreq(N,1/sr)
clap=[[fc, round(float(10*np.log10(sp[(fr>=fc/2**0.25)&(fr<fc*2**0.25)].sum()+1e-12)),1)] for fc in BANDS]
top=max(c[1] for c in clap); clap=[[f,round(d-top,1)] for f,d in clap]
h=int(sr*step); level=[]
for i in range(0,len(x),h):
    s=x[i:i+h]; level.append(round(float(20*np.log10(np.sqrt(np.mean(s**2))+1e-9)),1))
mx=max(level); level=[round(l-mx,1) for l in level]
out=({'kind':'crowd','seconds':len(x)/sr,'density':[D]*len(level),'level':level,'clap':clap,'attack':att,'decay':dec,'tail':tail,'spread':spread,'bedDb':bed,'q':q})
print(json.dumps(out)) if '--print' in sys.argv else json.dump(out,open('ap.json','w'))
