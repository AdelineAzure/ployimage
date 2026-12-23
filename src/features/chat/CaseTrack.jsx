import React from 'react';
import {TONE_STYLES} from '../eval/scoreContext';
import {models,recordSource} from './RoundAccuracy';

const names=['Small','Large','Gemma'];
const firstView=v=>!!v.occurrences[0].cols.find(Boolean)?.first;
function versionLabel(v,index){
  const variants=index.byId.get(v.sample.id).filter(x=>firstView(x)===firstView(v));
  return variants.length>1?' · 版本 '+(variants.indexOf(v)+1):'';
}
const tones={green:'good',red:'bad',yellow:'ok'};
const labels={green:'正确',red:'错误',yellow:'存疑'};
const color=item=>TONE_STYLES[tones[item.rating]||'pending'].bg;
function caption(item,record){
  return [item.id,item.category,labels[item.rating]||'未判',recordSource(record),item.verdict].filter(Boolean).join(' · ');
}

export function CaseDots({entries,ids,model,record,tracked,pick,repeatOnly}){
  if(!record)return null;
  return <div className="mc-dots">
    {ids.map(id=>{
      const entry=entries.get(id),item=entry?.items[model];
      if(repeatOnly && entry && !entry.version.counts.some(c=>c.red>=2))return <i key={id} title={id+' · 此版本未重复出错'}/>;
      if(!item)return <i key={id} title={id+' · 未测'} aria-hidden="true"/>;
      const label=caption(item,record);
      return <button key={id} type="button" data-case={id} data-rating={item.rating||'pending'}
        aria-pressed={!!tracked && entry.version===tracked} aria-label={models[model]+' · '+label}
        title={label+' · 点击追踪此用例'} style={{backgroundColor:color(item)}}
        onClick={e=>{e.stopPropagation();pick(entry.version)}}/>;
    })}
  </div>;
}

export function TrackingBar({index,tracked,pick,open,preview,repeatOnly,toggle}){
  const repeatIds=[...new Set(index.repeats.map(v=>v.sample.id))];
  const modes=[true,false].filter(mode=>index.repeats.some(v=>firstView(v)===mode));
  return <>
    <div className="mc-case-tools">
      <span className="mc-key">
        {['green','red','yellow',null].map(r=><span key={r||'pending'}><i style={{backgroundColor:color({rating:r})}}/>{labels[r]||'未判'}</span>)}
        <span><i/>未测</span>
      </span>
      <span>同一位置对应同一编号，点色块追踪</span>
      <label><input type="checkbox" checked={repeatOnly} disabled={!repeatIds.length && !repeatOnly} onChange={toggle}/>
        只看重复出错的用例（{repeatIds.length}）</label>
      <select aria-label="追踪用例" value={tracked?.sample.id||''} onChange={e=>{
        const id=e.target.value;
        pick(index.byId.get(id)?.find(v=>!repeatOnly || index.repeats.includes(v)));
      }}>
        <option value="">选择用例</option>
        {(repeatOnly ? repeatIds : index.ids).map(id=><option key={id} value={id}>{id} · {index.byId.get(id)[0].sample.category||'未分类'}</option>)}
      </select>
    </div>
    {repeatOnly && modes.map((mode,k)=><details key={String(mode)} className="mc-always" open={k===0}>
      <summary>{mode?'首图为正':'旧标注'} · 每次都错 <span>至少两次独立评分</span></summary>
      {names.map((name,m)=>{
        const misses=index.repeats.filter(v=>firstView(v)===mode && v.counts[m].red>=2 && v.counts[m].rated===v.counts[m].red)
          .sort((a,b)=>b.counts[m].red-a.counts[m].red);
        return <div key={name}>
          <strong className={'fd-series-'+m}>{name}</strong>
          {misses.length===0 ? '—' : misses.map(v=><button key={v.sample.id+':'+v.occurrences[0].id}
            title={[v.sample.category,...v.occurrences.map(o=>o.label)].join(' · ')}
            aria-pressed={v===tracked} onClick={()=>pick(v)}>
            {v.sample.id}{versionLabel(v,index)}　{v.counts[m].red}/{v.counts[m].rated}
          </button>)}
        </div>
      })}
    </details>)}
    {tracked && <div className="mc-trace">
      <div className="mc-trace-info">
      <div className="mc-trace-title">
        <strong>{tracked.sample.id}　{tracked.sample.category}</strong>
        <span>{tracked.sample.images.length} 张 · {tracked.sample.expected}</span>
        {index.byId.get(tracked.sample.id).length>1 && <select aria-label="对照条件" value={index.byId.get(tracked.sample.id).indexOf(tracked)}
          onChange={e=>pick(index.byId.get(tracked.sample.id)[Number(e.target.value)])}>
          {index.byId.get(tracked.sample.id).map((v,i)=><option key={i} value={i}>{firstView(v)?'首图为正':'旧标注'}{versionLabel(v,index)} · {v.occurrences.length} 条记录</option>)}
        </select>}
        <button onClick={()=>pick(null)}>关闭追踪</button>
      </div>
      {names.map((name,m)=>{
        const {red,rated}=tracked.counts[m];
        return <div key={name} className="mc-trace-line">
          <strong className={'fd-series-'+m}>{name}</strong>
          <span>{rated?'错 '+red+' / '+rated:'—'}</span>
          <div>{[...tracked.occurrences].reverse().map(({id,cols,label,items})=>{
            const it=items[m],r=cols[m];
            if(!it)return <span key={id}>—</span>;
            const shared=r.reused||r.replay||r.comparisonWith?.length>1 || r.method==='large-direct' && tracked.occurrences.some(o=>o.cols[m]?.method==='large-direct' && o.id!==id);
            return <button key={id} title={label+' · '+caption(it,r)} onClick={()=>open(id,it)}
              style={{borderColor:color(it)}}><i style={{backgroundColor:color(it)}}/>{label}{shared?' *':''}</button>;
          })}</div>
        </div>
      })}
      <small>仅对比图片、顺序和标注一致的轮次。* 表示共用、复用或回放。共用结果只计一次，复用、回放、存疑和未判不计入错次及分母。点轮次查看详情。</small>
      </div>
      <div className="mc-trace-pics" role="group" aria-label={tracked.sample.id+' 输入图片'}>
        {tracked.sample.images.map((src,i)=>{
          const truth=tracked.sample.truth;
          const label=truth?.length===tracked.sample.images.length && /^[FRBLTD-]+$/.test(truth)
            ? ({F:'正',B:'后',L:'左',R:'右',T:'顶',D:'底','-':'未标'})[truth[i]] : '';
          const caption='图 '+(i+1)+(label?' · '+label:'');
          return <button type="button" key={i} onClick={()=>preview(tracked.sample)}
            aria-label={'放大 '+tracked.sample.id+' '+caption} title="放大查看整组">
            <img src={src} alt=""/><span>{caption}</span>
          </button>;
        })}
      </div>
    </div>}
  </>;
}
