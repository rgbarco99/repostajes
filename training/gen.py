"""Synthetic seven-segment lines: LCD / LED fuel pump and dashboard digits, 32 px high."""
import numpy as np, cv2, glob, random
from PIL import Image, ImageDraw, ImageFont
H,W=32,160
SEG={'0':'abcdef','1':'bc','2':'abged','3':'abgcd','4':'fgbc','5':'afgcd','6':'afgedc','7':'abc','8':'abcdefg','9':'abcdfg'}
FONTS=[f for f in glob.glob('/usr/share/fonts/**/*.[to]tf',recursive=True) if not any(k in f.lower() for k in('emoji','symbol','cjk','noto'))][:60]
R=random.Random(); N=np.random.default_rng()
def segs(w,h,t,gap,cut):
    """polygons of the 7 segments in a w x h box, thickness t, gap between segments, cut = bevel"""
    m=h/2; g=gap; c=cut*t
    def hz(y,top):  # horizontal bar at y (centre)
        a=t/2
        if top==0: return [(g+a,y),(g+a+c,y-a),(w-g-a-c,y-a),(w-g-a,y),(w-g-a-c,y+a),(g+a+c,y+a)]
        if top==1: return [(g,y-a),(w-g,y-a),(w-g-t*cut*1.0,y+a),(g+t*cut*1.0,y+a)]
        return [(g+t*cut,y-a),(w-g-t*cut,y-a),(w-g,y+a),(g,y+a)]
    def vt(x,y0,y1,left):
        a=t/2; 
        if left: return [(x-a,y0+g),(x+a,y0+g+c),(x+a,y1-g-c),(x,y1-g),(x-a,y1-g-c*.5)]
        return [(x+a,y0+g),(x-a,y0+g+c),(x-a,y1-g-c),(x,y1-g),(x+a,y1-g-c*.5)]
    p={'a':hz(t/2,1),'g':hz(m,0),'d':hz(h-t/2,2)}
    p['f']=vt(t/2,0,m,True); p['b']=vt(w-t/2,0,m,False)
    fl=lambda P:[(x,h-y) for x,y in P]
    p['e']=fl(vt(t/2,0,m,True)); p['c']=fl(vt(w-t/2,0,m,False))
    return p
def text():
    k=R.random()
    if k<.75:
        n=R.choice([3,4,4,4,5,5]); s=''.join(R.choice('0123456789') for _ in range(n)); d=R.choice([2,2,2,3,3,1])
        if d<n: s=s[:n-d]+'.'+s[n-d:]
    elif k<.95: s=''.join(R.choice('0123456789') for _ in range(R.randint(1,7)))
    else: s='1'*R.randint(1,2)+''.join(R.choice('0123456789') for _ in range(R.randint(1,4)))
    return s
SS=4
def seven():
    s=text(); h=100.; w=h*R.uniform(.42,.68); t=h*R.uniform(.07,.2); gap=R.choice([0,0,R.uniform(0,3.5),R.uniform(1,4)]); cut=R.uniform(.2,1)
    adv=w*R.uniform(1.12,1.55); sl=R.choice([0,R.uniform(0,.2)]); dotr=t*R.uniform(.45,.8); dotmode=R.choice(['in','in','wide']); comma=R.random()<.2; sq=R.random()<.5
    P=segs(w,h,t,gap,cut); x=0; on=[];off=[]; six=R.random()<.12; seven4=R.random()<.12
    for ch in s:
        if ch=='.':
            gapmid=x-(adv-w)/2 if dotmode=='in' else x-(adv-w)/2+t*.7
            if dotmode=='wide': x+=t*R.uniform(1,1.8)
            y=h-dotr*R.uniform(.6,1.1)
            on.append(('dot',gapmid,y,dotr,sq)); 
            if comma: on.append(('poly',[(gapmid,y),(gapmid+dotr,y),(gapmid-dotr*.4,y+dotr*2.4)]))
            continue
        a=SEG[ch]
        if ch=='6' and six: a='fgedc'
        if ch=='9' and six: a='abfgc'
        if ch=='7' and seven4: a='abcf'
        for q in 'abcdefg':
            pts=[(x+u,v) for u,v in P[q]]
            (on if q in a else off).append(('poly',pts))
        x+=adv
    tw=x-adv+w; 
    # place in canvas
    padx,pady=R.uniform(.02,.35)*h,R.uniform(.0,.32)*h; pady2=R.uniform(.0,.32)*h; padx2=R.uniform(.02,.35)*h
    s0=H*SS/(h+pady+pady2); cw=(tw+padx+padx2+sl*h)*s0
    sx=min(1.,W*SS/cw)*R.uniform(.82,1.12); sx=min(sx,W*SS/cw)
    rot=np.deg2rad(R.gauss(0,1.8)); 
    def tr(u,v):
        u=u+sl*(h-v); X=(u+padx)*s0*sx; Y=(v+pady)*s0; cy=H*SS/2
        return (X-(Y-cy)*np.sin(rot), Y+(X-cw*sx/2)*np.sin(rot))
    on_m=np.zeros((H*SS,W*SS),np.uint8); off_m=np.zeros_like(on_m)
    def draw(m,items,vary):
        for it in items:
            c=int(255*(R.uniform(.7,1) if vary else 1))
            if it[0]=='poly': cv2.fillPoly(m,[np.array([tr(*p) for p in it[1]],np.float32).round().astype(int)],c,cv2.LINE_AA)
            else:
                _,u,v,r,q=it
                if q: cv2.fillPoly(m,[np.array([tr(u+a*r,v+b*r) for a,b in((-1,-1),(1,-1),(1,1),(-1,1))],np.float32).round().astype(int)],c)
                else: cv2.circle(m,tuple(int(z) for z in tr(u,v)),max(2,int(r*s0)),c,-1,cv2.LINE_AA)
    draw(on_m,on,R.random()<.3); draw(off_m,off,False)
    return s,on_m,off_m,min(W,int(cw*sx/SS)+1)
