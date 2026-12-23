import React, {useEffect, useRef, useState} from 'react';

// Pair only matching ordered images and grading references. Backtests link to
// specific history files, never to whichever run has a similar title or size.
const benchmarkPairs = {
  '2026-12-21T19-07-25-000Z-v2.json': '2026-12-21T19-05-41-000Z-small-plus.json',
  '2026-12-21T19-06-53-000Z-v1.json': '2026-12-21T19-05-37-000Z-small.json',
};
const reuseSmall = {
  '2026-12-22T09-44-22-645Z-vfirst.json':'2026-12-22T09-35-16-053Z-small-plus.json',
  '2026-12-22T09-45-31-732Z-vfirst.json':'2026-12-22T09-35-16-053Z-small-plus.json'
};
export const models = ['Orient Small','Orient Large','Gemma 4'];
export const column = record => record.method.startsWith('v') ? 2 : record.method.startsWith('large') ? 1 : 0;
export const columns = row => models.map((_,m)=>row.find(r=>column(r)===m));
export const anchor = row => row.find(r=>r.compareTo?.length) || row.find(r=>column(r)===2) || row[0];
export const fullRound = row => row.length===3 && row.every(r=>r.items.length>0 && (!r.total || r.items.length===r.total));

export function recordSource(record) {
  if (!record) return '未运行';
  if (record.reuseFiles) return '复用 '+record.parts.map(p=>p.items.length).join(' + ')+' 组';
  if (record.source==='prompt-reference') return '复用历史实测';
  if (record.source==='prompt-test') return '纯提示词 · 实测';
  if (record.reused) return '复用原第 14 轮';
  if (record.replay && record.source==='regrade') return '旧预测 · 按新标注重评';
  if (record.source==='reference') return '复用 Small 实测';
  if (record.source==='gemma-local') return '旧回答 · 本机复核';
  if (record.source==='large-review') return '本机实测';
  if (record.replay) return '历史回放';
  const shared=record.comparisonWith?.length>1?' · 多轮共用':'';
  if (record.source==='offline') return '离线实测'+shared;
  if (record.source==='supplement') return '本机补测'+shared;
  return '实测';
}

function sameInputs(a, b) {
  return a.items.length === b.items.length &&
    a.items.every((item, i) => {
      const other = b.items[i];
      return item.id === other.id && item.referenceKey === other.referenceKey &&
        item.images.length === other.images.length &&
        item.images.every((src, j) => src === other.images[j]);
    });
}

export function compareRows(records) {
  const rows = [], extras = [];
  const byId = new Map(records.map(r=>[r.id,r]));
  for (const record of [...records].sort((a,b)=>b.createdAt-a.createdAt)) {
    if (record.comparisonWith?.length) { extras.push(record); continue; }
    const row = rows.find(group => !group.some(r=>column(r)===column(record)) &&
      group.some(r=>r.id.slice(0,24)===record.id.slice(0,24) ||
        benchmarkPairs[r.id]===record.id || benchmarkPairs[record.id]===r.id) &&
      sameInputs(group[0],record));
    if (row) row.push(record);
    else rows.push([record]);
  }
  for (const row of rows) {
    const primary = anchor(row);
    // Reuse only explicitly linked Orient runs with identical inputs and labels.
    if (row.length===1 && column(primary)===2 && Array.isArray(primary.referenceFiles)) {
      const refs=primary.referenceFiles.map(id=>byId.get(id));
      if(refs.length===2 && refs.every((ref,i)=>ref && column(ref)===i && sameInputs(primary,ref))){
        row.push(...refs.map(ref=>({...ref,reused:true,source:'prompt-reference',
          baselineFile:undefined,items:ref.items.map(it=>({...it,baseline:undefined}))})));
      }
    }
    const prior = byId.get(reuseSmall[primary.id]);
    if (prior && !columns(row)[0] && sameInputs(primary,prior)) {
      row.push({...prior, reused:true});
    }
    if (!columns(row)[1]) {
      const large = extras.find(r=>column(r)===1 && r.comparisonWith.includes(primary.id) && sameInputs(primary,r));
      if (large) row.push(large);
    }
    row.sort((a,b)=>column(a)-column(b));
  }
  for (const extra of extras) if (!rows.some(row=>row.includes(extra))) rows.push([extra]);
  // A Small-only trial can reference disjoint historical batches. Keep
  // their ids for ratings and exclude references from independent counts.
  for(const row of rows){
    const trial=row[0];
    if(row.length!==1 || trial.method!=='small-geometry-plus' || !Array.isArray(trial.compareTo) || !trial.compareTo.length)continue;
    const batches=trial.compareTo.map(id=>rows.find(r=>anchor(r).id===id));
    if(batches.some(r=>!r || !fullRound(r) || r.some(c=>c.reused || c.replay)))continue;
    if(new Set(trial.items.map(x=>x.id)).size!==trial.items.length)continue;
    if(!batches.every(r=>r[0].method==='small-geometry') || !sameInputs(trial,{items:batches.flatMap(r=>r[0].items)}))continue;
    const refs=[1,2].map(m=>{
      const parts=batches.map(r=>r[m]);
      if(!parts.every(p=>p.method===parts[0].method && p.prompt===parts[0].prompt && p.numbered===parts[0].numbered))return null;
      const items=parts.flatMap(p=>p.items);
      const reuseFiles=Object.fromEntries(parts.flatMap(p=>p.items.map(it=>[it.id,p.id])));
      return {...parts[0],id:trial.id+'-ref-'+m,inputFile:trial.id,parts,items,reuseFiles,total:items.length,
        reused:true,comparisonWith:undefined,title:trial.title,createdAt:trial.createdAt};
    });
    if(refs.every(Boolean))row.push(...refs);
  }
  return rows;
}

