import React, {useState, useRef, useEffect} from 'react';
import {CaseDots,TrackingBar} from './CaseTrack';
import {analyzeRound,indexCases} from '../../services/viewAnalysis';
import {ChatItemGroup} from './ChatMessageCard';
import {recordSource, RoundAccuracy, anchor, columns, models, fullRound, roundAccuracy} from './RoundAccuracy';


function gemmaRule(r) {
  if (r.method==='vjoint') return '首图为正，追踪同一面转向';
  if (r.method==='vlandmark') return '先找正面特征，再按前端位置判左右';
  if (r.method==='vpair') return '先配对相反视角，再核对左右与重复面';
  if (r.method==='vlocal') return (r.replay?'旧回答':'逐图判断')+' + 轮廓和局部位移复核';
  if (r.numbered) return '图片编号，按编号输出';
  if (r.prompt?.startsWith('Classify the facing direction')) return '英文逐图判断，统一换算';
  if (r.prompt?.startsWith('Label each image independently')) return '英文逐图判断，允许重复';
  if (r.prompt?.startsWith('按输入顺序，逐张判断')) return '按主展示面判断';
  if (r.prompt?.startsWith('你会收到按顺序')) return '逐图判断，再检查四面';
  if (r.prompt?.startsWith('你是四视图质检员')) return '先查主体，再判方向';
  if (r.prompt?.startsWith('任务：四张图')) return '判断能否组成四面';
  if (r.prompt?.startsWith('请判断四张图片')) return '检查主体，逐图选方向';
  if (r.prompt?.startsWith('请按输入顺序判断四张图')) return '检查主体、重复及偏轴';
  return r.shortTitle.replace(/^(旧版|Gemma) · /,'');
}
function logic(row) {
  const [small,large,gemma]=columns(row);
  if(gemma?.source==='prompt-test')return '仅改 Gemma 提示词 · '+gemmaRule(gemma)+'。与原英文提示词对比，未用图像复核。';
  const bothGeometry=small?.method==='small-geometry' && large?.method==='large-geometry';
  return [anchor(row).first ? '首图为正' : '旧标注',
    bothGeometry ? 'Small、Large 低置信时用几何判断' : [
      small?.shortTitle.replace(' · ',' '),
      large?.method==='large-review'?'Large 复核角度间隔与纹理':large?.shortTitle.replace(' · ',' ')
    ].filter(Boolean).join('，'),
    gemma && 'Gemma '+gemmaRule(gemma)].filter(Boolean).join(' · ');
}
function runName(row) {
  const r=anchor(row);
  return r.title?.split(' · ')[0] || new Date(r.createdAt).toLocaleString();
}

export function useRoundSelection(rows) {
  const [pick,setPick]=useState(null);
  const [mode,setMode]=useState('complete');
  const complete=rows.filter(fullRound);
  const historic=rows.filter(row=>anchor(row).id<='2026-12-22T10-16-14-107Z-vfirst.json');
  const original=row=>historic.length===18 && historic.includes(row) ? historic.length-historic.indexOf(row) : null;
  const partial=rows.filter(r=>!fullRound(r));
  const scope=!complete.length ? 'partial' : !partial.length ? 'complete' : mode;
  const displayed=scope==='partial'?partial:complete;
  const current=displayed.find(row=>anchor(row).id===pick) || displayed[0];
  const select=(row,jump=false)=>{
    setPick(anchor(row).id);
    if(jump) requestAnimationFrame(()=>document.getElementById('fd-run-'+anchor(row).id)?.scrollIntoView({block:'start'}));
  };
  const switchMode=value=>{setPick(null);setMode(value)};
  const number=row=>fullRound(row)?'第 '+(complete.length-complete.indexOf(row))+' 轮':'单测 / 未完成';
  return {complete,partial,scope,displayed,current,select,switchMode,number,original};
}

export function Trend({view}) {
  if(!view.complete.length) return null;
  return <RoundAccuracy rows={view.complete} current={view.scope==='complete'?anchor(view.current).id:null}
    onSelect={row=>{if(view.scope!=='complete')view.switchMode('complete');view.select(row,true)}}/>;
}

function changes(record){
  if(!(record?.compareTo || record?.baselineFile) || !record.items.every(it=>it.baseline && it.truth && it.prediction))return null;
  const fixed=[],lost=[],miss=[];
  for(const it of record.items){
    const before=it.baseline===it.truth, after=it.prediction===it.truth;
    if(!before && after)fixed.push(it);
    if(!after)(before?lost:miss).push(it);
  }
  return {fixed,lost,miss};
}

