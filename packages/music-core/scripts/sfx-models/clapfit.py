# SPDX-License-Identifier: Apache-2.0
"""Clap templates from single-clap recordings: each clap's half-octave band envelopes (peak
level, and the time constant of the fall to -20 dB), and the body's slower ring after it (the
level 15-40 ms after the peak and its decay to 60 ms); a template is each band's median over
the claps, the ring as a second, quieter band with its own decay, plus the level's spread
(dB).  clapfit.py <file> ..."""
import sys, json, subprocess, numpy as np
sr=22050; BANDS=[round(100*2**(k*0.5)) for k in range(14)]+[10200]
n=256; hop=22; win=np.hanning(n); fr=np.fft.rfftfreq(n,1/sr)
masks=[(fr>=b/2**0.25)&(fr<b*2**0.25) for b in BANDS]
out=[]
for f in sys.argv[1:]:
    x=np.frombuffer(subprocess.run(['ffmpeg','-loglevel','error','-i',f,'-ac','1','-ar',str(sr),'-f','f32le','-'],capture_output=True).stdout,dtype=np.float32).astype(float)
    db=20*np.log10(np.sqrt(np.convolve(x**2,np.ones(22)/22,'same'))+1e-9)
    on=[]
    for i in np.where(db>db.max()-25)[0]:
        if not on or i-on[-1]>0.2*sr: on.append(int(i))
    lv=[];dc=[];tl=[];td=[]
    for o in on:
        seg=np.pad(x[max(0,o-110):o+int(0.12*sr)],(0,n))
        F=np.lib.stride_tricks.sliding_window_view(seg,n)[::hop]*win
        S=np.abs(np.fft.rfft(F,axis=1))**2
        E=np.array([10*np.log10(S[:,m].sum(1)+1e-12) for m in masks])
        k=E.argmax(1); pk=E.max(1); lv.append(pk); d=[]
        for b in range(len(BANDS)):
            j=np.where(E[b,k[b]:]<pk[b]-20)[0]
            d.append((j[0] if len(j) else E.shape[1]-k[b])*hop/sr*1000/(20/8.686))
        dc.append(d)
        # the ring: mean level 15-40 ms after the peak, and its slope to 60 ms
        a,b,c=(int(0.015*sr/hop),int(0.04*sr/hop),int(0.06*sr/hop))
        ring=[float(np.mean(E[i,k[i]+a:k[i]+b])-pk[i]) for i in range(len(BANDS))]
        slope=[(float(np.mean(E[i,k[i]+b:k[i]+c]))-float(np.mean(E[i,k[i]+a:k[i]+b])))/((c-a)/2*hop/sr*1000) for i in range(len(BANDS))]
        tl.append(ring); td.append([8.686/max(0.05,-sl) for sl in slope])
    L=np.array(lv); m=np.median(L,0); m-=m.max()
    bands=[[b,round(float(v),1),1,round(float(t),1)] for b,v,t in zip(BANDS,m,np.median(np.array(dc),0))]
    spread=[round(float(v),1) for v in L.std(0)]
    for b,v,r,t,sp in zip(BANDS,m,np.median(np.array(tl),0),np.median(np.array(td),0),spread):
        if v>-100 and r>-40: bands.append([b,round(float(v+r),1),12,round(float(min(t,80)),1)]); spread.append(sp)
    out.append({'bands':bands,'spread':spread,'claps':len(on),'onsets':[round(o/sr,4) for o in on]})
print(json.dumps(out))
