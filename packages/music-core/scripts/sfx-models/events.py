# SPDX-License-Identifier: Apache-2.0
"""Per onset: band levels with attack and decay, and the spectral peaks that stand out
(modal resonances) with their decays.  events.py <wav> <onsets>
Environment: MODE_PROM (dB above the smoothed spectrum), MODE_N, MODE_WIN (s)."""
import sys, wave, json, numpy as np
def load(p):
    w=wave.open(p); return np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16)/32767.0, w.getframerate()
x,sr=load(sys.argv[1]); onsets=[float(v) for v in sys.argv[2].split(',')]
BANDS=[110,160,230,330,470,670,950,1350,1900,2700,3800,5400,7600,10000]
n=512; hop=64
win=np.hanning(n)
S=np.array([np.abs(np.fft.rfft(np.pad(x[i:i+n],(0,n-len(x[i:i+n])))*win))**2 for i in range(0,len(x),hop)])
fr=np.fft.rfftfreq(n,1/sr); T=np.arange(len(S))*hop/sr
def band_env(fc):
    lo,hi=fc/2**0.25, fc*2**0.25
    return 10*np.log10(S[:,(fr>=lo)&(fr<hi)].sum(1)+1e-12)
out=[]
ends=onsets[1:]+[len(x)/sr]
for t0,t1 in zip(onsets,ends):
    a=int((t0-0.005)*sr/hop); b=int(t1*sr/hop)
    ev={'t':round(t0,4),'bands':[]}
    for fc in BANDS:
        e=band_env(fc)[a:b]
        k=int(np.argmax(e)); pk=e[k]
        # decay: time from peak to -20 dB
        after=e[k:]; below=np.where(after<pk-20)[0]
        d = (below[0]*hop/sr)/ (20/8.686) if len(below) else (len(after)*hop/sr)/ (max(1e-3,(pk-after[-1]))/8.686)
        ev['bands'].append([fc, round(float(pk),1), round(k*hop/sr*1000,1), round(float(d)*1000,1)])
    # modes: peaks in a long FFT of the first 150 ms after onset
    s0=int(t0*sr); seg=x[s0:s0+int(float(__import__('os').environ.get('MODE_WIN','0.08'))*sr)]
    N=max(8192, 1<<int(np.ceil(np.log2(max(1,len(seg)))))); sp=20*np.log10(np.abs(np.fft.rfft(np.pad(seg,(0,N-len(seg)))*np.hanning(N)))+1e-9); f2=np.fft.rfftfreq(N,1/sr)
    smooth=np.convolve(sp,np.ones(61)/61,'same')
    pk=[i for i in range(2,len(sp)-2) if sp[i]>sp[i-1] and sp[i]>=sp[i+1] and sp[i]-smooth[i]>float(__import__('os').environ.get('MODE_PROM','14')) and 80<f2[i]<9500]
    pk=sorted(pk,key=lambda i:-sp[i])[:int(__import__('os').environ.get('MODE_N','6'))]
    modes=[]
    for i in pk:
        f=f2[i]
        # decay of that frequency: magnitude over hops in a 2048 window
        m=[]
        for j in range(s0, min(len(x)-1, int(t1*sr)), 256):
            w2=x[j:j+2048]
            if len(w2)<2048: break
            m.append(20*np.log10(abs(np.sum(w2*np.hanning(2048)*np.exp(-2j*np.pi*f*np.arange(2048)/sr)))+1e-9))
        m=np.array(m); kk=int(np.argmax(m)) if len(m) else 0
        after=m[kk:] if len(m) else np.array([0]); below=np.where(after<after[0]-20)[0]
        d=(below[0]*256/sr)/(20/8.686) if len(below) else (len(after)*256/sr)/(max(1e-3,after[0]-after[-1])/8.686)
        modes.append([round(float(f),1), round(float(sp[i]),1), round(float(d)*1000,1)])
    ev['modes']=modes
    out.append(ev)
print(json.dumps(out))
