// Compare the final directions shown in the UI, after first-view conversion.
// A group may exhibit several different errors, but counts once per pattern.
const patterns = {
  LR:'左右混淆', RL:'左右混淆',
  BF:'把后判成正', FB:'把正判成后',
  LB:'侧面与后面混淆', RB:'侧面与后面混淆',
  BL:'侧面与后面混淆', BR:'侧面与后面混淆',
  LF:'侧面与正面混淆', RF:'侧面与正面混淆',
  FL:'侧面与正面混淆', FR:'侧面与正面混淆'
};

export function errorTypes(item) {
  const {rating,truth,prediction,result}=item;
  if(rating!=='red') return [];
  if(result==='误放') return ['异常组未拦截'];
  if(result==='误拦') return ['有效组被拦截'];
  if(result==='未给方向') return ['未给出方向'];
  if(!truth || !/^[FBLRTD]+$/.test(truth) || prediction?.length!==truth.length)
    return ['其他错例'];
  const found=new Set();
  for(let i=0;i<truth.length;i++){
    if(truth[i]===prediction[i]) continue;
    found.add(patterns[truth[i]+prediction[i]] || '其他方向错误');
  }
  return found.size ? [...found] : ['人工标错'];
}

export function analyzeRound(cols) {
  const issues=[];
  const common=[];
  const names=['Small','Large','Gemma'];
  let rated=0;
  cols.forEach((record,m)=>{
    if(!record) return;
    const counts=new Map();
    record.items.forEach((item,i)=>{
      if(item.rating==='green'||item.rating==='red') rated++;
      if(m===0 && cols.length===3 && cols.every(r=>r?.items[i]?.rating==='red')) common.push(item);
      for(const label of errorTypes(item)){
        if(!counts.has(label)) counts.set(label,[]);
        counts.get(label).push(item);
      }
    });
    for(const [label,items] of counts) issues.push({model:names[m],label,items});
  });
  issues.sort((a,b)=>b.items.length-a.items.length);
  return {issues,common,rated};
}

// One position per case ID. Count repeated misses only within an identical
// ordered set of images, grading key and reference convention.
export function indexCases(rounds){
  const byId=new Map(), byRound=new Map();
  for(const {id,cols,label} of rounds){
    const entries=new Map();
    byRound.set(id,entries);
    const first=cols.find(Boolean);
    first.items.forEach((sample,i)=>{
      const versions=byId.get(sample.id)||[];
      let version=versions.find(v=>v.sample.referenceKey===sample.referenceKey &&
        v.sample.images.length===sample.images.length &&
        v.sample.images.every((src,j)=>src===sample.images[j]));
      if(!version){
        version={sample,occurrences:[],counts:cols.map(()=>({red:0,rated:0,seen:new Set()}))};
        versions.push(version);
        byId.set(sample.id,versions);
      }
      const items=cols.map(rec=>rec?.items[i]);
      version.occurrences.push({id,cols,label,items});
      entries.set(sample.id,{version,items});
      cols.forEach((rec,m)=>{
        const count=version.counts[m];
        if(!rec||rec.replay||rec.reused)return;
        // The Dec 23 absolute-direction backfill cached per image sequence
        // across batch files. Those identical inputs represent one inference.
        const key=rec.method==='large-direct' && rec.source==='supplement' &&
          rec.id.startsWith('2026-12-23T06-02-') ? 'large-direct-20261223' : rec.id;
        if(count.seen.has(key))return;
        count.seen.add(key);
        const rating=items[m]?.rating;
        if(rating==='red')count.red++;
        if(rating==='green'||rating==='red')count.rated++;
      });
    });
  }
  const ids=[...byId.keys()].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  const repeats=[...byId.values()].flat().filter(v=>v.counts.some(c=>c.red>=2));
  const severity=v=>v.counts.reduce((sum,c)=>sum+c.red,0);
  repeats.sort((a,b)=>severity(b)-severity(a)||a.sample.id.localeCompare(b.sample.id));
  return {ids,byId,byRound,repeats};
}
