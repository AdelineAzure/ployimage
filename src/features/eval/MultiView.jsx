import {mapLimited,setImage} from "../../services/multiFolder.mjs";
import {prompt as directionPrompt, gemmaProfiles, profileTitles, classifyDirections, loadBenchmark, firstCase, relativeOrient, storedLabel, englishCodes, codes as directionCodes} from '../../views.mjs';
import {MAX_DETECT_IMAGES_PER_BATCH as maxViews} from '../../config/appConfig';
import {writeSetImage} from "../../services/evalStore";
import {MAX_EVAL_SETS} from "../../services/evalCore";
import React,{useState,useEffect,useRef} from 'react';
import './multiview.css';
const methods={'small-geometry':'Small · 几何判断','small-geometry-plus':'Small · 几何复核（试验）','small-perspective':'Small · 透视拟合（试验）','large-geometry':'Large · 几何判断','large-review':'Large · 几何复核（试验）',vfirst:'Gemma · 英文方向 JSON',vlocal:'Gemma · 图像复核（试验）',...profileTitles,small:'Small 单次','small-plus':'Small 复判'};
const codes={...directionCodes,T:'顶',D:'底',U:'待定','-':'未标'};
const reason={OFFSET:'偏轴多视图',DUP:'视角重复',MISSING:'缺面',MIX:'混主体',ANGLE:'斜角',CHECK:'存疑'};
const complete=s=>/^[FBLRTD]+$/.test(s)&&new Set(s).size===s.length;
function judge(c,r){
 if(c.reason==='mixed'&&r&&!r.error)return r.reason==='MIX'?'拦截':r.labels===c.directionTruth?'方向正确':'误放';
 if(!r||r.error||(!r.reason&&c.images&&r.labels?.length!==c.images.length))return '失败';
 if(!c.expect||c.expect.includes('-'))return complete(r.labels)?'可排':'待确认';
 if(c.expect==='offset')return r.reason==='OFFSET'?'全对':complete(r.labels)?'待确认':'误拦';
 if(c.expect==='review')return complete(r.labels)||r.reason==='OFFSET'?'误放':'拦截';
 if(!/^[FBLRTD]+$/.test(r.labels))return '误拦';
 return c.expect===r.labels?'全对':'错排';
}
function display(r){return r?.error||reason[r?.reason]||[...(r?.labels||'')].map(x=>codes[x]).join(' · ')}
async function dir(root,create=false){
 let d=root;
 for(const name of ['eval','multiview','runs'])d=await d.getDirectoryHandle(name,{create});
 return d;
}
async function write(folder,name,data){
 const f=await folder.getFileHandle(name,{create:true}),w=await f.createWritable();
 await w.write(JSON.stringify(data));await w.close()
}
async function thumb(f){
 const im=await createImageBitmap(f);const s=Math.min(384/im.width,384/im.height,1);
 const c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.width*s));c.height=Math.max(1,Math.round(im.height*s));
 const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);im.close();return c.toDataURL('image/jpeg',.93)
}
export async function checkedDirections(runGemma,prompt,images,mode,numbered=false){
 const raw=await classifyDirections(runGemma,prompt,images,numbered);
 if(mode!=='vlocal'||raw.parseFailed||raw.error)return raw;
 const res=await fetch('/oa/predict',{
   method:'POST',headers:{'Content-Type':'application/json','X-PolyImage':'views'},
   body:JSON.stringify({images,strategy:'gemma-local',labels:raw.labels,originalLabels:raw.originalLabels})
 });
 if(!res.ok)throw Error('Gemma 图像复核失败，请检查本机服务');
 const r=await res.json();
 if(r.geometryVersion!=='gemma-local-1'||r.reference!=='first'||r.baselineLabels!==raw.labels||
    r.labels?.length!==images.length||!/^F[FRBL]*$/.test(r.labels))throw Error('Gemma 图像复核返回异常，请检查本机版本');
 const Directions=[...r.labels].map(x=>englishCodes[x]);
 return {...raw,...r,Directions,outputText:JSON.stringify({Directions}),ms:Math.round(raw.ms+r.localMs)};
}
async function predict(images,mode){
 const perspective=mode==="small-perspective", plus=mode==="small-geometry-plus", checked=mode==="large-review", large=checked||mode==="large-geometry", geometry=perspective||plus||large||mode==="small-geometry";
 const res=await fetch('/oa/predict',{method:'POST',headers:{'Content-Type':'application/json','X-PolyImage':'views'},body:JSON.stringify({images,refine:mode==='small-plus',strategy:checked?'large-review':perspective?'geometry-perspective':plus?'geometry-plus':large?'large-geometry':geometry?'geometry':undefined})});
 if(!res.ok)throw Error((large?'Large':'Small')+' 服务不可用，请检查本机权重和 PolyImage 服务');
 const r=await res.json();
 if(checked && r.geometryVersion!=="large-review-1")throw Error("Large 几何复核未加载，请重启本机服务");
 if(perspective && r.geometryVersion!=="small-perspective-1")throw Error("透视拟合未加载，请重启本机服务");
 if(plus && r.geometryVersion!=="small-review-1")throw Error("几何复核未加载，请重启本机服务");
 if(large && r.model!=='Orient Anything Large + geometry')throw Error("未加载 Large，已停止保存，请重启本机服务");
 if(geometry && r.reference!=="first")throw Error("本机服务尚未加载几何判断，请重启 PolyImage");
 return relativeOrient(r)
}
function tiles(c){
 const labels=c.directionTruth||(/^[FBLRTD-]+$/.test(c.expect)?c.expect:'')
 return c.images.map((src,j)=>({src,source:c.sources[j],origin:c.origins?.[j]||c.name,label:labels[j]||'-'}))
}
function shownLabel(c,j){
 if(j===0)return 'F';
 return tiles(firstCase(c))[j].label;
}
function regroup(c,list){
 const truth=list.map(t=>t.label).join(''),origins=list.map(t=>t.origin)
 const mixed=new Set(origins).size>1
 return {...c,images:list.map(t=>t.src),sources:list.map(t=>t.source),origins,
 reason:mixed?'mixed':c.reason==='axis'?'axis':'ok',directionTruth:mixed?truth:undefined,
 expect:mixed?'review':/^-+$/.test(truth)?'':truth}
}
function shuffleGroup(c){
 const a=tiles(c)
 for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}
 if(a.every((t,j)=>t.src===c.images[j]))a.push(a.shift())
 return regroup(c,a)
}
function swapTiles(groups,[i,j],[k,l]){
 const a=tiles(groups[i]),b=i===k?a:tiles(groups[k])
 ;[a[j],b[l]]=[b[l],a[j]]
 return groups.map((g,n)=>n===i?regroup(g,a):n===k?regroup(g,b):g)
}

