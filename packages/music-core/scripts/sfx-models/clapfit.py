# SPDX-License-Identifier: Apache-2.0
"""Measure every isolated clap; fit short excitation, two cavity filters and skin/room noise.

python3 clapfit.py <refs folder> <scratch folder>
Needs numpy, scipy and ffmpeg. Writes measured distributions to src/sfx/claps.ts;
per-clap measurements and original onset timelines stay in the scratch folder, not the app.
"""
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
from scipy import signal, optimize

SR = 22050
BANDS = np.geomspace(150, 10000, 18)

def read(path):
    return np.frombuffer(subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path),
        '-ac', '1', '-ar', str(SR), '-f', 'f64le', '-']), dtype='<f8')

def write(path, x):
    from scipy.io import wavfile
    wavfile.write(path, SR, np.round(np.clip(x, -.999, .999) * 32767).astype(np.int16))

def db(x): return 20 * np.log10(np.maximum(x, 1e-12))

def reflections(x, onsets):
    b,a=signal.butter(2,1000,fs=SR,btype='highpass')
    hp=signal.lfilter(b,a,x)
    e=np.mean([np.pad(hp[round(o*SR):round(o*SR)+5512],(0,5512))[:5512]**2 for o in onsets],axis=0)
    e=np.convolve(e,np.ones(44)/44,'same')
    peaks,_=signal.find_peaks(e,prominence=e.max()*.00003,distance=180)
    main=int(np.argmax(e))
    return [[round((j-main)/SR*1000,2),round(float(10*np.log10(e[j]/e.max())),2)] for j in peaks if main+150<j<main+int(.1*SR)]

