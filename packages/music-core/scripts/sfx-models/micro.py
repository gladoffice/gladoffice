# SPDX-License-Identifier: Apache-2.0
"""Onsets of an impulsive recording: where its 1 ms level rises by `rise` dB within 4 ms,
above `floor` dB from its peak.  micro.py <wav> <rise> <floor>"""
import sys, wave, numpy as np
w=wave.open(sys.argv[1]); x=np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16)/32767.0; sr=w.getframerate()
rise=float(sys.argv[2]); floor=float(sys.argv[3]); gap=float(sys.argv[4]) if len(sys.argv)>4 else 0.006
h=int(sr*0.001)
e=np.sqrt(np.convolve(x**2,np.ones(h)/h,'same')); db=20*np.log10(e+1e-9)
top=db.max(); on=[]; last=-1
for i in range(int(sr*0.004), len(x)):
    prev=db[i-int(sr*0.004)]
    if db[i]>top+floor and db[i]-prev>rise and (last<0 or i-last>gap*sr):
        # move to local max within 2ms then back to start of rise
        on.append(round((i-h)/sr,4)); last=i
print(','.join(map(str,on)))