export default function MultiView({ev,requested,root,runGemma,onResults,reloadLocal}){
 const [db,setDb]=useState(null),[page,tab]=useState('custom'),[error,warn]=useState(''),[method,M]=useState('trio'),[prompt,P]=useState(directionPrompt),[batch,B]=useState([]),[record,R]=useState(null),[busy,W]=useState(false),[name,N]=useState(''),[expect,T]=useState(''),[progress,setProgress]=useState('');
 const [zoom,Z]=useState(null);
 const stop=useRef(false);const [size,setSize]=useState(4);
 const [title,setTitle]=useState("多视图评测集"),[note,setNote]=useState("");
 useEffect(()=>{
  const s=requested?.set;
  if(!s)return;
  let live=true;
  W(true);warn("");setTitle(s.name);
  async function readImage(f){
    if(root)return setImage(root,s.id,f);
    const res=await fetch('/oa/sets/'+s.id+'/'+f);
    if(!res.ok)throw Error('图片读取失败');
    const blob=await res.blob();return new Promise((ok,no)=>{const rd=new FileReader();rd.onload=()=>ok(rd.result);rd.onerror=no;rd.readAsDataURL(blob)})
  }
  async function openSet(){
   const cases=[];
   try{
    // Paint the first cards before reading the rest. Keep editing locked until complete.
    while(live && cases.length<s.groups.length){
     const slice=s.groups.slice(cases.length,cases.length+(cases.length?24:6));
     const next=await mapLimited(slice,6,async g=>{
      const images=await Promise.all(g.images.map(readImage));
      const alt=g.alternate&&!root?{...g.alternate,src:await readImage(g.alternate.image)}:undefined;
      if(images.some(x=>!x.startsWith("data:image/jpeg;base64,")))throw Error("找不到完整的多视图图片");
      return {...g,alternate:undefined,alt,images,pred:{}};
     });
     if(!live)return;
     cases.push(...next);
     B([...cases]);setProgress('读取评测集 '+cases.length+' / '+s.groups.length+' 组');
    }
    if(live)setSize(cases[0]?.images.length||4);
   }catch(e){if(live){B([]);warn('评测集图片读取失败，请检查文件是否完整。'+e.message)}}
   finally{if(live){W(false);setProgress('')}}
  }
  openSet();
  return()=>{live=false};
 },[requested,root]);
 async function saveSet(){
  W(true);warn("");
  try{
   if(!root){
    const res=await fetch('/oa/sets',{method:'POST',headers:{'Content-Type':'application/json','X-PolyImage':'views'},body:JSON.stringify({name:title,groups:batch.map(({pred,...g})=>g)})});
    if(!res.ok)throw Error('保存失败，请检查本机服务和图片大小');
    reloadLocal();setNote('已保存到四视图朝向评测 / eval / sets');return
   }
   if(root&&await root.requestPermission({mode:"readwrite"})!=="granted")throw Error("无法写入该目录");
   if(ev.sets.length>=MAX_EVAL_SETS)throw Error("当前历史文件夹的评测集已经满了");
   const id="mv-"+crypto.randomUUID().slice(0,8),groups=[];
   for(const c of batch){
    const images=[];
    for(const src of c.images){
     if(!src.startsWith("data:image/jpeg;base64,"))throw Error("缩略图格式错误");
     const bytes=Uint8Array.from(atob(src.split(",")[1]),x=>x.charCodeAt(0));
     images.push(await writeSetImage(root,id,new File([bytes],crypto.randomUUID()+".jpg",{type:"image/jpeg"})));
    }
    groups.push({...c,images,pred:undefined})
   }
   if(!await ev.saveSet({id,kind:"multi",name:title,groups,cases:[],criteria:[]}))throw Error("保存未完成");
   setNote("已存入原评测集列表 · "+id)
  }catch(e){warn(e.message)}finally{W(false)}
 }
 const [panel, setPanel] = useState('');
 useEffect(()=>{
   stop.current=false;
   return()=>{stop.current=true};
 },[root]);
 useEffect(()=>{
   if(panel!=='add'||db)return;
   let live=true;
   loadBenchmark(root).then(data=>{if(live)setDb(data)}).catch(()=>{if(live)warn('固定样本读取失败')});
   return()=>{live=false};
 },[root,panel,db]);
 const gemma=method.startsWith('v')||method==='both'||method==='trio'||method==='trio-review';
 const [filter, setFilter] = useState('all');
 const [query, setQuery] = useState('');
 const [menu, setMenu] = useState(null);
 const [running, setRunning] = useState(false);
 const results = useRef(null);
 useEffect(() => {
   const grid = results.current;
   if (!grid) return;
   const delta = grid.getBoundingClientRect().top - grid.previousElementSibling.offsetHeight - 14;
   if (delta < 0) window.scrollBy(0,delta);
 }, [filter,query]);
 useEffect(() => {
   if (!note) return;
   const timer = setTimeout(()=>setNote(''),4000);
   return () => clearTimeout(timer);
 }, [note]);
 const filesInput = useRef(null), folderInput = useRef(null);
 function resetFilters(){ setFilter('all'); setQuery(''); }
 useEffect(() => {
   function close(e) {
     if (e.key === 'Escape') {
       if (menu !== null) setMenu(null);
       else if (!document.querySelector('.mv dialog[open]')) choose(null);
     } else if (e.type === 'pointerdown' && !e.target.closest('.mv-menu')) setMenu(null);
   }
   document.addEventListener('keydown',close);
   document.addEventListener('pointerdown',close);
   return () => {
     document.removeEventListener('keydown',close);
     document.removeEventListener('pointerdown',close);
   };
 }, [menu]);
 async function reuse(cases){
  W(true);warn('');
  try{
   const out=[];
   for(const c of cases){
    const images=await Promise.all(c.images||c.viewOrder.map(async i=>{
     const response=await fetch('/oa/cases/'+c.name+'/'+i+'.jpg');
     if(!response.ok)throw Error('图片载入失败');
     return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;response.blob().then(b=>reader.readAsDataURL(b)).catch(reject)})
    }));
    const {viewOrder,...item}=c;out.push({...item,images,pred:{}})
   }
   resetFilters();choose(null);setUndo([]);B(old=>[...old,...out]);tab('custom')
  }catch(e){warn(e.message)}finally{W(false)}
 }
 async function add(e,folder){
  const files=Array.from(e.target.files).filter(f=>/\.(png|webp|jpe?g)$/i.test(f.name));e.target.value='';
  if(!files.length)return;
  W(true);warn('');
  try{
   const groups=new Map();
   for(const f of files){const key=folder?f.webkitRelativePath.split('/').slice(0,-1).join('/'):name.trim()||'用例 '+(batch.length+1);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f)}
   const next=[],invalid=[];
   for(const [key,fs] of groups){
    if(!fs.length||fs.length>maxViews){invalid.push(key+' ('+fs.length+' 张)');continue}
    const dirs={front:'F',back:'B',left:'L',right:'R','正面':'F','背面':'B','左':'L','右':'R'};
    const truth=fs.map(f=>dirs[f.name.replace(/\.[^.]+$/,'').toLowerCase()]||'-').join('');
    next.push({name:key,category:'自建用例',sources:fs.map(f=>f.name),images:await Promise.all(fs.map(thumb)),expect:(!folder&&expect)|| (complete(truth)?truth:''),pred:{}})
   }
   resetFilters();choose(null);setUndo([]);B(old=>[...old,...next]);if(invalid.length)warn('跳过超出张数限制的目录：'+invalid.join('、'));N('');T('')
  }catch(e){warn(e.message)}finally{W(false)}
 }
 const [undo,setUndo]=useState([]);
 function edit(next){setMenu(null);warn('');setNote('');setUndo(u=>[...u.slice(-19),batch]);B(next);choose(null)}
 const [slot,choose]=useState(null),queue=useRef(Promise.resolve());
 const ready=batch.length>0&&batch.every(c=>c.images.length>=1&&c.images.length<=maxViews&&c.images.every(Boolean));
 function append(files,target){
  if(!files.length||busy)return;
  warn('');setNote('');choose(null);setUndo([]);resetFilters();
  queue.current=queue.current.then(async()=>{
   const urls=await Promise.all(files.map(thumb));
   B(old=>{
    const groups=old.map(g=>({...g,images:[...g.images],sources:[...g.sources]}));
    urls.forEach((url,n)=>{
     let i=n===0&&target?target[0]:groups.findIndex(g=>g.images.includes(''));
     if(i<0||!groups[i]){
      i=groups.length;groups.push({name:'用例 '+(i+1),category:'自建用例',images:Array(size).fill(''),sources:Array(size).fill(''),expect:'',pred:{}})
     }
     const g=groups[i],j=n===0&&target?target[1]:g.images.indexOf('');
     if(g.images[j]){g.expect='';g.directionTruth=undefined;g.reason='ok';g.origins=undefined;g.category='自选图片'}
     g.images[j]=url;g.sources[j]=files[n].name
    });return groups
   })
  }).catch(()=>warn('图片读取失败'))
 }
 useEffect(()=>{
  function paste(e){
   const files=Array.from(e.clipboardData?.files||[]).filter(f=>f.type.startsWith('image/'));
   if(files.length){e.preventDefault();e.stopPropagation();append(files,slot)}
  }
  window.addEventListener('paste',paste,true);return()=>window.removeEventListener('paste',paste,true)
 },[slot,busy,size]);
 async function start(){
  W(true);setRunning(true);warn('');stop.current=false;
  try{

   if(root&&await root.requestPermission({mode:'readwrite'})!=='granted')throw Error('需要写入评测历史的权限');
   if(batch.some(c=>c.expect&&c.expect!=='review'&&c.expect!=='offset'&&(!/^[FBLRTD]+$/.test(c.expect)||c.expect.length!==c.images.length)))throw Error('请补全方向标注或选择待复核');
   const stamp=new Date().toISOString().replace(/[:.]/g,'-');
   for(const mode of method==='trio-review'?['small-perspective','large-review','vlocal']:method==='trio'?['small-geometry','large-geometry','vfirst']:method==='both'?['small-geometry','vfirst']:[method]){
   if(stop.current)break;
   const gemma=mode.startsWith('v');
   const folder=root?await dir(root,true):null,file=stamp+'-'+mode+'.json';
   const run={method:mode,title,prompt:gemma?prompt:'',cases:[],total:batch.length};
   for(const c of batch){
    if(stop.current)break;
    setProgress(methods[mode]+' · '+(run.cases.length+1)+' / '+batch.length);
    const r=gemma?await checkedDirections(runGemma,prompt,c.images,mode):await predict(c.images,mode);
    run.cases.push({...firstCase(c),alt:undefined,annotationVersion:2,pred:{[mode]:r}});
    if(folder)await write(folder,file,run);
    else{
     const {cases,...meta}=run;
     const response=await fetch('/oa/history',{method:'POST',headers:{'Content-Type':'application/json','X-PolyImage':'views'},body:JSON.stringify({...meta,file,index:cases.length-1,row:cases.at(-1)})});
     if(!response.ok)throw Error('历史写入未完成，请检查项目目录')
    }
    R({...run,cases:[...run.cases]});
   }
   }
   if(!stop.current)onResults()
  }catch(e){warn(e.message)}finally{W(false);setRunning(false);setProgress('')}
 }
 const pending = c => !c.expect || c.expect === 'review' || c.expect.includes('-') || c.images.includes('');
 const filters = [['all','全部'], [2,'双图'], [3,'三图'], [4,'四图'], ['pending','待复核']];
 const match = (c, key) => key === 'all' || (key === 'pending' ? pending(c) : c.images.length === key);
 const keyword = query.trim().toLowerCase();
 const visible = batch.map((c,i) => ({c,i})).filter(({c}) =>
   match(c,filter) && [c.name,c.category,firstCase(c).orderNote].some(v => v?.toLowerCase().includes(keyword)));
 const total = batch.reduce((sum,c) => sum + c.images.filter(Boolean).length,0);
 const source = slot && batch[slot[0]];
 const canSwap = source && source.images[slot[1]];
 function replace(i,g){edit(batch.map((old,n) => n === i ? g : old))}
 function removeImage(i,j){
   const c = batch[i];
   replace(i,regroup(c,tiles(c).filter((_,n)=>n!==j)));
 }
 function relabel(c,i,j,value){
   const list = tiles(c);
   if (list[0].label === '-') list[0].label = 'F';
   list[j].label = storedLabel(value,list[0].label);
   replace(i,regroup(c,list));
 }
 function changePanel(key){setPanel(panel === key ? '' : key)}
 function undoEdit(){B(undo.at(-1));setUndo(undo.slice(0,-1));choose(null);setMenu(null);setNote('')}
 function renderGroup(c,i){
   const view = firstCase(c);
   const info = [view.category,view.orderNote].filter(Boolean).join(' · ');
   const status = c.reason === 'mixed' ? '混主体' : c.expect === 'review' ? '转人工' :
     c.expect === 'offset' ? '有效偏轴' : pending(c) ? '待复核' : '';
   return <article key={i} className="mv-case" aria-label={c.name}>
     <div className="mv-head">
       <b title={c.name}>{c.name}</b><span className="mv-info" title={info}>{info}</span>
       {status && <span className="mv-status">{status}</span>}
       <button className="mv-subtle" disabled={c.images.length<2} onClick={()=>replace(i,shuffleGroup(c))}>打乱</button>
       <div className="mv-menu">
         <button className="mv-subtle" aria-label={c.name+' 更多操作'} aria-expanded={menu===i}
           onClick={()=>setMenu(menu===i ? null : i)}>•••</button>
         {menu===i && <div className="mv-popover">
           {c.reason!=='mixed' && <label>标注类型
             <select aria-label="标注类型" value={!c.expect?'pending':'normal'}
               onChange={e=>replace(i,{...c,expect:e.target.value==='pending'?'':c.expect||'F'+'-'.repeat(c.images.length-1),reason:e.target.value})}>
               <option value="pending">待复核</option><option value="normal">逐图方向 · 可重复</option>
             </select>
           </label>}
           <button className="mv-danger" onClick={()=>edit(batch.filter((_,n)=>n!==i))}>移除整组</button>
         </div>}
       </div>
     </div>
     <div className="mv-tiles" style={{'--cols':Math.min(c.images.length,4)}}>
       {c.images.map((src,j)=>{
         const selected = slot?.[0]===i && slot[1]===j;
         const label = shownLabel(c,j);
         const caption = c.name+' · 图 '+(j+1)+' · '+codes[label];
         return <div key={j} className="mv-tile">
           <div className="mv-photo">
             <button type="button" aria-label={'第'+(i+1)+'组第'+(j+1)+'张'} aria-pressed={selected}
               title={selected?'取消选择':'选中后可交换、替换或删除'} className="mv-pick"
               onClick={()=>choose(selected ? null : [i,j])}>
               {src ? <img loading="lazy" decoding="async" src={src} alt={caption}/> : '＋ '+(j+1)}
             </button>
             {src && <button className="mv-zoom" aria-label={'放大 '+caption} title="放大查看"
               onClick={()=>Z({src,label:caption})}>
               <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                 <path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4"/>
               </svg>
             </button>}
             {!selected && canSwap && src && <button className="mv-swap"
               onClick={()=>edit(swapTiles(batch,slot,[i,j]))}>交换</button>}
           </div>
           <div className="mv-caption">
             <span>{j+1}</span>
             {j===0 ? <strong title="首图固定为正">正</strong> :
               <select aria-label={c.name+' 图'+(j+1)+'方向'} value={label}
                 onChange={e=>relabel(c,i,j,e.target.value)}>
                 {[...'-FBLR'].map(x=><option key={x} value={x}>{codes[x]}</option>)}
               </select>}
           </div>
           {c.origins?.[j] && c.origins[j]!==c.name && <small>来自 {c.origins[j]}</small>}
         </div>
       })}
     </div>
   </article>
 }
 return <div className="mv">
   {zoom && <dialog ref={el=>{if(el&&!el.open)el.showModal()}} onClose={()=>Z(null)} onClick={()=>Z(null)} aria-label="图片预览">
     <img src={zoom.src} alt={zoom.label}/><div>{zoom.label} · 点击关闭</div>
   </dialog>}
   <fieldset disabled={busy}>
     <div className="mv-line mv-title">
       <input aria-label="四图评测集名称" title="点击修改评测集名称" value={title} onChange={e=>setTitle(e.target.value)}/>
       <span>{batch.length} 组 · {total} 张</span>
       <button disabled={root?.readOnly||!ready||!title.trim()} onClick={saveSet}>{requested.set?'另存为评测集':'保存评测集'}</button>
       <span className="mv-space"/>
       <button aria-expanded={panel==='add'} onClick={()=>changePanel('add')}>＋ 添加样本</button>
       <button aria-expanded={panel==='settings'} onClick={()=>changePanel('settings')}>评测设置</button>
       <button className="mv-primary" onClick={start} disabled={root?.readOnly||!ready||(gemma&&!prompt.trim())}>开始评测 · 全部 {batch.length} 组</button>
     </div>
     <div className="mv-line mv-hint">
       <span>以首图为正，方向可重复。点图片选中，点方向改标注。</span>
       <span>{method==='trio-review'?'Small 透视拟合 + Large 几何复核 + Gemma 图像复核':method==='trio'?'Small + Large + Gemma 4':method==='both'?'Orient Small + Gemma 4':methods[method]} · {gemma?'缩略图将经代理发送至 Lumina':'仅在本机运行'}</span>
     </div>
     <input hidden ref={filesInput} type="file" multiple accept="image/*" onChange={e=>{append(Array.from(e.target.files),slot);e.target.value=''}}/>
     <input hidden ref={folderInput} type="file" multiple webkitdirectory="" onChange={e=>add(e,true)}/>
     {panel==='add' && <div className="mv-panel">
       <div className="mv-line">
         <label>新增每组 <select aria-label="每组张数" value={size} disabled={batch.some(g=>g.images.includes(""))}
           onChange={e=>{choose(null);setSize(+e.target.value)}}>
           {Array.from({length:maxViews},(_,i)=>i+1).map(n=><option key={n}>{n}</option>)}
         </select> 张</label>
         <button onClick={()=>filesInput.current.click()}>{source?'替换选中图片':'添加图片'}</button>
         <button onClick={()=>folderInput.current.click()}>导入目录</button>
         <select value="" aria-label="导入评测样本" disabled={!db?.samples?.length} onChange={e=>{choose(null);reuse(db.samples.filter(x=>x.split===e.target.value&&!batch.some(y=>y.name===x.name)))}}>
           <option value="">导入已有样本</option>
           {Object.entries({test:'验证集',dev:'调试集',extra:'补充样本 · 3'}).map(([id,v])=><option key={id} value={id}>{v}</option>)}
         </select>
       </div>
       也可直接粘贴图片，填满后自动分组。选中图片后粘贴会替换该图。
     </div>}
     {panel==='settings' && <div className="mv-panel">
       <div className="mv-line">
         <select aria-label="评测方案" value={method} onChange={e=>{
           const next=e.target.value;
           if(gemmaProfiles[next])P(gemmaProfiles[next].prompt);
           else if(gemmaProfiles[method] && prompt===gemmaProfiles[method].prompt)P(directionPrompt);
           M(next);
         }}>
           <option value="trio">Small + Large + Gemma 4 · 三模型对测</option>
           <option value="trio-review">Small 透视拟合 + Large 几何复核 + Gemma 图像复核（试验）</option>
           <option value="both">Orient Small 几何判断 + Gemma 英文 JSON</option>
           {Object.keys(methods).map(k=><option key={k} value={k}>{methods[k]}</option>)}
         </select>
         {gemma && <button onClick={()=>P(gemmaProfiles[method]?.prompt??directionPrompt)}>{gemmaProfiles[method]?'恢复模板提示词':'恢复通用提示词'}</button>}
         <span>{!root && '默认保存到本机「四视图朝向评测」。'}在检测页查看历史。</span>
       </div>
       {gemma && <label>Gemma 共用指令<textarea aria-label="Gemma 共用指令" value={prompt} onChange={e=>P(e.target.value)} rows={6}/></label>}
     </div>}
     <div className="mv-tools">
       <div className="mv-line">
         <div className="mv-filters">
           {filters.map(([key,text])=><button key={key} aria-pressed={filter===key}
             onClick={()=>setFilter(key)}>{text} <span>{batch.filter(c=>match(c,key)).length}</span></button>)}
         </div>
         <input type="search" aria-label="搜索用例" placeholder="搜索编号或名称" value={query} onChange={e=>setQuery(e.target.value)}/>
         <span className="mv-space"/>
         {(filter!=='all'||keyword) && <span>仅筛选显示 · {visible.length} 组</span>}
         <button disabled={!undo.length} onClick={undoEdit}>撤销编辑</button>
         <button disabled={!ready} onClick={()=>edit(batch.map(shuffleGroup))}>打乱全部</button>
       </div>
       {slot && <div className="mv-line mv-selection">
         <b>已选 {source?.name||'新增组'} · 图 {slot[1]+1}</b>
         <span>{canSwap?'点另一张的「交换」可跨组换图，粘贴可替换':'粘贴或添加图片填入此格'}</span>
         <span className="mv-space"/>
         {source?.alt && <button onClick={()=>{const list=tiles(source),old=list[slot[1]];list[slot[1]]={origin:source.name,...source.alt};replace(slot[0],{...regroup(source,list),alt:old})}}>与备用机位交换</button>}
         <button onClick={()=>filesInput.current.click()}>{canSwap?'替换图片':'添加图片'}</button>
         {source?.images.length>1 && <button className="mv-danger" onClick={()=>removeImage(...slot)}>删图</button>}
         <button onClick={()=>choose(null)}>取消选择</button>
       </div>}
     </div>
     <div className="mv-cases" ref={results}>
       {visible.map(({c,i})=>renderGroup(c,i))}
       {!keyword && filter==='all' && !busy && <article className="mv-new">
         <button onClick={()=>{choose(null);filesInput.current.click()}}>＋ 新增一组</button>
         <span>粘贴或选择图片，每 {size} 张一组</span>
         <div className="mv-tiles" style={{'--cols':Math.min(size,4)}}>
           {Array.from({length:size},(_,j)=><button key={j} aria-label={'第'+(batch.length+1)+'组第'+(j+1)+'张'}
             aria-pressed={slot?.[0]===batch.length && slot[1]===j} onClick={()=>choose([batch.length,j])}>＋ {j+1}</button>)}
         </div>
       </article>}
     </div>
     {!visible.length && (keyword||filter!=='all') && <div className="mv-empty">没有匹配的用例 <button onClick={resetFilters}>清除筛选</button></div>}
   </fieldset>
   {busy && <div role="status" className="mv-busy">{running ? <button onClick={()=>{stop.current=true}}>本组后停止 {progress}</button> : progress || '正在处理评测集…'}</div>}
   {error && <p role="alert" className="mv-message">{error} <button onClick={()=>warn('')}>关闭</button></p>}
   {note && !error && <p role="status" className="mv-message">{note}</p>}
 </div>
}

export {judge,display,complete,predict,dir,write,thumb};
