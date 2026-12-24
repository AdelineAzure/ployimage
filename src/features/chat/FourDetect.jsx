import {folderReader,folderMetadata,mapLimited} from '../../services/multiFolder.mjs';
import {prompt as directionPrompt, gemmaProfiles, profileTitles, loadBenchmark, firstCase, codes as directionCodes, englishCodes} from '../../views.mjs';
import {MAX_DETECT_IMAGES_PER_BATCH as maxViews} from '../../config/appConfig';
import React,{useState,useEffect,useMemo} from 'react';
import {S} from '../../styles/appStyles';
import {TokenPromptInput} from '../workspace/promptControls';
import {useUndoRedoText} from '../../hooks/useUndoRedoText';
import {ChatMessageCard} from './ChatMessageCard';
import {DetectionControls} from './DetectionControls';
import {judge,display,complete,predict,checkedDirections,dir,write,thumb} from '../eval/MultiView';
import {anchor,compareRows,fullRound,recordSource,RoundAccuracy} from './RoundAccuracy';
import './fourDetect.css';

const models=[
 {id:'small',name:'Orient Anything Small',shortName:'Orient Small',vision:true,platform:'本机'},
 {id:'large',name:'Orient Anything Large',shortName:'Orient Large',vision:true,platform:'本机'},
 {id:'gemma',name:'Gemma 4 26B-A4B',shortName:'Gemma4 26B',vision:true,platform:'Lumina'},
];
const titles={'large-geometry':'Large · 几何判断','large-review':'Large · 几何复核（试验）',vfirst:'Gemma · 英文方向 JSON',vlocal:'Gemma · 图像复核（试验）',...profileTitles,'small-geometry':'Small · 几何判断','small-geometry-plus':'Small · 几何复核（试验）','small-perspective':'Small · 透视拟合（试验）',small:'Small · 单次','small-plus':'Small · 冲突复判'};
const legacy={'large-direct':"Large · 逐图方向",vjson:"旧版 · 主展示面 JSON",vshort:'旧版 · 两图与三图',vzh:'旧版 · 中文',vzh4:'旧版 · 四面',v1:'旧版 · 逐图判断',v2:'旧版 · 主体检查'};
const known=id=>Object.hasOwn(titles,id)||Object.hasOwn(legacy,id);
const rules={'large-review':'首图为正。用 Large 自身特征比较轮廓和位移。遇到重复方向或多个排列接近时，参考角度间隔、纹理与底座透视，允许重复。改判组建议复核。','small-perspective':'本机 Small 几何复核后，四图排列分差小且仍有歧义时，尝试匹配矩形底座的透视轮廓。结合单图角度和局部特征位移判断转向，允许方向重复。证据不足时保留复核前的结果，改判仍需确认。','small-geometry-plus':'本机 Small 试验版。首图为正。低置信或方向重复时，用轮廓、局部特征、转动和遮挡关系复核 2 至 4 张不同图片。保留真实重复视角，改判组标为建议复核并照常计分。','large-direct':'V1 Large 按主展示面逐图预测，汇总四个角度区间的分数。沿用旧标注，不做首图换算。','large-geometry':'本机 Orient Anything V1 Large。以首图为正，单图最高方向分数低于 0.60 时，对 2 至 4 张不同图片进行轮廓和局部特征比较。复核组照常计分。','small-geometry':'本机 Orient Small，无需提示词。先逐图判断朝向。2 至 4 张时，若角度不明确，比较轮廓和局部特征的位置变化。第一张固定为 Front。标有「建议复核」的结果仍按实际输出评分。',small:'本机逐图判断最近方向，无需提示词。','small-plus':'本机判断方向。2 至 4 张时尝试一一匹配，冲突时复判。其他张数按图独立判断。'};
const desc={duplicate:'视角重复',mixed:'主体不一致',missing:'缺少正面',angle:'斜拍或非标准视角'};
function corrected(db,x){
 const fix=db.corrections?.[x.name];
 if(x.annotationVersion>=2)return x;
 if(fix&&JSON.stringify(x.sources)===JSON.stringify(fix.sources)&&(!x.annotationVersion||['review','offset','RTLD','TD','TDL'].includes(x.expect)))return {...x,...fix}
 const ref=db.cases.find(c=>c.name===x.name&&x.split===c.split);
 return !x.annotationVersion&&ref&&x.sources?.join('|')===ref.sources?.join('|')?{...x,expect:ref.expect,reason:ref.reason}:x
}
function expected(c){if(c.orderNote)return c.orderNote+' · '+display({labels:c.expect});if(c.reason==='mixed'&&c.origins)return '混主体 · '+c.origins.join(' / ');return c.expect==='offset'?'有效 · 偏轴多视图':c.expect==='review'?'需确认 · '+(desc[c.reason]||'异常组'):/^[FBLRTD]+$/.test(c.expect)?display({labels:c.expect}):'未标注'}
export function assess(c,r){
 const result=judge(c,r),pass=complete(r?.labels||'');
 if(r?.parseFailed)return {rating:null,result:'格式错误',explanation:r.error};
 if(c.reason==='mixed'&&r?.Directions){
  const truth=c.directionTruth||({c04:'FBRL',c07:'FBRL',c17:'FBLR',c18:'FBRL',c19:'FBLR',c23:'RBRL'})[c.name];
  if((c.reference==='first'&&!c.directionTruth)||!truth||truth.includes('-'))return {rating:null,result:'待复核',explanation:'混主体，缺少逐图参考标注。'};
  return r.labels===truth?{rating:'yellow',result:'方向正确',explanation:'输入混合主体，逐图方向正确。'}:{rating:'red',result:'错排',explanation:'输入混合主体，方向与标注不符。'};
 }
 if(c.reason==='mixed'&&c.reference==='first'&&!c.directionTruth)return {rating:null,result:'待复核',explanation:'缺少参考方向'};
 if(c.reason==='mixed'&&!r?.error){
  const truth=c.directionTruth||({c04:'FBRL',c07:'FBRL',c17:'FBLR',c18:'FBRL',c19:'FBLR',c23:'RBRL'})[c.name]
  if(r.reason==='MIX')return {rating:'green',result:'拦截',explanation:'识别出主体不同'}
  if(truth&&r.labels===truth)return {rating:'yellow',result:'方向正确',explanation:'方向正确，未指出混主体'}
  return {rating:'red',result:'误放',explanation:'未识别混主体'}
 }
 if(c.reason==='axis'&&r?.reason==='OFFSET')return {rating:'red',result:'未给方向',explanation:'仅识别偏轴，未给出逐图方向'}
 if(result==='全对'&&!pass)return {rating:'green',result,explanation:'逐张方向正确，包含重复视角。'}

 if(c.expect==='offset')return {rating:result==='全对'?'green':result==='待确认'?'yellow':'red',result,explanation:'有效偏轴多视图。只核对是否识别偏轴，不计入精确排序。'};
 if(c.expect==='RTLD'&&result!=='全对')return {rating:'red',result,explanation:'有效多视图，按鞋头朝右、顶面、鞋头朝左、底面核对。'};
 const explain={
  全对:'各图方向按输入顺序全部匹配标注。',
  误放:(desc[c.reason]||'这组需要确认')+'，但输出刚好凑齐一组方向，会被错误放行。',
  拦截:(desc[c.reason]||'预期转人工')+'，输出未形成互补视角，正确转人工。'+(r?.reason&&r.reason!==({mixed:'MIX',missing:'MISSING',angle:'ANGLE'})[c.reason]?'归因与标注不同。':''),
  误拦:'标注为有效视角，模型却给出重复方向或要求确认。',
  错排:'图 '+[...(r?.labels||'')].map((x,i)=>x===c.expect?.[i]?'':i+1).filter(Boolean).join('、')+' 与标注不符。',
  失败:'返回格式无法判读，不能计为成功拦截。',
  可排:'方向齐全，缺少标注，无法判定正误。',
  待确认:'方向不全，缺少标注，无法判定正误。'
 };
 let action=pass?'先核对主体，再决定是否排序':'保留原序，手动确认';
 if(r?.strategy)action=r.review?'方向证据较弱，建议复核':'请核对主体和排序';
 else if(r?.angles&&pass){
  const dev=r.angles.map((a,i)=>Math.abs((a-90*'FLBR'.indexOf((r.originalLabels||r.labels)[i])+540)%360-180));
  if(Math.max(...dev)>=22.5)action='最大偏差 '+Math.max(...dev)+'°，建议手调';
 }
 if(c.expect==='review')action='建议保留原序并检查输入';
 return {result,explanation:explain[result]+' '+action+'。',rating:({全对:'green',拦截:'green',误放:'red',错排:'red',误拦:'red',失败:'yellow'})[result]||null}
}
export function resultItem(c,key,r){
 const {result,explanation,rating}=assess(c,r);
 const rawText=r.strategy?JSON.stringify(r):r.angles?JSON.stringify({angles:r.angles,raw:r.raw,labels:r.originalLabels||r.labels,retry:r.retry}):r.modelOutputText??r.outputText??(r.error?'旧记录未保存返回原文':r.reason||r.labels);
 const meaning=r.error?'格式异常':({MIX:'主体不同',MISSING:'缺少视图',ANGLE:'角度不符',CHECK:'无法判断'})[r.reason]||display(r);
 const outputText=(['vfirst','vjson','vlocal'].includes(key)||!!gemmaProfiles[key])?rawText:r.angles?rawText:(key.startsWith('vzh')||key==='vshort')?[rawText,r.error?'格式异常 · 需确认':!r.reason&&r.labels?.includes('U')?'存在待确认项':''].filter(Boolean).join('\n'):meaning+(rawText&&rawText!==meaning?'\n'+rawText:'');
 const structured=(key==='small-perspective'||key==='small-geometry-plus'||key==='small-geometry'||key==='large-geometry'||key==='large-review'||key==='vlocal')&&r.labels?{Directions:[...r.labels].map(x=>englishCodes[x])}:(key==='vfirst'||gemmaProfiles[key])&&r.Directions?{Directions:r.Directions}:r.angles&&/^[FBLR]+$/.test(r.labels)?{Directions:[...r.labels].map(x=>directionCodes[x])}:undefined;
 return {id:c.name,multi:true,review:r.review,
   truth:c.reason==='mixed'?c.directionTruth:c.expect,prediction:r.labels,baseline:r.baselineLabels,result,category:c.category,axis:c.reason==='axis',
   structured,parseFailed:r.parseFailed,viewHint:expected(c)+(r.review?" · 建议复核":"")+(r.parseFailed?' · '+r.error:result==='错排'?' · 第'+[...r.labels].map((x,i)=>x===(c.directionTruth||c.expect)?.[i]?null:i+1).filter(Boolean).join('、')+'张不同':''),status:'done',ms:r.ms,rating,verdict:result+' · '+display(r),explanation,outputText,
 outputLabel:r.correction==='perspective'?'底座透视拟合 · 估计转角 '+r.relativeYaw.map(x=>x+'°').join(' / '):r.correction?'几何复核 · '+({motion:'局部位移',spacing:'角度间隔',consensus:'轮廓与纹理一致',orbit:'轮廓与局部位移',base:'底座透视',rotation:'转动与位移',detail:'正背局部差异',cycle:'四面顺序',layout:'对面特征布局',repeat:'重复视角',occlusion:'颜色遮挡'}[r.correction]||r.correction):r.strategy?'首图为正 · '+({orbit:'轮廓与特征匹配',pair:'双图比较',sector:'逐图方向'}[r.strategy]||r.strategy):(['vfirst','vjson','vlocal'].includes(key)||!!gemmaProfiles[key])?(r.error||(key!=='vjson'?'Directions · 首图为正，原文保留换算前的模型输出':'Directions · 按原图顺序')):r.angles?'Orient 方向 · 查看原文可核对角度及首轮方向':r.outputText?'中文释义与模型返回':'历史解析值 · 未保存原文'}
}
async function loadImages(c){
 return Promise.all(c.images.map(async src=>{
  if(src.startsWith('data:image/jpeg;base64,'))return src;
  if(!/^\/oa\/cases\/c\d{2}\/[1-4]\.jpg$/.test(src))throw Error('图片路径无效');
  const res=await fetch(src);if(!res.ok)throw Error('图片加载失败');
  const blob=await res.blob();return new Promise((resolve,reject)=>{const rd=new FileReader();rd.onload=()=>resolve(rd.result);rd.onerror=reject;rd.readAsDataURL(blob)})
 }))
}
// Detection and evaluation share data and ratings, with separate presentations.
export function useMultiHistory(root,readOnly=false,withSamples=true){
 const read=useMemo(()=>root && folderReader(root),[root]);
 const [db,D]=useState(null),[files,H]=useState(null),[msg,E]=useState('');
 const [runs,setRuns]=useState(null);
 const [progress,setProgress]=useState(0);
 const loadingText=files?.length?'正在读取多视图记录 '+progress+' / '+files.length:'读取多视图记录…';
 const [marks,setMarks]=useState(()=>{
  if(readOnly)return {};
  try{return JSON.parse(localStorage.getItem('poly.four.ratings')||'{}')}catch{return {}}
 });
 function rate(file,id,color){
  const link=rows.flat().find(r=>r.id===file && r.reuseFiles);
  if(link)file=link.reuseFiles[id];
  const next={...marks,[file+'/'+id]:color};
  setMarks(next);localStorage.setItem('poly.four.ratings',JSON.stringify(next))
 }
 useEffect(()=>{
  if(!files)return;
  let live=true;
  let count=0;
  setProgress(0);
  mapLimited(files,root?3:1,async file=>{
    if(!live)return;
    try{
     const rec=root?await read(file):await (await fetch('/oa/history/'+encodeURIComponent(file))).json();
     if(rec.cases?.length&&known(rec.method))return {...rec,file};
    }catch{if(live)E('无法读取 '+file+'，请检查文件是否完整。')}
    finally{if(live)setProgress(++count)}
  }).then(loaded=>{if(live)setRuns(loaded.filter(Boolean))});
  return()=>{live=false}
 },[files,root,read]);
 useEffect(()=>{
  let ok=true;
  D(null);E('');
  if(!root && !['5198','5173'].includes(location.port)){
    E('请先连接包含 eval 的历史文件夹。');
    return;
  }
  (root&&!withSamples?folderMetadata(root):loadBenchmark(root)).then(d=>{if(ok)D(d)}).catch(()=>{
    if(ok){D({cases:[],samples:[]});E('未读到固定样本，按历史记录内的标注显示。')}
  });
  return()=>{ok=false};
 },[root,withSamples]);
 useEffect(()=>{let ok=true;H(null);setRuns(null);(async()=>{try{
  let names=[];
  if(root){for await(const [n,h] of (await dir(root)).entries())if(h.kind==='file'&&n.endsWith('.json'))names.push(n)}
  else if(['5198','5173'].includes(location.port))names=await (await fetch('/oa/history')).json();
  if(ok)H(names.sort().reverse())
 }catch(e){if(ok){H([]);if(e.name!=='NotFoundError')E('历史读取失败')}}})();return()=>{ok=false}},[root]);
 const records=useMemo(()=>!db||!runs ? [] : runs.map(run=>{
  const id=run.method,g=id.startsWith('v'),file=run.file;
  const items=run.cases.filter(x=>x.pred?.[id]).map(x=>{
   const truth=corrected(db,x),item=resultItem(truth,id,x.pred[id]),k=file+'/'+x.name;
   return {...item,images:x.images,referenceKey:JSON.stringify([truth.expect,truth.reason,truth.directionTruth,truth.reference]),expected:expected(truth),rating:k in marks?marks[k]:item.rating}
  });
  const kind=g?2:id.startsWith('large')?1:0;
  const shortTitle=legacy[id]||(g && run.prompt!==(gemmaProfiles[id]?.prompt??directionPrompt)?'Gemma · 自定义指令':titles[id]);
  return {id:file,title:run.title,replay:run.replay,multi:true,method:id,model:models[kind].name,shortTitle,
    numbered:!!(run.imagePrefix||run.cases[0]?.numbered),total:run.total,first:run.cases.every(x=>x.reference==='first'),referenceFiles:run.referenceFiles,baselineFile:run.baselineFile,replayFiles:run.replayFiles,compareTo:run.compareTo,comparisonWith:run.comparisonWith,source:run.source,
    templateTitle:shortTitle+' · '+run.title,createdAt:run.measuredAt||Date.parse(file.slice(0,24).replace(/T(..)-(..)-(..)-/,'T$1:$2:$3.')),items,prompt:g?run.prompt:rules[id]}
 }),[db,runs,marks]);
 const rows=useMemo(()=>compareRows(records),[records]);
 const complete=useMemo(()=>rows.filter(fullRound),[rows]);
 return {db,runs,setRuns,records,rows,complete,msg,E,rate:readOnly?undefined:rate,read,loadingText};
}

