from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit
import base64
import datetime,json,threading,os,uuid,io,subprocess,mimetypes,re,hashlib,traceback
from PIL import Image,ImageOps
os.umask(0o077)
base=Path(__file__).resolve().parent
web=base/'web'
project=Path.home()/'Desktop/polyimage/四视图朝向评测'
hist=project/'eval/orient'
data={'mine':project/'评测集','demo':project/'示例集'}
for d in [hist,*data.values()]:d.mkdir(parents=True,exist_ok=True)
inferlock=threading.Lock()
lock=threading.Lock()
challenge=project/'eval/multiview/benchmark'
job={}
model=None
runs=project/'eval/multiview/runs'
runs.mkdir(exist_ok=True,parents=True)
def runfile(name):
 if not re.fullmatch(r'[a-zA-Z0-9_-]{1,90}[.]json',name) or (runs/name).is_symlink():raise ValueError()
 return runs/name
def save(path,v):
 tmp=path.with_suffix('.tmp')
 tmp.write_text(json.dumps(v,ensure_ascii=False))
 tmp.replace(path)
def scan(key):
 root=data[key]
 out=[]
 for d in sorted(root.iterdir()):
  if d.name.startswith('.') or d.is_symlink() or not d.is_dir():continue
  pics=sorted(p for p in d.iterdir() if not p.is_symlink() and p.is_file() and not p.name.startswith('.') and p.suffix.lower() in ['.jpg','.jpeg','.png','.webp'])
  out.append((d.name,pics))
 return out
directions={'前':'F','正面':'F','前面':'F','front':'F','后':'B','背面':'B','后面':'B','back':'B','左':'L','左侧':'L','left':'L','右':'R','右侧':'R','right':'R'}
def group(name,pics,folder,refine):
 row=dict(name=name,files=[p.name for p in pics],images=[],truth=''.join(directions.get(p.stem.lower(),'-') for p in pics))
 if len(pics)!=4:return dict(row,error=f'找到 {len(pics)} 张，需要 4 张')
 try:
  inputs=[];seen=set()
  for p in pics:
   if p.is_symlink() or p.stat().st_size>32000000:raise ValueError('图片无效或超过 32 MB')
   buf=p.read_bytes()
   with Image.open(io.BytesIO(buf)) as im:
    if im.width*im.height>25000000:raise ValueError('单张超过 2500 万像素')
    im=ImageOps.exif_transpose(im).convert('RGBA')
    im.thumbnail((360,360))
    seen.add(hashlib.sha256(im.tobytes()).digest())
    f=uuid.uuid4().hex+'.png'
    im.save(folder/f)
    row['images'].append(folder.name+'/'+f)
   inputs.append(io.BytesIO(buf))
  if len(seen)!=4:return dict(row,error='有重复图，请检查')
  return dict(row,**model.classify(inputs,refine))
 except ValueError as e:return dict(row,error=str(e)[:80])
 except Exception:
  traceback.print_exc()
  return dict(row,error='图片读取或推理失败')
def run(runid,groups,refine):
 global model
 folder=hist/runid
 try:
  if model is None:
   import small
   model=small
  for name,pics in groups:
   row=group(name,pics,folder,refine)
   with lock:
    job['rows'].append(row)
    save(folder/'run.json',job)
 except Exception:
  traceback.print_exc()
  job['error']='模型运行失败，请检查服务日志'
 finally:
  with lock:
   job['running']=False
   save(folder/'run.json',job)
def read(rid):
 if not re.fullmatch('[0-9-]+',rid):raise ValueError()
 r=json.loads((hist/rid/'run.json').read_text())
 if r['running'] and rid!=job.get('id'):r.update(running=False,error='上次运行中断，已保留完成部分')
 return r
