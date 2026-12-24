// Folder-backed history. No model requests, server fallbacks or writes.
export async function directory(root,...names) {
  for (const name of names) root=await root.getDirectoryHandle(name);
  return root;
}
async function jsonFile(dir,name) {
  return JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text());
}
async function optional(read,fallback){
  try { return await read(); }
  catch(error){if(error.name==='NotFoundError')return fallback;throw error}
}
async function jpeg(dir,name){
  const file=await (await dir.getFileHandle(name)).getFile();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve('data:image/jpeg;base64,'+reader.result.split(',')[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}
// Share a snapshot while switching tabs. Explicit refresh and folder changes start fresh.
const sessions=new WeakMap();
export function clearMultiCache(root){sessions.delete(root)}
function session(root){
  if(!sessions.has(root))sessions.set(root,new Map());
  return sessions.get(root);
}
function once(cache,key,load){
  if(!cache.has(key)){
    const work=Promise.resolve().then(load).catch(error=>{cache.delete(key);throw error});
    cache.set(key,work);
  }
  return cache.get(key);
}
export async function mapLimited(items,limit,fn){
  const results=new Array(items.length);
  let index=0;
  async function worker(){
    while(index<items.length){
      const i=index++;
      results[i]=await fn(items[i],i);
    }
  }
  await Promise.all(Array.from({length:Math.min(items.length,limit)},worker));
  return results;
}
function limitReads(limit){
  const waiting=[];
  let active=0;
  return async read=>{
    if(active>=limit)await new Promise(resolve=>waiting.push(resolve));
    else active++;
    try{return await read()}
    finally{if(waiting.length)waiting.shift()();else active--}
  };
}
const imageQueue=limitReads(12);
export function setImage(root,id,name){
  if(!/^[^/\\]+\.jpe?g$/i.test(name))throw Error('评测集图片名无效');
  const cache=session(root);
  return once(cache,'image/'+id+'/'+name,()=>imageQueue(async()=>{
    const dir=await once(cache,'set/'+id,()=>directory(root,'eval','sets',id));
    return jpeg(dir,name);
  }));
}
export function folderMetadata(root){
  return once(session(root),'metadata',()=>optional(async()=>jsonFile(await directory(root,'eval','multiview','benchmark'),'results.json'),{cases:[]}));
}
export async function folderBenchmark(root) {
  const cases=await folderMetadata(root);
  const sets=await optional(()=>directory(root,'eval','sets'),null);
  if(!sets)return {...cases,samples:[]};
  const ids=[];
  for await(const [name,handle] of sets.entries())if(handle.kind==='directory')ids.push(name);
  ids.sort((a,b)=>a==='mv-all'?-1:b==='mv-all'?1:a.localeCompare(b));
  for(const id of ids){
    const set=await optional(async()=>jsonFile(await sets.getDirectoryHandle(id),'set.json'),null);
    if(!set?.groups?.length || (set.kind!=='multi'&&id!=='mv-all'))continue;
    const groups=set.groups.filter(g=>Array.isArray(g?.images)&&g.images.length&&g.images.every(n=>/^[^/\\]+\.jpe?g$/i.test(n)));
    const samples=await mapLimited(groups,6,async group=>{
      const images=await optional(()=>Promise.all(group.images.map(n=>setImage(root,id,n))),null);
      return images && {...group,images,pred:{}};
    });
    if(samples.some(Boolean))return {...cases,samples:samples.filter(Boolean)};
  }
  return {...cases,samples:[]};
}
export function folderReader(root){
  const cache=session(root);
  // Legacy runs embed the same JPEG in many JSON documents. Retain a single copy.
  if(!cache.has('embedded'))cache.set('embedded',new Map());
  const embedded=cache.get('embedded');
  async function resolve(src){
    if(typeof src!=='string')throw Error('图片引用无效');
    if(/^data:image\/(jpeg|png|webp);base64,/.test(src)){
      if(!embedded.has(src))embedded.set(src,src);
      return embedded.get(src);
    }
    if(!/^[a-f0-9]{64}\.jpg$/.test(src))throw Error('需要本地历史图片');
    return once(cache,'shared/'+src,()=>imageQueue(async()=>{
      const dir=await once(cache,'images',()=>directory(root,'eval','multiview','images'));
      return jpeg(dir,src);
    }));
  }
  return name=>once(cache,'run/'+name,async()=>{
    const runs=await once(cache,'runs',()=>directory(root,'eval','multiview','runs'));
    const r=await jsonFile(runs,name);
    if(!Array.isArray(r.cases))throw Error('缺少评测组');
    await mapLimited(r.cases,6,async c=>{c.images=await Promise.all(c.images.map(resolve))});
    return r;
  });
}

// Read-only adapter for browsers opening a local HTML file.
export function selectedRoot(files){
  const missing=()=>new DOMException('未找到文件或文件夹','NotFoundError');
  function folder(name){
    const children=new Map();
    return {name,kind:'directory',children,entries:()=>children.entries(),
      async getDirectoryHandle(key){
        const d=children.get(key);
        if(d?.kind!=='directory')throw missing();
        return d;
      },
      async getFileHandle(key){
        const f=children.get(key);
        if(f?.kind!=='file')throw missing();
        return f;
      }};
  }
  let root;
  for(const file of files){
    const [top,...parts]=file.webkitRelativePath.split('/');
    if(parts[0]!=='eval'||!['sets','multiview'].includes(parts[1]))continue;
    root??=folder(top);
    if(top!==root.name)throw Error('仅选择一个历史文件夹');
    let d=root;
    for(const part of parts.slice(0,-1)){
      if(!d.children.has(part))d.children.set(part,folder(part));
      d=d.children.get(part);
    }
    d.children.set(file.name,{kind:'file',name:file.name,getFile:async()=>file});
  }
  if(!root?.children.get('eval')?.children.get('multiview')?.children.has('runs'))
    throw Error('请选包含 eval 的上一级文件夹，勿直接选择 eval 或 runs。');
  return root;
}
