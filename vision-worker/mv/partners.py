"""Partners who cross can swap names in tracking. Compare the two partners' clothes at the same
moment (so light and court end cancel out) and put the names back where the difference turns round.
Used after rallies, shots and score are worked out: it changes whose name is on them, nothing else."""
from __future__ import annotations

import cv2
import numpy as np

BANDS=((0.,.11),(.12,.3),(.3,.5),(.5,.66),(.66,.82),(.84,1.))
def looks(im,box):
    x0,y0,x1,y1=box; w,h=x1-x0,y1-y0; out=[]
    for a,b in BANDS:
        c=im[max(0,int(y0+a*h)):max(0,int(y0+b*h))+1,max(0,int(x0+.27*w)):max(0,int(x0+.73*w))+1]
        if c.size<12: return None
        l=cv2.cvtColor(c,cv2.COLOR_BGR2LAB).reshape(-1,3).astype(float); out+=list(np.median(l,0)*(.6,1,1))
    return np.array(out)
def overlap(a,b):
    return max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]))/max(1,min((a[2]-a[0])*(a[3]-a[1]),(b[2]-b[0])*(b[3]-b[1])))
def viterbi(z,free,cost,far):
    n=len(z); V=[0.,0.]; back=np.zeros((n,2),int)
    for i in range(n):
        c=(cost if free[i] else far) if i else 0.
        v0,v1=V; back[i]=[int(v1-c>v0),int(v1>=v0-c)]; V=[max(v0,v1-c)+z[i],max(v1,v0-c)-z[i]]
    st=int(V[1]>V[0]); t=np.zeros(n,int)
    for i in range(n-1,-1,-1): t[i]=st; st=back[i][st]
    return 1-2*t,max(V)
def solve(M,cost=14.,far=40.,rounds=12,singles=True,ground=True):
    """M: one row a moment: (k, (tid,box,court,look) of name 1 or None, same of name 2). -> ks, signs, separation"""
    n=len(M); K=np.array([m[0] for m in M]); one=np.ones(n,int); free=np.zeros(n,bool); pair=[]; close=True; last={}
    for i,(k,a,b) in enumerate(M):
        ok=False
        if a and b:
            o=overlap(a[1],b[1]); 
            if o>.05 or abs(a[2][0]-b[2][0])+abs(a[2][1]-b[2][1])<4: close=True
            ok=o<=.25 and a[3] is not None and b[3] is not None and (a[2][1]>22)==(b[2][1]>22)
        for j,x in ((0,a),(1,b)):
            if x:
                if last.get(j,(x[0],k))[0]!=x[0] or k-last.get(j,(0,k))[1]>24: close=True
                last[j]=(x[0],k)
        free[i]=close
        if ok: pair.append(i)
        close=close and not ok
    if len(pair)<60: return K,one,0.
    pair=np.array(pair); full=lambda c:np.append(c[3],40*np.log(max(4.,c[1][3]-c[1][1]))); D=np.array([full(M[i][1])-full(M[i][2]) for i in pair]);
    # where they stand also changes the colours (sun, shade) and their size in the picture: allow for it
    G=np.array([[(M[i][1][2][0]-M[i][2][2][0])/10,(M[i][1][2][1]-M[i][2][2][1])/10] for i in pair]); near=np.array([M[i][1][2][1]>22 for i in pair])
    fr=np.array([free[(pair[j-1]+1 if j else 0):p+1].any() for j,p in enumerate(pair)])
    noise=np.median(np.abs(np.diff(D,axis=0)),0)/.954+2.; X=D/noise
    U=np.linalg.svd(X/np.maximum(1e-6,np.linalg.norm(X,axis=1,keepdims=True)),full_matrices=False)[2][0]; best=None
    def weigh(s):
        z=np.zeros(len(X)); w={}; Y=X.copy(); R={}
        for e in (True,False):
            q=near==e
            if q.sum()<30: R[e]=np.zeros((2,X.shape[1])); continue
            A=np.column_stack([s[q],G[q]]); W=np.ones(q.sum())
            for _ in range(4):
                C=np.linalg.solve((A*W[:,None]).T@A+np.diag([1e-3,3.,3.]),(A*W[:,None]).T@X[q]); r=np.linalg.norm(X[q]-A@C,axis=1); W=1/np.maximum(1,r/(np.median(r)+1e-6))
            R[e]=C[1:] if ground else C[1:]*0; Y[q]=X[q]-G[q]@R[e]
        m=np.median(Y*s[:,None],0)
        for e in (True,False):
            q=near==e; c=q.sum()
            if not c: continue
            me=(np.median(Y[q]*s[q,None],0)*c+m*25)/(c+25) if c>8 else m
            nn=np.linalg.norm(me)+1e-6; u=me/nn; sd=np.median(np.abs((Y[q]*s[q,None]-me)@u))*1.48+.5; z[q]=np.clip(Y[q]@u*nn/sd**2*2,-3,3); w[e]=(u,nn,sd,R[e])
        return z,w
    for init in (np.ones(len(X),int),np.where(X@U>=0,1,-1)):
        s=init
        for _ in range(rounds):
            z,w=weigh(s); t,val=viterbi(z,fr,cost,far)
            if (t==s).all(): break
            s=t
        if best is None or val>best[0]: best=(val,s,z,w)
    _,s,z,w=best; sep=float(np.mean(z*s>0))   # how often a single moment agrees with the answer
    if not singles:
        s=s if (s<0).mean()<=.5 else -s; return K,s[np.abs(pair[None]-np.arange(n)[:,None]).argmin(1)],sep
    # everyone's own look per end, now the names are right: lets a moment with one partner in view count too
    Z=np.zeros(n); Z[pair]=z; mid={}
    for e in w:
        q=[(i,g) for i,g,ne in zip(pair,s,near) if ne==e]
        if len(q)>20: mid[e]=(np.median([(full(M[i][1])+full(M[i][2]))/2 for i,_ in q],0),np.median([np.add(M[i][1][2],M[i][2][2])/2 for i,_ in q],0))
    P=set(pair.tolist())
    for i,(k,a,b) in enumerate(M):
        if i in P or (a and b): continue
        x=a or b; e=x[2][1]>22
        if x[3] is None or e not in mid: continue
        u,nn,sd,B=w[e]; y=(full(x)-mid[e][0])/noise-(np.array(x[2])-mid[e][1])/10@B; y[-1]=0.; Z[i]=np.clip(y@u*(1 if a else -1)*nn/sd**2*2,-1.5,1.5)
    t,_=viterbi(Z,free,cost,far)
    return K,(t if (t[pair]<0).mean()<=.5 else -t),sep