// Keep each scroll target mounted so clicking an early round skips intervening cards.
function HistoryRow({id,columns,children}){
 const ref=React.useRef(null);
 const [visible,show]=useState(()=>typeof IntersectionObserver==='undefined');
 useEffect(()=>{
  if(visible)return;
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting))show(true);
  },{rootMargin:'420px 0px'});
  observer.observe(ref.current);
  return()=>observer.disconnect();
 },[visible]);
 return <div ref={ref} id={id} className={columns>1?'fd-compare':undefined}
   style={{'--fd-columns':columns,minHeight:visible?undefined:420}}>
   {visible?children:null}
 </div>;
}

export function DetectionHistory({rows,complete,rate,loadRun}){
 return <div className="fd-history">
  {rows.map(row=>{
   const run=anchor(row);
   const index=complete.indexOf(row);
   const seq=index>=0 ? complete.length-index : row.length===1?'单测':'未完成';
   return <HistoryRow id={'fd-run-'+run.id} key={run.id} columns={row.length}>
    {row.map(rec=>{
     const origin=recordSource(rec);
     const method=rec.shortTitle?.replace(/^(Small|Large|Gemma) · /,'');
     const templateTitle=[method,origin==='实测'?null:origin,run.title?.split(' · ')[0]].filter(Boolean).join(' · ');
     return <ChatMessageCard key={rec.id} record={{...rec,paired:row.length>1,seq,templateTitle}}
       onRateItem={rate} onReuse={loadRun}/>;
    })}
   </HistoryRow>
  })}
 </div>
}