function AnalysisCell({row,openCase}) {
  const checks=[changes(row[1]),changes(row[2])];
  if(checks[1] && !checks[0]){
    const {fixed,lost,miss}=checks[1];
    return <td className="mc-analysis">
      <span>Gemma 改对 {fixed.length} 组 · 新错 {lost.length} 组</span>
      <button type="button" onClick={e=>{e.stopPropagation();openCase(row,lost[0]||miss[0]||fixed[0]||row[2].items[0])}}>
        <small>仍错 {miss.length} 组 · 查看对比 ↗</small>
      </button>
    </td>;
  }
  if(checks.every(Boolean))return <td className="mc-analysis">
    {checks.map(({fixed,lost,miss},i)=><button type="button" key={i} onClick={e=>{
      e.stopPropagation();openCase(row,lost[0]||miss[0]||fixed[0]||row[i+1].items[0]);
    }}>{i?'Gemma':'Large'} 改对 {fixed.length} · 新错 {lost.length} · 仍错 {miss.length} ↗</button>)}
  </td>;
  const delta=changes(row[0]);
  if(delta)return <td className="mc-analysis">
    <span>Small 改对 {delta.fixed.length} 组 · 新错 {delta.lost.length} 组</span>
    <button type="button" onClick={e=>{e.stopPropagation();openCase(row,delta.lost[0]||delta.miss[0]||delta.fixed[0]||row[0].items[0])}}>
      <small>仍错 {delta.miss.length} 组 · {delta.lost[0]?.id||delta.miss[0]?.id||'查看对比'} ↗</small>
    </button>
  </td>;
  const {issues,common,rated}=analyzeRound(columns(row));
  const top=issues[0];
  const ties=top && issues.filter(i=>i.label===top.label && i.items.length===top.items.length);
  const label=top && ties.map(i=>i.model).join('、')+(ties.length>1?' 各':'');
  const example=top?.items[0];
  return <td className="mc-analysis">
    {top ? <><button type="button" title={'查看 '+example.id+' 的结果'} onClick={e=>{
      e.stopPropagation();openCase(row,example);
    }}>
      <span>{label} · {top.label} {top.items.length} 组</span>
    </button>
    <button type="button" onClick={e=>{e.stopPropagation();openCase(row,common[0]||example)}}>
      <small>{common.length ? '三者都错 '+common.length+' 组' : '查看错例'} · {common[0]?.id||example.id}{common.length>1?' 等':''} ↗</small>
    </button></> : rated ? '已评分的组均正确' : '暂无有效评分'}
  </td>;
}

function Insights({pair,records,openCase}) {
  const {common,issues}=analyzeRound(records);
  function examples(items){
    return items.map(sample=>{
      const row=pair.find(r=>anchor(r).items.some(x=>x.id===sample.id));
      return <button type="button" key={sample.id} onClick={()=>openCase(row,sample)}>
        {sample.id} {sample.category?.split(' · ')[0]} ↗
      </button>
    });
  }
  const rows=[
    ['双图',x=>x.images.length===2],
    ['三图',x=>x.images.length===3],
    ['四图',x=>x.images.length===4],
    ['偏轴四图',x=>x.images.length===4 && x.axis],
    ['标注有重复方向',x=>x.truth && new Set(x.truth).size<x.truth.length]
  ];
  const focus=[['Small','侧面与后面混淆','优先检查偏轴和遮挡下的转动关系。只有两三张图时，不强制补成四个方向。'],
    ['Large','把后判成正','检查背面特征。预测方向重复时，用局部特征核对是否真是同一侧，保留真实重复视角。'],
    ['Gemma','左右混淆','以首图为参照，加入左右互换的成对样例。用几何结果复核旋转方向。']];
  return <details className="mc-insights">
    <summary>易错场景与优化建议 <span>45 组中，三个模型都判错 {common.length} 组</span></summary>
    <div className="mc-findings">
      <div>
        <div className="mc-slice" role="table" aria-label="45 组分场景正确率">
          <div role="row"><span role="columnheader">整组正确率</span>{['Small','Large','Gemma'].map((name,i)=>
            <span key={name} role="columnheader" className={'fd-series-'+i}>{name}</span>)}</div>
          {rows.map(([label,test])=><div key={label} role="row">
            <span role="rowheader">{label}</span>
            {records.map((r,i)=><span role="cell" key={i}>{roundAccuracy({items:r.items.filter(test)})}</span>)}
          </div>)}
        </div>
        <small>后两行与前面分组有重叠。双图、三图样本少，需新增独立样本验证。</small>
      </div>
      <div className="mc-advice">
        {!!common.length && <div><strong>共同错例</strong> {examples(common)}</div>}
        <div><strong>双图与偏轴</strong>　双图建议补一张侧视图。斜拍时结合轮廓和特征点位移，证据不足就保留原顺序，请用户确认。</div>
        {focus.map(([model,label,tip])=>{
          const issue=issues.find(x=>x.model===model && x.label===label);
          if(!issue) return null;
          return <div key={model}><strong>{model} 有 {issue.items.length} 组{label}</strong>　{tip} {examples(issue.items.slice(0,1))}</div>
        })}
        <small>每种错法每组只计一次，同组可有多种错法。建议尚未在独立数据上验证。</small>
      </div>
    </div>
  </details>;
}

