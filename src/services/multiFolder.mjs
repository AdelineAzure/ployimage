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
export async function folderBenchmark(root) {
  const cases=await optional(async()=>jsonFile(await directory(root,'eval','multiview','benchmark'),'results.json'),{cases:[]});
  const setDir=await optional(()=>directory(root,'eval','sets','mv-all'),null);
  const set=setDir && await optional(()=>jsonFile(setDir,'set.json'),null);
  const samples=[];
  for (const group of set?.groups||[]) {
    if(!Array.isArray(group.images)||!group.images.length||!group.images.every(n=>/^[^/\\]+\.jpe?g$/i.test(n)))continue;
    const images=await optional(()=>Promise.all(group.images.map(n=>jpeg(setDir,n))),null);
    if(images)samples.push({...group,images,pred:{}});
  }
  return {...cases,samples};
}
export function folderReader(root){
  const cache=new Map();
  let imagesDir;
  async function resolve(src){
    if(typeof src!=='string')throw Error('图片引用无效');
    if(/^data:image\/(jpeg|png|webp);base64,/.test(src))return src;
    if(!/^[a-f0-9]{64}\.jpg$/.test(src))throw Error('需要本地历史图片');
    imagesDir??=directory(root,'eval','multiview','images');
    if(!cache.has(src))cache.set(src,imagesDir.then(dir=>jpeg(dir,src)));
    return cache.get(src);
  }
  return async function read(name){
    const r=await jsonFile(await directory(root,'eval','multiview','runs'),name);
    if(!Array.isArray(r.cases))throw Error('缺少评测组');
    for(const c of r.cases){
      c.images=await Promise.all(c.images.map(resolve));
    }
    return r;
  };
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