def regular():
    """printed text: must read as empty so the general OCR keeps it"""
    f=ImageFont.truetype(R.choice(FONTS),int(24*SS*R.uniform(.7,1)))
    s=''.join(R.choice('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz€/%:') for _ in range(R.randint(2,14)))
    im=Image.new('L',(W*SS,H*SS)); ImageDraw.Draw(im).text((R.randint(0,20),R.randint(-8,20)),s,255,font=f)
    m=np.array(im); return '',m,np.zeros_like(m),W
def smooth(lo,hi,n=3):
    return cv2.resize(N.uniform(lo,hi,(R.randint(2,3),R.randint(2,n+3))).astype(np.float32),(W*SS,H*SS),interpolation=cv2.INTER_CUBIC)
def sample():
    s,on,off,w=(regular if R.random()<.08 else seven)()
    bg=smooth(*(lambda a:(a,min(1,a+R.uniform(0,.3))))(R.uniform(0,.5)))
    con=R.uniform(.12,.75); fg=np.clip(smooth(.0,R.uniform(0,.12))+bg.mean()+con,0,1.3)
    g=R.choice([0,0,R.uniform(0,.35)])
    a=on.astype(np.float32)/255; o=off.astype(np.float32)/255
    if R.random()<.35: a_=cv2.GaussianBlur(a,(0,0),R.uniform(2,7)); a=np.maximum(a,a_*R.uniform(.2,.8))  # LED bloom
    if R.random()<.25: sh=np.roll(a,(R.randint(1,6),R.randint(-6,6)),(0,1)); bg=bg-sh*con*R.uniform(.1,.35)   # LCD shadow
    im=bg*(1-a)+fg*a; im=im+(fg-bg)*o*(1-a)*g
    if R.random()<.45: # reflections
        for _ in range(R.randint(1,4)):
            lay=np.zeros_like(im); q=np.array([[R.uniform(-.2,1.2)*W*SS,R.uniform(-.3,1.3)*H*SS] for _ in range(R.randint(3,5))],np.float32)
            if R.random()<.6: x=R.uniform(0,1)*W*SS; d=R.uniform(4,200); q=np.array([[x,-20],[x+d,-20],[x+d+R.uniform(-40,40),H*SS+20],[x+R.uniform(-40,40),H*SS+20]],np.float32)
            cv2.fillPoly(lay,[q.astype(int)],1.); lay=cv2.GaussianBlur(lay,(0,0),R.uniform(.5,12)); im=im+lay*R.uniform(-.5,.6)*con
    if R.random()<.12: # border line of the bezel
        y=R.choice([R.uniform(0,6),H*SS-R.uniform(0,6)]); cv2.line(im,(0,int(y)),(W*SS,int(y+R.uniform(-8,8))),float(im.mean()+con*R.uniform(-.6,.8)),R.randint(1,6))
    if R.random()<.5: im=1-im
    b=R.uniform(.3,3.4)*SS/2; im=cv2.GaussianBlur(im,(0,0),b)
    if R.random()<.15: k=R.randint(3,9); im=cv2.blur(im,(k,1) if R.random()<.5 else (1,k))
    im=cv2.resize(im,(W,H),interpolation=cv2.INTER_AREA)
    if R.random()<.3: # low-res photo
        q=R.uniform(.45,.9); im=cv2.resize(cv2.resize(im,None,fx=q,fy=q,interpolation=cv2.INTER_AREA),(W,H),interpolation=cv2.INTER_LINEAR)
    im=im+N.normal(0,con*R.uniform(0,.09),im.shape)
    im=np.clip(im,0,1)
    if R.random()<.3: im=cv2.imdecode(cv2.imencode('.jpg',(im*255).astype(np.uint8),[1,R.randint(30,90)])[1],0)/255.
    im=im.astype(np.float32); c=im[:,:w]; im=(im-c.mean())/(c.std()+1e-3)
    im[:,w:]=0
    return im,s
if __name__=='__main__':
    import time; t=time.time(); rows=[]
    S=[sample() for _ in range(60)]; print((time.time()-t)/60)
    g=np.concatenate([np.concatenate([np.clip(S[r*4+c][0]*50+128,0,255) for c in range(4)],1) for r in range(15)],0)
    cv2.imwrite('gen.png',cv2.resize(g,None,fx=2,fy=2)); print([S[i][1] for i in range(60)])