function Summary({rows,openCase}) {
  // Combined offline comparison uses only the two disjoint, identically configured batches.
  const ids=['2026-12-22T09-52-33-485Z-vfirst.json','2026-12-22T10-16-14-107Z-vfirst.json'];
  const pair=ids.map(id=>rows.find(row=>anchor(row).id===id));
  if(pair.some((row,i)=>!row || anchor(row).items.length!==[29,16][i]))return null;
  if(new Set(pair.flatMap(row=>anchor(row).items.map(x=>x.id))).size!==45)return null;
  const promptTest=rows.find(row=>row[2]?.source==='prompt-test' && row[2].items.length===45);
  const checked=rows.find(([s,l,g])=>s.source==='reference' && s.items.length===45 &&
    l?.method==='large-review' && g?.source==='gemma-local');
  const revised=rows.find(([s,l,g])=>s.method==='small-perspective' && s.baselineFile && s.items.length===45 &&
    [l,g].every(r=>r?.replay && r.source==='regrade'));
  const trial=promptTest || checked || revised || rows.find(row=>row[1]?.reuseFiles && row[0].compareTo.join('|')===ids.join('|'));
  const records=trial?columns(trial):models.map((_,i)=>({items:pair.flatMap(row=>columns(row)[i].items)}));
  return <><div className="mc-summary">
    <span><b>{promptTest?'45 组 · '+runName(promptTest):checked?'45 组 · Large 与 Gemma 复核':revised?'45 组 · Small 透视拟合':trial?'45 组 · Small 几何复核':'45 组合计'}</b>　{promptTest?'Small、Large 复用 · Gemma 纯提示词实测':checked?'Small 复用 · Gemma 旧回答本机复核':revised?'Large、Gemma 按新标注重评':trial?'Large、Gemma 复用原结果':'原 29 组 + 新增 16 组'}</span>
    {models.map((name,i)=><span key={name} className={'fd-series-'+i}>{name}　<b>{roundAccuracy(records[i])}</b></span>)}
  </div>
  <Insights pair={trial?[trial]:pair} records={records} openCase={openCase}/>
  </>;
}