function score(record) {
  if (!record) return {value: null, text: '—'};
  let green = 0, rated = 0;
  for (const {rating} of record.items) {
    if (rating === 'green') green++;
    if (rating === 'green' || rating === 'red') rated++;
  }
  if (!rated) return {value: null, text: '暂无评分'};
  const value = 100 * green / rated;
  return {value, text: value.toFixed(1) + '% (' + green + '/' + rated + ')'};
}

export function roundAccuracy(record) {
  return score(record).text;
}


const ticks = [100, 75, 50, 25, 0];

function chartRounds(rows) {
  // The history cards stay newest first. The chart reads left to right.
  return [...rows].reverse().map((row, i, ordered) => {
    const run = anchor(row);
    const date = new Date(run.createdAt).toLocaleString();
    const label = '第 ' + (i + 1) + ' 轮 · ' + (run.title?.split(' · ')[0] || date) + ' · ' + run.items.length + ' 组';
    const scores = columns(row).map(record => {
      const {value, text} = score(record);
      return {value, text: (record?.reused ? '复用 ' : record?.comparisonWith?.length>1 ? '共用 ' : record?.replay ? '回放 ' : record?.source==='supplement' ? '补测 ' : record?.source==='offline' ? '离线 ' : '') + text};
    });
    return {
      id: 'fd-run-' + run.id, row, label, scores,
      title: [date, ...row.map(r => r.templateTitle || r.title)].join('\n'),
      changed: i > 0 && !sameInputs(anchor(ordered[i - 1]),run),
    };
  });
}

export function RoundAccuracy({rows, onSelect, current}) {
  const [selected, select] = useState(null);
  const scroll = useRef(null);
  useEffect(()=>select(current ? 'fd-run-'+current : null),[current]);
  useEffect(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    // Keep the active round in view on initial load and after a resize.
    const reveal = () => {
      const buttons = [...viewport.querySelectorAll('button')];
      const button = buttons.find(el=>el.dataset.run===current) || buttons.at(-1);
      if (!button) return;
      viewport.scrollLeft = button.offsetLeft + (button.offsetWidth - viewport.clientWidth) / 2;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(viewport);
    reveal();
    return () => observer.disconnect();
  }, [rows.length,current]);

  if (!rows.length) return null;
  const rounds = chartRounds(rows);
  const active = rounds.find(round => round.id === selected) || rounds.at(-1);
  const x = i => (i + 0.5) * 100 / rounds.length + '%';
  return <div className="fd-rounds" role="group" aria-label="每轮正确率">
    <div className="fd-rounds-caption">
      <strong>每轮正确率</strong>
      <span>按组计分，存疑和未判不计入</span>
    </div>
    <div className="fd-chart">
      <div className="fd-readout">
        <strong title={active.title}>{active.label}</strong>
        {models.map((name, m) => <span key={name} className={'fd-series-' + m}>
          {name} <b>{active.scores[m].text}</b>
        </span>)}
      </div>
      <div className="fd-plot">
        <div className="fd-axis" aria-hidden="true">
          {ticks.map(t => <span key={t}>{t}%</span>)}
          <span>轮次</span>
        </div>
        <div className="fd-rounds-scroll" ref={scroll}>
          <div className="fd-track" onMouseLeave={()=>select(current ? 'fd-run-'+current : null)} style={{minWidth: rounds.length * 30}}>
            <svg width="100%" height="100%" aria-hidden="true">
              {ticks.map(t => <line key={t} x2="100%" y1={t + '%'} y2={t + '%'} stroke="#ffffff1c"/>)}
              {models.map((name, m) => <g key={name} className={'fd-series-' + m} stroke="currentColor" strokeWidth="2">
                {rounds.map(({id, scores, changed}, i) => {
                  const from = rounds[i - 1]?.scores[m].value;
                  const to = scores[m].value;
                  if (from == null || to == null) return null;
                  return <line key={id} x1={x(i - 1)} x2={x(i)} y1={100 - from + '%'} y2={100 - to + '%'}
                    strokeDasharray={changed ? '4 3' : undefined} opacity={changed ? 0.7 : 1}/>;
                })}
                {rounds.map(({id, scores}, i) => scores[m].value != null &&
                  <circle key={id} cx={x(i)} cy={100 - scores[m].value + '%'} r={[6,4,2.6][m]}
                    fill={m===2 ? 'currentColor' : '#191a1e'} strokeWidth={m===2 ? 0 : 1.8}/>)}
              </g>)}
            </svg>
            {rounds.map(({id, label, title, scores}, i) => (
              <button type="button" key={id} data-run={id.slice(7)} title={title} aria-current={id === active.id}
                aria-label={[label, ...scores.map((s, m) => models[m] + ' ' + s.text), '查看历史'].join('，')}
                onMouseEnter={() => select(id)} onFocus={() => select(id)}
                onClick={() => {
                  select(id);
                  if (onSelect) onSelect(rounds[i].row);
                  else document.getElementById(id)?.scrollIntoView({block:'start'});
                }}>
                <span>{i + 1}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="fd-chart-note">
        <span>虚线表示样本、顺序或标注变化</span><span>点轮次看历史</span>
      </div>
    </div>
  </div>;
}
