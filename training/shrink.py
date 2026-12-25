import onnx, numpy as np
from onnx import numpy_helper as nh, helper as oh, TensorProto as TP
A='models/package/assets/'
def half(m):
    """store big float weights as fp16 + Cast (folded at load time): half the download, same float32 graph"""
    g=m.graph; new=[]
    for t in list(g.initializer):
        a=nh.to_array(t)
        if a.dtype==np.float32 and a.size>64:
            g.initializer.remove(t); g.initializer.append(nh.from_array(a.astype(np.float16),t.name+'_h')); new.append(oh.make_node('Cast',[t.name+'_h'],[t.name],to=TP.FLOAT))
    for n in list(g.node):
        if n.op_type=='Constant':
            a=nh.to_array(n.attribute[0].t) if n.attribute[0].name=='value' else None
            if a is not None and a.dtype==np.float32 and a.size>64:
                n.attribute[0].t.CopyFrom(nh.from_array(a.astype(np.float16))); o=n.output[0]; n.output[0]=o+'_h'; new.append(oh.make_node('Cast',[o+'_h'],[o],to=TP.FLOAT))
    for n in reversed(new): g.node.insert(0,n)
    # constants must come before their casts
    cs=[n for n in g.node if n.op_type=='Constant']; rest=[n for n in g.node if n.op_type!='Constant']; del g.node[:]; g.node.extend(cs+rest)
    return m
det=onnx.load(A+'ch_PP-OCRv4_det_infer.onnx'); onnx.save(half(det),'det.onnx')
rec=onnx.load(A+'ch_PP-OCRv4_rec_infer.onnx'); g=rec.graph
print([ (n.op_type,list(n.input),list(n.output)) for n in g.node[-6:]])
raw=[k for k in open(A+'ppocr_keys_v1.txt',encoding='utf8').read().split('\n') if k]
keys=['']+raw+[' ']; print(len(keys))
want=set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:;/%-+*=()€$°²³ ÁÉÍÓÚÑáéíóúñüÜ'\"&#!?_<>[]")
idx=[0]+[i for i,k in enumerate(keys) if i and k in want]; print(len(idx),''.join(keys[i] for i in idx))
init={t.name:t for t in g.initializer}; cons={n.output[0]:n for n in g.node if n.op_type=='Constant'}
def get(name): return nh.to_array(init[name]) if name in init else nh.to_array(cons[name].attribute[0].t)
def put(name,a):
    if name in init: init[name].CopyFrom(nh.from_array(a,name))
    else: cons[name].attribute[0].t.CopyFrom(nh.from_array(a))
done=0
for n in g.node:
    for i in n.input:
        if i in init or i in cons:
            a=get(i)
            if a.ndim and a.shape[-1]==len(keys): print(n.op_type,i,a.shape); put(i,np.ascontiguousarray(a[...,idx])); done+=1
print('pruned',done)
for o in g.output: o.CopyFrom(oh.make_tensor_value_info(o.name,TP.FLOAT,['n','t',len(idx)]))
del g.value_info[:]
onnx.save(half(rec),'rec.onnx'); open('rec_keys.txt','w',encoding='utf8').write(''.join(keys[i] for i in idx))