MIN_SEP = 0.92   # partners dressed too much alike to tell apart: leave the names as they are


def sample_step(proc_fps, seg_every):
    """Clothes are looked at about every 0.4 s."""
    return max(1, round(.4 * proc_fps / seg_every)) * seg_every


def name_changes(tracks, step):
    """tracks: name -> frame -> Obs (with .look). -> {(name 1, name 2): (frames, True where the names are swapped)}"""
    out = {}
    for a, b in (("A1", "A2"), ("B1", "B2")):
        ta, tb = tracks.get(a), tracks.get(b)
        if not ta or not tb:
            continue
        cell = lambda o: o and (o.tid, [float(v) for v in o.box], o.court, getattr(o, "look", None))
        ks = sorted(k for k in set(ta) | set(tb) if k % step == 0)
        if not ks:
            continue
        K, s, sep = solve([(k, cell(ta.get(k)), cell(tb.get(k))) for k in ks])
        if sep < MIN_SEP or (s > 0).all():
            continue
        # The name a user typed belongs to whoever stood at that place at the start.
        if s[:max(5, len(s) // 20)].mean() < 0:
            s = -s
        if (s < 0).any():
            out[a, b] = (K, s < 0)
    return out


def swapped_at(change, k):
    K, sw = change
    i = min(max(int(np.searchsorted(K, k)), 0), len(K) - 1)
    if i and k - K[i - 1] < K[i] - k:
        i -= 1
    return bool(sw[i])


def rename(changes, tracks, hits):
    """New tracks and hits with the right names (copies: the score still needs the old ones)."""
    tracks, hits = dict(tracks), [dict(h) for h in hits]
    for (a, b), ch in changes.items():
        new = {a: {}, b: {}}
        for p, q in ((a, b), (b, a)):
            for k, o in tracks[p].items():
                new[q if swapped_at(ch, k) else p][k] = o
        tracks.update({p: dict(sorted(t.items())) for p, t in new.items()})
        for h in hits:
            if h["player"] in (a, b) and swapped_at(ch, h["k"]):
                h["player"] = b if h["player"] == a else a
    return tracks, hits
