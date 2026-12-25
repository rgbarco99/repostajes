import pickle, numpy as np, onnx
from onnx import helper as h, numpy_helper as nh, TensorProto as TP
from train import ARCH
p,st=pickle.load(open('seg.pkl','rb')); nodes=[];init=[]
def I(n,a): init.append(nh.from_array(a.astype(np.float16),n+'_h')); nodes.append(h.make_node('Cast',[n+'_h'],[n],to=TP.FLOAT))
x='input'; shp=1
for i,((kh,kw,ci,co,pad,pool),q,s) in enumerate(zip(ARCH,p['l'],st)):
    k=q['g']/np.sqrt(s['v']+1e-5); I(f'w{i}',q['w']*k[:,None,None,None]); I(f'b{i}',q['b']-s['m']*k)  # batch norm folded into the convolution
    P=[kh//2,kw//2]*2 if pad=='S' else [0,kw//2]*2
    nodes.append(h.make_node('Conv',[x,f'w{i}',f'b{i}'],[f'c{i}'],pads=P,kernel_shape=[kh,kw])); nodes.append(h.make_node('Relu',[f'c{i}'],[f'r{i}'])); y=f'r{i}'
    if ci==co: nodes.append(h.make_node('Add',[y,x],[f'a{i}'])); y=f'a{i}'
    if pool: nodes.append(h.make_node('MaxPool',[y],[f'p{i}'],kernel_shape=pool,strides=pool)); y=f'p{i}'
    x=y
I('ow',p['o']['w']); I('ob',p['o']['b'])
nodes+= [h.make_node('Conv',[x,'ow','ob'],['o'],kernel_shape=[1,1]),h.make_node('Squeeze',['o','ax'],['o2']),h.make_node('Transpose',['o2'],['o3'],perm=[0,2,1]),h.make_node('Softmax',['o3'],['probs'],axis=-1)]
init.append(nh.from_array(np.array([2],np.int64),'ax'))
g=h.make_graph(nodes,'seven_segment',[h.make_tensor_value_info('input',TP.FLOAT,['n',1,32,'w'])],[h.make_tensor_value_info('probs',TP.FLOAT,['n','t',12])],init)
m=h.make_model(g,opset_imports=[h.make_opsetid('',13)]); m.ir_version=8; onnx.checker.check_model(m); onnx.save(m,'seg.onnx')