def analyse(refs, scratch):
    scratch.mkdir(parents=True, exist_ok=True)
    types = []
    for id in (1765, 1766, 1767):
        x = read(refs / 'sources' / f'bigsoundbank-{id}.flac')
        env = np.sqrt(np.convolve(x*x, np.ones(11)/11, 'same'))
        peaks, _ = signal.find_peaks(env, height=env.max()*.1, prominence=env.max()*.06, distance=int(.1*SR))
        rows, onsets, levels, spectra, decays, tails = [], [], [], [], [], []
        frequency = np.fft.rfftfreq(4096, 1/SR)
        for peak in peaks:
            # Backtrack the 0.5 ms detector to the first pressure transient, not the peak.
            left = max(0, peak-int(.012*SR))
            above = np.flatnonzero(env[left:peak+1] > env[peak]*.12)
            onset = left + int(above[0])
            seg = np.pad(x[onset:onset+int(.24*SR)], (0, int(.24*SR)))[:int(.24*SR)]
            level = np.sqrt(np.mean(seg[:int(.025*SR)]**2))
            seg = seg / level
            # First 16 ms: cavity frequency and half-power width, no room-tail bias.
            spec = abs(np.fft.rfft(seg[:353]*np.hanning(706)[353:], 4096))**2
            smooth = signal.savgol_filter(10*np.log10(spec+1e-12), 61, 2)
            candidates, _ = signal.find_peaks(smooth, prominence=1)
            candidates = [k for k in candidates if 300 < frequency[k] < 3500]
            candidates = sorted(candidates, key=lambda k: -smooth[k])[:2]
            modes=[]
            for k in candidates:
                l=k; r=k
                while l>1 and smooth[l]>smooth[k]-3: l-=1
                while r<len(smooth)-1 and smooth[r]>smooth[k]-3: r+=1
                modes.append([float(frequency[k]), float(frequency[k]/(frequency[r]-frequency[l]))])
            # Cavity decay is measured on each mode's filtered contact, separately from
            # the full clap's decay and the later room tail.
            for mode in modes:
                b,a=signal.iirpeak(mode[0],mode[1],SR)
                band=signal.lfilter(b,a,seg)
                energy=np.sqrt(np.convolve(band*band,np.ones(11)/11,'same'))
                pk=int(np.argmax(energy[:int(.015*SR)]))
                end=np.flatnonzero(energy[pk:] < energy[pk]*.1)
                mode.append(float((int(end[0]) if len(end) else len(energy)-pk)/SR*1000/np.log(10)))
            e=np.sqrt(np.convolve(seg*seg,np.ones(11)/11,'same'))
            localpeak=int(np.argmax(e[:int(.008*SR)]))
            below=np.flatnonzero(e[localpeak:] < e[localpeak]*.1)
            decay=max(.5, (int(below[0]) if len(below) else 200)/SR*1000/np.log(10))
            rise=(peak-onset)/SR*1000
            # Per-band direct skin decay and room level/decay measured separately.
            ss=[]; ds=[]; ts=[]
            for f in BANDS:
                b,a=signal.iirpeak(f, 2.3, SR)
                band=signal.lfilter(b,a,seg)
                direct=np.sqrt(np.mean(band[:int(.015*SR)]**2))
                tail=np.sqrt(np.mean(band[int(.035*SR):int(.09*SR)]**2))
                later=np.sqrt(np.mean(band[int(.10*SR):int(.18*SR)]**2))
                td=np.clip(8.686*75/max(1, float(db(tail)-db(later))), 10, 90)
                ss.append(float(db(direct))); ts.append([float(db(tail)),float(td)])
                energy=np.sqrt(np.convolve(band*band,np.ones(22)/22,'same'))
                pk=int(np.argmax(energy[:int(.015*SR)]))
                end=np.flatnonzero(energy[pk:] < energy[pk]*.1)
                ds.append(float(np.clip((int(end[0]) if len(end) else 200)/SR*1000/np.log(10), 1, 20)))
            rows.append({'onset':onset/SR,'riseMs':rise,'decayMs':decay,'modes':modes,'skinDb':ss,'skinDecayMs':ds,'tail':ts})
            onsets.append(onset/SR); levels.append(level); spectra.append(spec); decays.append(ds); tails.append(ts)
        # Fit the broad cavity to the measured average spectrum, allowing the low cavities
        # in these actual recordings (the usual 0.8-3 kHz range is not an imposed constraint).
        target=np.mean(spectra,axis=0)
        select=(frequency>200)&(frequency<7500)
        f=frequency[select]; y=10*np.log10(target[select]+1e-12)
        def response(p):
            f1,q1,f2,q2,ratio,lp,gain=p
            h=lambda fc,q: (f/fc/q)**2 / ((1-(f/fc)**2)**2+(f/fc/q)**2)
            return 10*np.log10(h(f1,q1)+10**(ratio/10)*h(f2,q2)+1e-12)-10*np.log10(1+(f/lp)**4)+gain
        fit=optimize.least_squares(lambda p: response(p)-y,[550,2,1300,1,0,3000,20],
            bounds=([300,.4,700,.4,-20,800,-40],[1600,8,3500,8,20,9000,80]),max_nfev=120)
        f1,q1,f2,q2,ratio,lp,_=fit.x
        model={'id':id,'burst':round(float(np.clip(np.median([r['riseMs'] for r in rows]),.5,2)),3),
            'modes':[[round(f1,1),round(q1,3),0],[round(f2,1),round(q2,3),round(ratio,2)]],
            'colour':[1], 'reflections':reflections(x,onsets), 'lowpass':round(lp),
            'skin':[[round(f),round(float(v),2),round(float(d),2),round(float(t[0]),2),round(float(t[1]),2)]
                    for f,v,d,t in zip(BANDS,np.median([r['skinDb'] for r in rows],axis=0),np.median(decays,axis=0),np.median(tails,axis=0))],
            'frequencySpread':round(float(np.std([np.log(r['modes'][0][0]) for r in rows])),3)}
        types.append(model)
        write(scratch/f'clap-{id}-real.wav',x)
        (scratch/f'clap-{id}.json').write_text(json.dumps({'id':id,'seconds':len(x)/SR,'onsets':onsets,'levels':levels,'measurements':rows}))
        print(id,len(rows),'claps; rise/decay ms',model['burst'],round(float(np.median([r['decayMs'] for r in rows])),3),'cavities',model['modes'])
    out=Path(__file__).resolve().parents[2]/'src/sfx/claps.ts'
    out.write_text('// SPDX-License-Identifier: Apache-2.0\n// Generated by clapfit.py: distributions measured from BigSoundBank 1765-1767, no audio.\nimport type { ClapType } from \'./clap\'\n// prettier-ignore\nexport const CLAP_TYPES: ClapType[] = '+json.dumps(types,separators=(',',':'))+'\n')

def calibrate(scratch):
    out=Path(__file__).resolve().parents[2]/'src/sfx/claps.ts'
    text=out.read_text(); start=text.index('= [')+2
    types=json.loads(text[start:])
    for model in types:
        id=model['id']
        a=read(scratch/f'clap-{id}-ours.wav'); b=read(scratch/f'clap-{id}-real.wav')
        a=a*np.sqrt(np.mean(b*b)/np.mean(a*a))
        f,pa=signal.welch(a,SR,nperseg=1024); _,pb=signal.welch(b,SR,nperseg=1024)
        correction=np.sqrt(np.maximum(pb,1e-15)/np.maximum(pa,1e-15))
        correction=np.clip(correction,.08,5)
        fir=signal.minimum_phase(signal.firwin2(255,f/(SR/2),correction**2),method='homomorphic')
        model['colour']=[round(float(v),7) for v in np.convolve(model['colour'],fir)[:256]]
    out.write_text(text[:start]+json.dumps(types,separators=(',',':'))+'\n')

if __name__=='__main__':
    if sys.argv[1]=='--calibrate': calibrate(Path(sys.argv[2]))
    else: analyse(Path(sys.argv[1]),Path(sys.argv[2]))
