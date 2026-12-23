import sys,time,hashlib,random,itertools
from pathlib import Path
import numpy as np
from PIL import Image
import torch
from torch import nn
from transformers import Dinov2Config,Dinov2Model
weights=Path.home()/".cache/polyimage-views/oa-small.pt"
assert hashlib.sha256(weights.read_bytes()).hexdigest()=='ff45ca7809b2f1f29106405e0c2efb4697d46bba68ae3b728393c6757cc9b839'
torch.set_num_threads(4)
state=torch.load(weights,map_location='cpu',weights_only=True)
d=state['down_sampler.net1.0.weight'].shape[0]
model=nn.Module()
model.dinov2=Dinov2Model(Dinov2Config(hidden_size=384,num_attention_heads=6,num_hidden_layers=12,image_size=518,patch_size=14))
model.down_sampler=nn.Module()
model.down_sampler.net1=nn.Sequential(nn.Linear(384,d),nn.BatchNorm1d(d),nn.ReLU())
model.down_sampler.net2=nn.Sequential(nn.Linear(d,d),nn.BatchNorm1d(d))
model.load_state_dict(state)
model.eval()
def prepare(f,full):
 from PIL import ImageOps
 with Image.open(f) as im:
  im=ImageOps.exif_transpose(im).convert('RGBA')
  bg=Image.new('RGB',im.size,'white')
  bg.paste(im,mask=im.getchannel('A'))
  size=224 if full else 256
  x=np.asarray(ImageOps.pad(bg,(size,size),method=3,color='white'))
  return x if full else x[16:240,16:240]
@torch.inference_mode()
def predict(files,full=False):
 x=np.stack([prepare(f,full) for f in files])
 x=torch.from_numpy(x).float()/255
 x=(x-torch.tensor([.485,.456,.406]))/torch.tensor([.229,.224,.225])
 h=model.dinov2(x.permute(0,3,1,2)).last_hidden_state[:,0]
 return model.down_sampler.net2(model.down_sampler.net1(h))[:,:360].argmax(1).numpy()
def classify(files,refine=True):
 if not 1<=len(files)<=50:raise ValueError("每组需要 1 到 50 张图片")
 t=time.perf_counter()
 # Keep local inference memory bounded. Unique four-way matching is only defined for 2–4 views.
 a=np.concatenate([predict(files[i:i+4]) for i in range(0,len(files),4)])
 raw=''.join('FLBR'[(int(x)+45)//90%4] for x in a)
 if not 2<=len(files)<=4:
  return dict(model='Orient Anything S · 逐图',raw=raw,labels=raw,angles=a.tolist(),ms=round(1000*(time.perf_counter()-t),1),retry=False)
 retry=refine and len(set(raw))!=len(files)
 if retry:a=predict(files,True)
 candidates=[]
 for perm in itertools.permutations('FLBR',len(files)):
  diff=[abs((int(x)-90*'FLBR'.index(y)+180)%360-180) for x,y in zip(a,perm)]
  candidates.append((sum(x*x for x in diff),''.join(perm),max(diff)))
 candidates.sort()
 cost,labels,worst=candidates[0]
 if not refine:labels=raw
 elif worst>70 or candidates[1][0]-cost<3000:labels='U'*len(files)
 return dict(model='Orient Anything S · 两轮匹配' if retry else 'Orient Anything S · 一轮匹配',raw=raw,labels=labels,angles=a.tolist(),ms=round(1000*(time.perf_counter()-t),1),retry=retry)