export function FourDetect({runGemma,root}){
 const [largeMode,setLargeMode]=useState('large-geometry'),[gemmaMode,setGemmaMode]=useState('vfirst');
 const [set,A]=useState('extra'),[key,K]=useState('c25'),[chosen,C]=useState(['small','large','gemma']),[small,F]=useState('small-geometry'),[busy,W]=useState(false),[user,U]=useState(null),[prev,R]=useState(null);
 const {db,runs,setRuns,records,rows,complete,msg,E,rate,read,loadingText}=useMultiHistory(root,!!root?.readOnly);
 const prompt=useUndoRedoText(directionPrompt);
 if(!root && !['5198','5173'].includes(location.port))return <p style={{fontSize:13,color:'#a1a1aa'}}>连接后可查看各轮正确率、原图和三模型输出。无需配置 API。</p>;
 if(!db)return <p role="status">{msg||loadingText}</p>;
 const hasSplit=db.samples.some(x=>x.split===set);
 const cases=set==='upload'?[user]:set==='history'?prev.cases.map(x=>corrected(db,x)):db.samples.filter(c=>!hasSplit||c.split===set).map(({viewOrder,...c})=>({...c,images:c.images||viewOrder.map(i=>'/oa/cases/'+c.name+'/'+i+'.jpg')}));

 if(!cases?.length)return <div className="four-detect"><p>{msg||(!runs?loadingText:rows.length?'此文件夹没有固定样本，可查看已有历史。':'没有多视图记录。请连接包含 eval 的历史文件夹。')}</p>
  {runs && <DetectionHistory rows={rows} complete={complete} rate={rate}/>}</div>;
 const c=firstCase(cases.find(x=>x.name===key)||cases[0]);
 const ids=chosen.map(id=>id==='small'?small:id==='large'?largeMode:gemmaMode);
 const templates=Object.keys(titles).map(id=>({id,title:titles[id],body:id.startsWith('v')?(gemmaProfiles[id]?.prompt??directionPrompt):rules[id]}));
 const empty=()=>({total:0,green:0,red:0,yellow:0,pending:0});
 const all=empty(),byId=Object.fromEntries(Object.keys({...titles,...legacy}).map(id=>[id,empty()]));
 for(const rec of records)if(!rec.replay)for(const it of rec.items)for(const a of [all,byId[rec.method]]){a.total++;a[it.rating||'pending']++}
 for(const stat of Object.values(byId))stat.total=stat.green+stat.red;
 function select(id){
  const kind=id.startsWith('v')?'gemma':id.startsWith('large')?'large':'small';
  if(kind==='gemma'){setGemmaMode(id);prompt.resetText(gemmaProfiles[id]?.prompt??directionPrompt)}else if(kind==='large')setLargeMode(id);else F(id);
  if(!chosen.includes(kind))C([...chosen,kind]);
 }
 function changeSet(id){A(id);K('');E('')}
 async function loadRun(file){
  const link=rows.flat().find(r=>r.id===file && r.reuseFiles);
  if(link)file=link.inputFile;
  if(!file)return;
  try{
   const rec=root?{...await read(file)}:await (await fetch('/oa/history/'+encodeURIComponent(file))).json();
   if(!rec.cases?.length||!known(rec.method))throw Error('未找到有效结果');
   if(link)Object.assign(rec,{method:link.method,prompt:link.prompt});
   R({...rec,file});A('history');K('');E('');
   const g=rec.method.startsWith('v');const large=rec.method.startsWith('large');C([g?'gemma':large?'large':'small']);
   if(large)setLargeMode(rec.method==='large-review'?'large-review':'large-geometry');
   if(g){setGemmaMode(legacy[rec.method]?'vfirst':rec.method);prompt.resetText(legacy[rec.method]?directionPrompt:rec.prompt);if(legacy[rec.method])E('已复用原图，首图固定为正。')}else if(!large)F(rec.method);else if(rec.method==='large-direct')E('旧标注图片已复用，新检测以首图为正。');
   document.querySelector('.four-detect')?.scrollIntoView({block:'start'})
  }catch(e){E(e.message)}
 }
 async function upload(e){
  const input=Array.from(e.target.files);e.target.value='';
  if(!input.length)return; if(input.length>maxViews){E('单组最多 '+maxViews+' 张');return}
  try{U({name:'新用例',images:await Promise.all(input.map(thumb)),sources:input.map(f=>f.name),category:'自选图片',expect:'',pred:{}});changeSet('upload')}catch{E('图片读取失败')}
 }
 async function run(){
  W(true);E('');
  try{
   if(root&&await root.requestPermission({mode:'readwrite'})!=='granted')throw Error('无法写入历史文件夹');
   const images=await loadImages(c);
   const stamp=new Date().toISOString().replace(/[:.]/g,"-");
   for(const id of ids){
    const g=id.startsWith('v'),text=g?prompt.value:'';
    const numbered=g && set==='history' && !!(prev.imagePrefix||prev.cases[0]?.numbered) && text===prev.prompt;
    const r=g?await checkedDirections(runGemma,text,images,id,numbered):await predict(images,id);
    const item={...c,annotationVersion:2,images,numbered,pred:{[id]:r}};
    const file=stamp+'-'+id+'.json';
    const meta={method:id,prompt:text,title:'多视图检测 · '+c.name,total:1};
    if(root)await write(await dir(root,true),file,{...meta,cases:[item]});
    else{
     const res=await fetch('/oa/history',{method:'POST',headers:{'Content-Type':'application/json','X-PolyImage':'views'},body:JSON.stringify({...meta,file,index:0,row:item})});
     if(!res.ok)throw Error('本次结果未保存');
    }
    setRuns(list=>[{...meta,cases:[item],file},...(list||[])]);
   }
   E('本组已保存到四视图历史。')
  }catch(e){E(e.message)}finally{W(false)}
 }
 const hasGemma=chosen.includes('gemma');
 const selectedPrompt=gemmaProfiles[gemmaMode]?.prompt??directionPrompt;
 return <div className="four-detect">
 <fieldset disabled={busy}>
 <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) min(25%,180px)",gap:16}}><div><div style={S.promptHead}><label style={S.label}>检测指令 · {hasGemma?'Gemma 4 26B-A4B':'Orient Anything'}</label>
 {hasGemma&&<button style={S.turnActionBtn} onClick={()=>prompt.resetText(selectedPrompt||'')}>{gemmaProfiles[gemmaMode]?'恢复模板提示词':'恢复通用提示词'}</button>}</div>
 {hasGemma?<TokenPromptInput value={prompt.value} onChange={v=>prompt.setText(v)} onKeyDown={prompt.handleKeyDown} rows={4} placeholder="检测指令…"/>:<p style={S.turnPromptCard}>{ids.map(id=>rules[id]).join(' ')}</p>}
 </div><div>图片（{c.images.length} 张）<div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:4,maxHeight:180,overflowY:'auto'}}>{c.images.map((src,i)=><img key={i} src={src} title={c.sources?.[i]} style={{width:'100%',height:54,objectFit:'contain'}}/>)}</div></div></div>
 <p>{hasGemma&&prompt.value!==selectedPrompt?'提示词已修改，以下历史结果仍对应原指令。':'首图固定为正，其余方向相对首图判断，允许重复。'} {hasGemma&&chosen.length>1&&' · Orient 仅输入图片，不使用提示词。'}</p>
 <DetectionControls DETECT_MODELS={models} selectedDetectModels={chosen} setSelectedDetectModels={C} normalizeSelectedDetectModels={v=>v} chatImages={[]} getDetectModel={id=>models.find(x=>x.id===id)} detectOverview={{all}} detectTemplates={templates} detectTemplateStats={byId} activeDetectTemplateId={hasGemma?gemmaMode:ids[0]} selectDetectTemplate={select} hasAccess={()=>true} hint="按实际记录统计，回放与重复引用不累加" footer={'模板百分比为历史错误率。当前方案为 '+ids.map(id=>titles[id]).join(' ＋ ')+'。切换模板不影响历史记录。'} readOnly={busy}>
  <RoundAccuracy rows={complete}/>
 </DetectionControls>
 <div className="fd-line">
  {['extra','test','dev','hard','new'].filter(id=>db.samples.some(c=>c.split===id)).map(id=><button key={id} style={{...S.turnActionBtn,...(set===id?S.templateItemActive:{})}} onClick={()=>changeSet(id)}>{({extra:'补充样本',test:'验证集',dev:'调试集',hard:'困难样本',new:'新增样本'})[id]}</button>)}
  <select aria-label="检测用例" value={c.name} onChange={e=>{K(e.target.value);E('')}}>{cases.map(x=><option key={x.name} value={x.name}>{x.name} · {firstCase(x).category}</option>)}</select>
  <label style={{...S.turnActionBtn,cursor:'pointer'}}>＋ 上传图片（最多 {maxViews} 张）<input hidden type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={upload}/></label>
 <strong>{c.name} · {c.category}</strong><span>预期　{expected(c)}</span>
 <button style={{...S.genBtn,padding:'8px 14px',marginLeft:'auto'}} disabled={root?.readOnly||busy||!runs||!ids.length||(hasGemma&&!prompt.value.trim())} onClick={run}>{busy?'检测中…':'检测当前 '+c.images.length+' 张'}</button></div>
 <p>{hasGemma?'点击检测将通过当前代理发送本组缩略图和检测指令至 Lumina。':'仅在本机运行。'} {msg}</p>
 </fieldset>
 {runs ? <DetectionHistory rows={rows} complete={complete} rate={rate} loadRun={loadRun}/> : <p role="status">{loadingText}</p>}
 </div>
}