class Handler(BaseHTTPRequestHandler):
 def reply(self,obj,code=200,mime='application/json'):
  b=obj if isinstance(obj,bytes) else json.dumps(obj).encode()
  self.send_response(code);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(b)))
  self.send_header('Cache-Control','no-store');self.send_header('Cross-Origin-Resource-Policy','same-origin');self.send_header('X-Frame-Options','DENY');self.end_headers();self.wfile.write(b)
 def do_GET(self):
  if self.headers.get('Host') not in ['127.0.0.1:5198','localhost:5198']:return self.reply({},403)
  p=urlsplit(self.path).path
  try:
   if p=='/oa/sets':
    out=[]
    for f in sorted((project/'eval/sets').glob('mv-*/set.json')):
     if f.is_symlink() or f.parent.is_symlink():continue
     d=json.loads(f.read_text())
     if d.get('kind')=='multi':out.append(dict(d,id=f.parent.name))
    return self.reply(out)
   if re.fullmatch('/oa/sets/mv-[a-z0-9-]+/[a-f0-9-]+[.]jpg',p):
    f=project/'eval'/p[4:]
    if f.is_symlink() or f.parent.is_symlink():raise ValueError()
    return self.reply(f.read_bytes(),mime='image/jpeg')
   if p=='/oa/history':return self.reply(sorted([f.name for f in runs.glob('*.json') if not f.is_symlink()],reverse=True))
   if p.startswith('/oa/history/'):return self.reply(runfile(p.split('/')[-1]).read_bytes())
   if p=='/oa/benchmark':return self.reply((challenge/'results.json').read_bytes())
   if re.fullmatch('/oa/cases/c[0-9]{2}/[1-4].jpg',p):return self.reply((challenge/p[4:]).read_bytes(),mime='image/jpeg')
   if p=='/oa/state':
    ids=sorted([f.parent.name for f in hist.glob('*/run.json') if re.fullmatch('[0-9-]+',f.parent.name)],reverse=True)
    return self.reply(dict(ids=ids,active=job.get('id') if job.get('running') else None,sets={k:[dict(name=n,count=len(v)) for n,v in scan(k)] for k in data}))
   if p.startswith('/oa/run/'):return self.reply(read(p.split('/')[-1]))
   if re.fullmatch('/oa/img/[0-9-]+/[a-f0-9]{32}.png',p):return self.reply((hist/p[8:]).read_bytes(),mime='image/png')
   if p=='/' or p=='/index.html':f=web/'index.html'
   elif re.fullmatch('/assets/[a-zA-Z0-9_.-]+',p):f=web/p[1:]
   else:return self.reply({},404)
   return self.reply(f.read_bytes(),mime=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
  except Exception:return self.reply({'error':'无法读取项目或记录'},404)
 def do_POST(self):
  host=self.headers.get('Host')
  if host not in ['127.0.0.1:5198','localhost:5198'] or self.headers.get('Origin')!='http://'+host or self.headers.get('X-PolyImage')!='views':return self.reply({},403)
  try:
   size=int(self.headers['Content-Length'])
   if self.path=='/oa/sets':
    if not 0<size<64000000:raise ValueError()
    q=json.loads(self.rfile.read(size))
    if not q['groups']:raise ValueError()
    target=project/'eval/sets'
    target.mkdir(parents=True,exist_ok=True)
    ident='mv-'+uuid.uuid4().hex[:12]
    tmp=project/'eval'/('.'+ident)
    tmp.mkdir()
    try:
     for g in q['groups']:
      if not 1<=len(g['images'])<=50:raise ValueError()
      names=[]
      for src in g['images']:
       raw=base64.b64decode(src.split(',',1)[1],validate=True)
       with Image.open(io.BytesIO(raw)) as im:
        if im.format!='JPEG' or max(im.size)>512:raise ValueError()
        im.verify()
       name=uuid.uuid4().hex+'.jpg'
       (tmp/name).write_bytes(raw)
       names.append(name)
      g['images']=names
     save(tmp/'set.json',dict(id=ident,name=q['name'],kind='multi',groups=q['groups'],cases=[],criteria=[]))
     tmp.rename(target/ident)
    finally:
     if tmp.exists():
      for f in tmp.iterdir():f.unlink()
      tmp.rmdir()
    return self.reply(dict(id=ident))
   if self.path=='/oa/history':
    if not 0<size<10000000:raise ValueError()
    q=json.loads(self.rfile.read(size))
    row=q['row']
    if not 1<=len(row['images'])<=50 or not all(i.startswith('data:image/jpeg;base64,') for i in row['images']):raise ValueError()
    with lock:
     path=runfile(q['file'])
     if q['index']==0:
      if path.exists():raise ValueError()
      record=dict(method=q['method'],title=q['title'],prompt=q['prompt'],total=q['total'],cases=[])
     else:record=json.loads(path.read_bytes())
     if len(record['cases'])!=q['index']:raise ValueError()
     record['cases'].append(row)
     save(path,record)
    return self.reply({})
   if self.path=='/oa/predict':
    global model
    if not 0<size<10000000:raise ValueError()
    req=json.loads(self.rfile.read(size))
    if not 1<=len(req['images'])<=50:raise ValueError()
    batch=[]
    for src in req['images']:
     if not src.startswith('data:image/jpeg;base64,'):raise ValueError()
     buf=base64.b64decode(src.split(',')[1],validate=True)
     with Image.open(io.BytesIO(buf)) as im:
      if im.format!='JPEG' or max(im.size)>512:raise ValueError()
     batch.append(io.BytesIO(buf))
    with inferlock:
     if req.get('strategy')=='large-review':
      import large
      return self.reply(large.review(batch))
     if req.get('strategy')=='gemma-local':
      import review_geometry
      return self.reply(review_geometry.gemma(batch,req.get('labels'),req.get('originalLabels')))
     if req.get('strategy')=='large-geometry':
      import large
      return self.reply(large.classify(batch))
     if req.get('strategy') in ('geometry','geometry-plus','geometry-perspective'):
      import view_geometry
      return self.reply(view_geometry.classify(batch,refine=req.get("strategy")=="geometry-plus",
                                               perspective=req.get("strategy")=="geometry-perspective"))
     if model is None:
      import small
      model=small
     return self.reply(model.classify(batch,bool(req.get('refine'))))
   if size<0 or size>4096:raise ValueError()
   q=json.loads(self.rfile.read(size))
   if self.path=='/oa/open':
    subprocess.Popen(['/usr/bin/open',str(data[q['set']])])
    return self.reply({})
   with lock:
    if self.path=='/oa/start':
     if job.get('running'):return self.reply({'error':'已有评测进行中'},409)
     groups=scan(q['set'])
     if not groups:return self.reply({'error':'请先添加图片子文件夹'},400)
     rid=datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')
     (hist/rid).mkdir()
     job.clear();job.update(id=rid,running=True,total=len(groups),rows=[],dataset=q['set'],refine=bool(q['refine']))
     save(hist/rid/'run.json',job)
     threading.Thread(target=run,args=(rid,groups,job['refine'])).start()
     return self.reply({'id':rid})
    if self.path=='/oa/label':
     r=read(q['id'])
     if r['running'] or not re.fullmatch('[FRLB-]{4}',q['truth']):raise ValueError()
     r['rows'][q['i']]['truth']=q['truth']
     save(hist/r['id']/'run.json',r)
     return self.reply(r)
   self.reply({},404)
  except Exception:self.reply({'error':'操作失败，请检查项目目录及权限'},400)
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',5198),Handler).serve_forever()
