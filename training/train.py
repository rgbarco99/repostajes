import os,time,sys,pickle,random
os.environ['XLA_FLAGS']='--xla_cpu_multi_thread_eigen=true'
import numpy as np, jax, jax.numpy as jnp, optax
import multiprocessing as mp
CH='.0123456789'  # class 0 = blank
def worker(q,seed):
    import gen; gen.R.seed(seed); gen.N=np.random.default_rng(seed); gen.cv2.setNumThreads(1)
    while True:
        X=np.zeros((48,32,160),np.float32); L=np.zeros((48,8),np.int32); P=np.ones((48,8),np.float32)
        for i in range(48):
            x,s=gen.sample(); X[i]=x; s=s[:8]; L[i,:len(s)]=[CH.index(c)+1 for c in s]; P[i,:len(s)]=0
        q.put((X,L,P))
# (kh,kw,cin,cout,padding,pool)
ARCH=[(3,3,1,16,'S',(2,2)),(3,3,16,24,'S',None),(3,3,24,24,'S',(2,1)),(3,3,24,48,'S',None),(3,3,48,48,'S',(2,1)),(4,3,48,96,'V',None),(1,5,96,96,'S',None),(1,5,96,96,'S',None)]
def init(key):
    p=[];st=[]
    for kh,kw,ci,co,_,_ in ARCH:
        key,k=jax.random.split(key); p.append(dict(w=jax.random.normal(k,(co,ci,kh,kw))*np.sqrt(2/(kh*kw*ci)),g=jnp.ones(co),b=jnp.zeros(co))); st.append(dict(m=jnp.zeros(co),v=jnp.ones(co)))
    key,k=jax.random.split(key); return dict(l=p,o=dict(w=jax.random.normal(k,(12,96,1,1))*.05,b=jnp.zeros(12))),st
def fwd(p,st,x,train):
    x=x[:,None]; ns=[]
    for (kh,kw,ci,co,pad,pool),q,s in zip(ARCH,p['l'],st):
        P=((kh//2,kh//2),(kw//2,kw//2)) if pad=='S' else ((0,0),(kw//2,kw//2))
        y=jax.lax.conv_general_dilated(x,q['w'],(1,1),P)
        if train: m=y.mean((0,2,3)); v=y.var((0,2,3)); ns.append(dict(m=.97*s['m']+.03*m,v=.97*s['v']+.03*v))
        else: m,v=s['m'],s['v']
        y=(y-m[None,:,None,None])/jnp.sqrt(v+1e-5)[None,:,None,None]*q['g'][None,:,None,None]+q['b'][None,:,None,None]
        y=jax.nn.relu(y)
        x=y+x if y.shape==x.shape else y
        if pool: x=jax.lax.reduce_window(x,-jnp.inf,jax.lax.max,(1,1)+pool,(1,1)+pool,'VALID')
    y=jax.lax.conv_general_dilated(x,p['o']['w'],(1,1),'VALID')+p['o']['b'][None,:,None,None]
    return y[:,:,0].transpose(0,2,1),ns
def loss(p,st,X,L,P):
    y,ns=fwd(p,st,X,True); return optax.ctc_loss(y,jnp.zeros(y.shape[:2]),L,P).mean(),ns
def dec(y):
    a=np.asarray(y).argmax(-1); return [''.join(CH[c-1] for j,c in enumerate(r) if c and (j==0 or c!=r[j-1])) for r in a]
if __name__=='__main__':
    STEPS=int(sys.argv[1])
    q=mp.Queue(12); [mp.Process(target=worker,args=(q,s),daemon=True).start() for s in (1,2)]
    p,st=init(jax.random.PRNGKey(0)); lr=optax.warmup_cosine_decay_schedule(2e-4,3e-3,200,STEPS,3e-5)
    opt=optax.chain(optax.clip_by_global_norm(2.),optax.adamw(lr,weight_decay=1e-4)); os_=opt.init(p)
    @jax.jit
    def step(p,st,o,X,L,P):
        (l,ns),g=jax.value_and_grad(loss,has_aux=True)(p,st,X,L,P); u,o=opt.update(g,o,p); return optax.apply_updates(p,u),ns,o,l
    ev=jax.jit(lambda p,st,X:fwd(p,st,X,False)[0]); t=time.time(); al=[]
    for i in range(1,STEPS+1):
        X,L,P=q.get(); p,st,os_,l=step(p,st,os_,X,L,P); al.append(float(l))
        if i%250==0 or i==STEPS:
            ok=n=okd=0
            for _ in range(4):
                X,L,P=q.get(); D=dec(ev(p,st,X))
                for d,a,b in zip(D,L,P): s=''.join(CH[c-1] for c,z in zip(a,b) if z==0); ok+=d==s; okd+=d.replace('.','')==s.replace('.',''); n+=1
            print(i,round(time.time()-t),'loss',round(np.mean(al[-250:]),3),'exact',round(ok/n,3),'digits',round(okd/n,3),flush=True)
            pickle.dump(jax.tree.map(np.asarray,(p,st)),open('seg.pkl','wb'))