export function MultiComparison({view,rate}) {
  const {complete,partial,displayed,current,select,scope,number,switchMode,original}=view;
  const [wrong,setWrong]=useState(false);
  const [preview,setPreview]=useState(null);
  const table=useRef(null);
  const [tracking,setTracking]=useState(null);
  const [repeatOnly,setRepeatOnly]=useState(false);
  const index=React.useMemo(()=>indexCases(displayed.map((row,i)=>({
    id:anchor(row).id,cols:columns(row),label:scope==='complete'?'第 '+(displayed.length-i)+' 轮':'记录 '+(displayed.length-i)
  }))),[displayed,scope]);
  const tracked=index.byRound.get(tracking?.round)?.get(tracking?.id)?.version;
  function pick(version){
    setTracking(version ? {round:version.occurrences[0].id,id:version.sample.id} : null);
    if(version)requestAnimationFrame(()=>document.querySelector('.mc-trace')?.scrollIntoView({block:'nearest'}));
  }
  const shownIds=repeatOnly ? index.ids.filter(id=>index.repeats.some(v=>v.sample.id===id)) : index.ids;
  const openTrace=(id,sample)=>openCase(displayed.find(r=>anchor(r).id===id),sample);
  const [target,setTarget]=useState(null);
  function openCase(row,sample){
    const mode=fullRound(row)?'complete':'partial';
    if(scope!==mode)switchMode(mode);
    select(row);
    setWrong(false);
    setTarget({round:anchor(row).id,id:sample.id});
  }
  const selected=current && anchor(current).id;
  useEffect(()=>{
    const el=table.current?.querySelector('tr[aria-selected=true]');
    if(el && (el.offsetTop < table.current.scrollTop + table.current.querySelector('thead').offsetHeight ||
      el.offsetTop + el.offsetHeight > table.current.scrollTop + table.current.clientHeight)) {
      table.current.scrollTop=el.offsetTop-table.current.clientHeight/2;
    }
    setWrong(false);
  },[selected]);
  useEffect(()=>{setTracking(null);setRepeatOnly(false)},[scope]);
  useEffect(()=>{
    if(!target)return;
    if(target.round!==selected){setTarget(null);return}
    const el=document.getElementById('mc-focused-case');
    el?.scrollIntoView({block:'center'});
    el?.querySelector('button')?.focus({preventScroll:true});
  },[target,selected]);
  if(!current) return <p>暂无多视图评测记录。</p>;
  const active=anchor(current);
  const cols=columns(current);
  const delta=changes(cols[0]);
  const items=active.items.map((sample,i)=>({sample,items:cols.map(r=>r?.items[i])}))
    .filter(group=>!wrong || group.items.some(item=>item?.rating==='red'));
  return <div className="mc">
    <Summary rows={complete} openCase={openCase}/>
    <div className="mc-toolbar">
      <button aria-pressed={scope==='complete'} disabled={!complete.length} onClick={()=>switchMode('complete')}>三模型对测 · {complete.length}</button>
      <button aria-pressed={scope==='partial'} disabled={!partial.length} onClick={()=>switchMode('partial')}>单测与未完成 · {partial.length}</button>
      <span>仅完整对测连续编号。虚线两侧的样本或标注不同，分数不宜直接比较。</span>
    </div>
    <TrackingBar index={index} tracked={tracked} pick={pick} open={openTrace} preview={setPreview}
      repeatOnly={repeatOnly} toggle={()=>{setRepeatOnly(v=>!v);setTracking(null)}}/>
    {repeatOnly && <small>色块只显示同一模型在相同条件下至少两次独立判错的用例，分数仍按整轮计算。</small>}
    <div className="mc-scroll mc-scores" ref={table}>
      <table aria-label="多视图每轮评分">
        <thead><tr><th>轮次 / 样本</th>{models.map((m,i)=><th key={m} className={'fd-series-'+i}>{m}</th>)}<th>判断逻辑（纯文本）</th><th>结果分析</th></tr></thead>
        <tbody>{displayed.map(row=>{
          const r=anchor(row);
          return <tr key={r.id} aria-selected={r.id===selected} onClick={()=>select(row)}>
            <th><button onClick={e=>{e.stopPropagation();select(row,true)}}>{number(row)} · {r.items.length} 组</button>
              <small>{runName(row)}{original(row)?' · 原 #'+original(row):''}</small></th>
            {columns(row).map((record,i)=><td key={i}>
              <b className={'fd-series-'+i}>{roundAccuracy(record)}</b>
              <CaseDots repeatOnly={repeatOnly} ids={shownIds} record={record} model={i} entries={index.byRound.get(r.id)} tracked={tracked} pick={pick}/>
              <small>{recordSource(record)}{record?.total>record?.items.length?' · '+record.items.length+'/'+record.total+' 组':''}</small>
            </td>)}
            <td className="mc-logic">{logic(row)}</td>
            <AnalysisCell row={row} openCase={openCase}/>
          </tr>
        })}</tbody>
      </table>
    </div>
    <div id={'fd-run-'+selected} className="mc-detail" key={selected}>
      <div className="mc-toolbar">
        <strong>{number(current)} · {runName(current)} · {active.items.length} 组</strong>
        <span>{new Date(active.createdAt).toLocaleString()}　{active.first?'首图为正':'旧标注 · 按当时的方向与异常规则判分'}</span>
        <label><input type="checkbox" checked={wrong} onChange={e=>setWrong(e.target.checked)}/> 仅看有错误的组</label>
      </div>
      {delta && <div className="mc-toolbar">
        <strong>{cols[0].baselineFile?'对比上轮 Small · 均按新标注计分':'Small 原始预测对比'}</strong>
        {Object.entries({'改对':delta.fixed,'新错':delta.lost,'仍错':delta.miss}).map(([kind,list])=>
          <React.Fragment key={kind}><span>{kind} {list.length} 组</span>
            {list.map(it=><button key={it.id} onClick={()=>openCase(current,it)}>{it.id} ↗</button>)}
          </React.Fragment>)}
        <span>同一批样本用于调参，需独立验证</span>
      </div>}
      {cols.slice(1).map((r,i)=>{
        const diff=changes(r);
        if(!diff)return null;
        return <details className="mc-instructions" key={r.id}>
          <summary>{models[i+1]} · 改对 {diff.fixed.length} 组 · 新错 {diff.lost.length} 组 · 仍错 {diff.miss.length} 组　展开逐组对比</summary>
          <div className="mc-toolbar">
            {Object.entries({'改对':diff.fixed,'新错':diff.lost,'仍错':diff.miss}).map(([kind,list])=>list.length>0 &&
              <React.Fragment key={kind}><strong>{kind}</strong>
                {list.map(it=><button key={it.id} onClick={()=>openCase(current,it)}>{it.id} ↗</button>)}
              </React.Fragment>)}
          </div>
          <p>{r.source==='prompt-test'?'对比原英文提示词，同一批样本用于调试，需独立验证。':'同一批样本用于调参，需独立验证。'}{r.source==='gemma-local'?'旧回答仅在本机复核，耗时只含复核。':''}</p>
        </details>
      })}
      <details key={selected} className="mc-instructions">
        <summary>{logic(current)}　·　展开指令和来源</summary>
        {cols.map((r,i)=>r && <div key={r.id}>
          <b className={'fd-series-'+i}>{models[i]} · {recordSource(r)} · {r.parts?r.parts.map(p=>new Date(p.createdAt).toLocaleString()).join(' / '):new Date(r.createdAt).toLocaleString()}</b>
          <div>{r.title}　{r.method}</div>
          <p>{r.prompt || '原记录未保存指令'}</p>
          {r.comparisonWith?.length>1 && <p>相同图片、顺序与标注共用这份 Large 结果，涉及 {r.comparisonWith.length} 轮。修改标记会同步到引用该记录的轮次。</p>}
          {r.replayFiles && <p>{r.source==='gemma-local'?'保留原回答，本机按图复核。耗时仅含复核。':r.source==='reference'?'沿用原预测，未重跑。':'沿用原预测，仅更新评分依据。'}来源文件 {r.replayFiles.join('、')}</p>}
          {r.baselineFile && <p>新旧预测均按本轮标注对比。对照文件 {r.baselineFile}</p>}
          {r.reuseFiles && <p>沿用 {r.parts.map(p=>p.title).join('、')} 的结果，标记与来源同步。</p>}
          {r.source==='prompt-reference' && <p>复用同图同序的对照结果。来源文件 {r.id}</p>}
          {r.reused && !r.reuseFiles && r.source!=='prompt-reference' && <p>原第 14 轮 Small 的标记与本次复用同步。</p>}
        </div>)}
      </details>
      <div className="mc-scroll">
        <table className="mc-results" aria-label="逐组模型对比">
          <thead><tr><th>输入 / 参考方向</th>{models.map((name,i)=><th key={name}>
            <b className={'fd-series-'+i}>{name}　{roundAccuracy(cols[i])}</b>
          </th>)}</tr></thead>
          <tbody>{items.map(({sample,items},index)=><tr key={sample.id+index} id={target?.round===selected && target.id===sample.id?"mc-focused-case":undefined}>
            <th><div className="mc-pics">{sample.images.map((src,j)=><button key={j} onClick={()=>setPreview(sample)} aria-label={'放大 '+sample.id+' 图'+(j+1)}><img loading="lazy" alt="" src={src}/></button>)}</div>
              <span>{sample.id} · {sample.expected}</span>
            </th>
            {items.map((it,i)=><td key={i}>{it?<>{it.baseline && <small>原预测 {[...it.baseline].map(c=>({F:'正',B:'后',L:'左',R:'右'})[c]).join(' · ')}</small>}<ChatItemGroup compact recordId={cols[i].id} item={it} onRateItem={rate}/></>:<span>未运行</span>}</td>)}
          </tr>)}</tbody>
        </table>
        {!items.length && <p>该轮没有标为错误的组。</p>}
      </div>
    </div>
    {preview && <dialog ref={el=>{if(el&&!el.open)el.showModal()}} onClose={()=>setPreview(null)} onClick={()=>setPreview(null)}>
      <div>{preview.images.map((src,j)=><img src={src} key={j} alt={'图 '+(j+1)}/>)}</div>
      {preview.id} · {preview.expected}　点击关闭
    </dialog>}
  </div>
}
