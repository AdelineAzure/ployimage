import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nContext,translateUiText} from '../../i18n';
import {selectedRoot} from '../../services/multiFolder.mjs';
import {DetectionHistory,useMultiHistory} from '../chat/FourDetect';
import {MultiComparison,Trend,useRoundSelection} from '../chat/MultiComparison';
import {firstCase,codes} from '../../views.mjs';

function Report({root}){
 const {db,runs,rows,complete,msg}=useMultiHistory(root,true);
 const view=useRoundSelection(rows);
 const [tab,select]=useState('看板');
 const [preview,show]=useState(null);
 if(!db||!runs)return <p>{msg||'正在从文件夹读取标注、图片与历史记录…'}</p>;
 return <div className="four-detect mc-board">
   <div className="folder-nav">{['评测集','看板','检测历史'].map(name=>
     <button key={name} aria-pressed={tab===name} onClick={()=>select(name)}>{name}</button>)}
     <span>{root.name}　·　{complete.length} 轮完整对测　·　{db.samples.length} 组样本</span>
   </div>
   {msg && <p role="alert">{msg}　请检查是否完整解压。</p>}
   {tab==='看板' && <>
     {complete.length>0 && <details className="mc-chart">
       <summary>每轮正确率折线图 · {complete.length} 轮</summary><Trend view={view}/>
     </details>}
     <MultiComparison view={view}/>
   </>}
   {tab==='检测历史' && <DetectionHistory rows={rows} complete={complete}/>}
   {tab==='评测集' && <>
     <p>按上传顺序展示，方向以第一张为正。点图片查看整组。</p>
     <div className="folder-grid">{db.samples.map(firstCase).map(c=>
       <button key={c.name} onClick={()=>show(c)}><b>{c.name}　{c.category}</b>
         <div>{c.images.map((src,i)=><span key={i}><img src={src} alt={'图 '+(i+1)}/>{codes[c.expect[i]]||'—'}</span>)}</div>
       </button>)}</div>
     {preview && <dialog ref={d=>{if(d&&!d.open)d.showModal()}} onClose={()=>show(null)} onClick={()=>show(null)}>
       {preview.images.map((src,i)=><img key={i} src={src} alt={'图 '+(i+1)}/>)}<p>{preview.name}　按 Esc 或点图关闭</p>
     </dialog>}
   </>}
 </div>;
}
function Viewer(){
 const [state,set]=useState({});
 return <main>
   <header><strong>PolyImage　 /　多视图评测</strong><span>只读 · 仅在本机查看</span>
     <label>选择历史文件夹<input type="file" hidden webkitdirectory="" multiple onChange={e=>{
       if(!e.target.files.length)return;
       try{const root=selectedRoot(e.target.files);set(old=>({root,version:(old.version||0)+1}))}catch(err){set({error:err.message})}
       e.target.value='';
     }}/></label>
   </header>
   {state.error && <p role="alert">{state.error}</p>}
   {state.root?<Report root={state.root} key={state.version}/>:
     <section className="folder-start"><h1>打开多视图历史</h1><p>先解压资料包，再选择包含 <b>eval</b> 的文件夹。</p>
       <p>浏览器可能显示「上传」提示。此页面只读取本机文件，不发起网络请求。</p>
     </section>}
 </main>;
}
createRoot(document.getElementById('root')).render(
 <I18nContext.Provider value={{uiLanguage:'zh',t:(key,params)=>translateUiText('zh',key,params)}}><Viewer/></I18nContext.Provider>
);
