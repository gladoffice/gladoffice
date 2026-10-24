# SPDX-License-Identifier: Apache-2.0
"""Fits half-octave noise bands to a recording's band envelopes: for each band one decay
(from a grid) and one level per onset, by non-negative least squares.  fit.py <wav> <onsets>
Environment: PRUNE (dB below the loudest band kept), NOTCH (Hz, partials to leave out)."""
import sys, wave, json, numpy as np
# usage: fit.py wav onsets(comma) seconds q modeDb [bands]
w=wave.open(sys.argv[1]); x=np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16)/32767.0; sr=w.getframerate()
onsets=[float(v) for v in sys.argv[2].split(',')]
import os
STEP=float(os.environ.get('BAND_STEP','0.5'))
BANDS=[round(100*2**(k*STEP)) for k in range(int(6.6/STEP)+1)]+[10200]
n=256; hop=22
win=np.hanning(n)
S=np.array([np.abs(np.fft.rfft(np.pad(x[i:i+n],(0,n-len(x[i:i+n])))*win))**2 for i in range(0,len(x),hop)])
fr=np.fft.rfftfreq(n,1/sr)
for fq in [float(v) for v in os.environ.get('NOTCH','').split(',') if v]:
    k=int(round(fq/(sr/n))); S[:,max(0,k-1):k+2]*=0.02
T=(np.arange(len(S))*hop+n/2)/sr
GRID=[2,3,5,8,12,18,27,40,60,90,135,200,300,450,700]
def kernel(t0,d,a=1.0):
    t=(T-t0)*1000
    k=np.where(t<0,0,np.where(t<a,t/a,np.exp(-(t-a)/d)))
    return k
def nnls(K,y,it=300):
    g=np.zeros(K.shape[1]); r=y.copy(); nn=(K*K).sum(0)+1e-12
    for _ in range(it):
        for j in range(K.shape[1]):
            step=(K[:,j]@r)/nn[j]; new=max(0,g[j]+step); r-=K[:,j]*(new-g[j]); g[j]=new
    return g,r
events=[{'t':t,'bands':[]} for t in onsets]
for fc in BANDS:
    lo,hi=fc/2**(STEP/2),fc*2**(STEP/2)
    A=np.sqrt(S[:,(fr>=lo)&(fr<hi)].sum(1))
    best=None
    for d in GRID:
        K=np.stack([kernel(t,d) for t in onsets],1)
        g,r=nnls(K,A)
        err=(r**2).sum()
        if best is None or err<best[0]: best=(err,d,g)
    _,d,g=best
    for e,gi in zip(events,g):
        if gi>0: e['bands'].append([fc, round(float(20*np.log10(gi))), 1, d])
PRUNE=float(os.environ.get('PRUNE','45'))
top=max(b[1] for e in events for b in e['bands'])
for e in events: e['bands']=[b for b in e['bands'] if b[1]>top-PRUNE]
events=[e for e in events if e['bands']]
print(json.dumps(events))
