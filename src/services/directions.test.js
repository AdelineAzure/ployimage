import {compareRows,roundAccuracy,RoundAccuracy,fullRound} from '../features/chat/RoundAccuracy';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {describe,it,expect,vi,afterEach} from 'vitest';
import {prompt, sampleFromSet, firstCase, relativeLabels, storedLabel, relativeOrient, viewRequest, parseDirections, classifyDirections} from '../views.mjs';
import {callChatCompletion} from './appCore';
import {parseOutputJson} from '../features/chat/JsonFields';
import {assess, resultItem, DetectionHistory} from '../features/chat/FourDetect';

describe('shared multiview JSON',()=>{
 afterEach(()=>vi.unstubAllGlobals());
 it.each([1,2,3,4,5,50])('uses a single prompt with %i ordered inputs',n=>{
  const images=Array.from({length:n},(_,i)=>'image-'+i);
  const request=viewRequest(images);
  const content=request.messages[0].content;
  expect(content[0]).toEqual({type:'text',text:prompt});
  expect(content.slice(1).map(x=>x.image_url.url)).toEqual(images);
  expect(request.response_format.json_schema.schema.properties.Directions).toMatchObject({minItems:n,maxItems:n});
  expect(parseDirections(JSON.stringify({Directions:images.map((_,i)=>i?'左':'正')}),n).labels).toBe('F'+'L'.repeat(n-1));
 });
 it('sends schema only when requested and returns the unmodified JSON text',async()=>{
  const output=JSON.stringify({Directions:['正','左','后','右']});
  const fetch=vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:output}}]}),{headers:{'Content-Type':'application/json'}}));
  vi.stubGlobal('fetch',fetch);
  const req=viewRequest(['1','2','3','4']);
  const opts={apiKey:'test-token',apiPlatform:'lumina',model:'gemma4-26b-a4b'};
  const res=await callChatCompletion('https://local.invalid',{...opts,...req});
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject(req);
  expect(res).toBe(output);
  await callChatCompletion('https://local.invalid',opts);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).not.toHaveProperty('response_format');
 });
 it('keeps duplicates, scores by index and renders the original data',async()=>{
   const ans={Directions:['正','正','右','正']};
   const r=await classifyDirections(async()=>JSON.stringify(ans),prompt,['1','2','3','4']);
   expect(r.labels).toBe('FFRF');
   const c={name:'demo',expect:'FFRF',reason:'ok'};
   const card=resultItem(c,'vfirst',r);
   expect(card.rating).toBe('green');
   expect(parseOutputJson(card.outputText)).toEqual(ans);
   expect(assess({...c,expect:'RBRR'},r).rating).toBe('red');
   expect(assess({...c,reason:'mixed',directionTruth:'FFRF'},r).rating).toBe('yellow');
 });
 it.each(['偏轴多视图','正，左','{"Directions":["正","背"]}','{"Directions":["正"]}','{"Directions":["正","右"],"status":"ok"}','{"Directions":["左","顶"]}','{"Directions":"左右"}','{"Directions":[0,1]}'])('separates malformed output from wrong direction %s',out=>{
  const r=parseDirections(out,2);
  expect(r.parseFailed).toBe(true);
  expect(assess({expect:'FR'},r).rating).toBeNull();
 });
});

it('requires first front, allowing repeats and rotations',()=>{
 expect(parseDirections('{"Directions":["右","正"]}',2).Directions).toEqual(['正','左']);
 expect(parseDirections('{"Directions":["正"]}',1).labels).toBe('F');
 for(const seq of ['FRBL','RLFB','BRLF','LRBR','RRBR','RL','LF','B']){
  const anchored=relativeLabels(seq);
  expect(anchored[0]).toBe('F');
  expect(relativeLabels(anchored)).toBe(anchored);
  expect([...anchored].map(x=>storedLabel(x,seq[0])).join('')).toBe(seq);
 }
 expect(firstCase({expect:'RFLB'}).expect).toBe('FLBR');
 expect(firstCase({expect:'BRLF'}).expect).toBe('FLRB');
 expect(relativeOrient({labels:'RRBR'}).labels).toBe('FFRF');
 expect(relativeOrient({labels:'UUUU'}).labels).toBe('UUUU');
});

it('shows first-relative directions and keeps the model response for inspection',()=>{
 const raw='{"Directions":["右","正","左","后"]}';
 const r=parseDirections(raw,4);
 const card=resultItem(firstCase({name:'shoe',expect:'RFLB'}),'vfirst',r);
 expect(card.structured).toEqual({Directions:['正','左','后','右']});
 expect(card.outputText).toBe(raw);
 expect(JSON.parse(r.outputText)).toEqual(card.structured);
 expect(card.rating).toBe('green');
});

it('syncs fixed samples with the set without changing the original benchmark or upload order',()=>{
 const original={name:'x',split:'test',sources:['a','b','c','d'],expect:'RFLB',pred:{previous:true}};
 const group={...original,sources:['b','a','c','d'],expect:'FRLB'};
 const sample=sampleFromSet(original,group);
 expect(sample.viewOrder).toEqual([2,1,3,4]);
 expect(sample.sources).toEqual(group.sources);
 expect(sample.expect).toBe('FRLB');
 expect(sample.pred).toEqual({});
 expect(original.sources).toEqual(['a','b','c','d']);
 expect(original.pred.previous).toBe(true);
 for(const bad of [undefined,{...group,sources:['b','b','c','d']},{...group,sources:['b','a','c','z']}]){
  expect(sampleFromSet(original,bad).viewOrder).toEqual([1,2,3,4]);
 }
 expect(firstCase(original).sources).toEqual(original.sources);
});
it('separates front-first, shuffled and non-frontal inputs without changing scoring',()=>{
 for(const [expectation,orderNote,relative] of [['FRLB','','FRLB'],['BRLF','乱序 · 首图朝后','FLRB'],['RLBF','乱序 · 首图朝右','FBRL'],['RRBR','原图无正面','FFRF']]){
  const c=firstCase({expect:expectation});
  expect(c.orderNote).toBe(orderNote);
  expect(c.expect).toBe(relative);
  expect(firstCase(c)).toEqual(c);
  expect(resultItem(c,'vfirst',{labels:relative}).rating).toBe('green');
 }
});

it('uses English schema for new calls and preserves Chinese prompt replay',()=>{
 const schema = (p)=>viewRequest(['x','y'],p).response_format.json_schema.schema.properties.Directions.items.enum;
 expect(schema(prompt)).toEqual(['Front','Back','Left','Right']);
 expect(schema('方向只允许正、后、左、右')).toEqual(['正','后','左','右']);
 const raw='{"Directions":["Back","Right","Left","Front"]}';
 const output=parseDirections(raw,4);
 expect(output.Directions).toEqual(['Front','Left','Right','Back']);
 expect(output.modelOutputText).toBe(raw);
 expect(parseDirections('{"Directions":["正","Back"]}',2).parseFailed).toBe(true);
 expect(parseDirections('{"Directions":["Front","Left"]}',3).parseFailed).toBe(true);
});
it('shows relative geometry and keeps review separate from correct/wrong',()=>{
 const r={reference:'first',raw:'BLFR',labels:'FLRB',angles:[180,90,0,270],strategy:'orbit',review:true};
 const item=resultItem({name:'sample',expect:'FLRB'},'small-geometry',r);
 expect(item.structured).toEqual({Directions:['Front','Left','Right','Back']});
 expect(item.viewHint).toContain('建议复核');
 expect(item.rating).toBe('green');
 expect(resultItem({expect:'FRLB'},'small-geometry',r).rating).toBe('red');
 expect(relativeOrient(r)).toBe(r);
});

it('restores numbered history without changing the default request',async()=>{
 const imgs=['a','b'];
 const run=vi.fn(async()=>'{"Directions":["Front","Back"]}');
 await classifyDirections(run,prompt,imgs,true);
 expect(run).toHaveBeenCalledWith(prompt,imgs,true);
 expect(viewRequest(imgs,prompt,true).messages[0].content.slice(1).map(x=>x.text||x.image_url.url)).toEqual(['Image 1','a','Image 2','b']);
 expect(viewRequest(imgs,prompt).messages[0].content.length).toBe(3);
});

describe('multiview round accuracy',()=>{
 const record=(method,n,ratings=['green','red'],images=['a','b'])=>({
   method,createdAt:n,id:'2026-12-22T08-00-00-00'+n+'Z-'+method+'.json',
   title:'真实对测',items:ratings.map((rating,i)=>({id:String(i),images,rating}))
 });
 it('uses current green and red ratings, and distinguishes no scores from no run',()=>{
   const run=record('small-geometry',1,['green','red','red','yellow',null]);
   expect(roundAccuracy(run)).toBe('33.3% (1/3)');
   run.items[2].rating='green';
   expect(roundAccuracy(run)).toBe('66.7% (2/3)');
   expect(roundAccuracy(record('vfirst',1,['yellow',null]))).toBe('暂无评分');
   expect(roundAccuracy()).toBe('—');
 });
 it('orders rounds by time, keeping single runs separate and Orient on the left',()=>{
   const a=record('small-geometry',1),b=record('vfirst',1),c=record('vfirst',2);
   expect(compareRows([b,a,c])).toEqual([[c],[a,b]]);
   expect(compareRows([a,b,c])).toEqual([[c],[a,b]]);
   expect(compareRows([a,record('vfirst',1,undefined,['b','a'])])).toHaveLength(2);
   expect(compareRows([record('small',1,undefined,['a']),b])).toHaveLength(2);
   expect(compareRows([a,record('small-plus',1)])).toHaveLength(2);
 });
 it('supports original pairs in both orders only when all cases match',()=>{
   const a={...record('small-plus',1),id:'2026-12-21T19-05-41-000Z-small-plus.json'};
   const b={...record('v2',1),id:'2026-12-21T19-07-25-000Z-v2.json'};
   expect(compareRows([a,b])).toEqual([[a,b]]);
   expect(compareRows([b,a])).toEqual([[a,b]]);
   b.items[1].id='different';
   expect(compareRows([b,a])).toHaveLength(2);
 });
 const chart=rows=>renderToStaticMarkup(createElement(RoundAccuracy,{rows}));
 it('shows oldest first with replay markers and the latest scores selected',()=>{
   const a={...record('small',1),replay:true},b=record('vfirst',1,['green','green']);
   const html=chart([[record('vfirst',2)],[a,b]]);
   expect(html).toContain('第 1 轮 · 真实对测 · 2 组，Orient Small 回放 50.0% (1/2)，Orient Large —，Gemma 4 100.0% (2/2)');
   expect(html).toContain('第 2 轮 · 真实对测 · 2 组，Orient Small —，Orient Large —，Gemma 4 50.0% (1/2)');
   expect(html.indexOf('aria-current="false"')).toBeLessThan(html.indexOf('aria-current="true"'));
   expect(chart([])).toBe('');
 });
 it('plots real zeros and breaks the line for absent or unrated results',()=>{
   const a=record('small',1,['red']),b=record('small',3,['green']);
   for(const middle of [record('vfirst',2,['green']),record('small',2,['yellow'])]){
     const html=chart([[b],[middle],[a]]);
     expect(html).toContain('cy="100%"');
     expect(html).toContain('cy="0%"');
     expect(html.match(/<circle /g)).toHaveLength(middle.method==='small'?2:3);
     expect(html).not.toContain('<line x1=');
   }
 });
 it('marks a change of inputs even when the sample counts match',()=>{
   const html=chart([[record('small',3,undefined,['b','a'])],[record('small',2)],[record('small',1)]]);
   expect(html.match(/<line x1=/g)).toHaveLength(2);
   expect(html.match(/stroke-dasharray=/g)).toHaveLength(1);
 });
});

describe('three-way comparisons',()=>{
 const record=(method,key='a')=>({method,id:'2026-12-23T07-00-00-000Z-'+method+'.json',createdAt:3,items:[{id:'c09',images:['a','b'],rating:'green',referenceKey:key}]});
 it('aligns a complete trio in a deterministic order',()=>{
   const a=record('small-geometry'), b=record('large-geometry'), c=record('vfirst');
   expect(compareRows([c,b,a])).toEqual([[a,b,c]]);
   expect(compareRows([a,b,c])).toEqual([[a,b,c]]);
   expect(compareRows([a,b,record('vfirst','changed')])).toHaveLength(2);
   expect(compareRows([a,b,{...c,items:[]}])).toHaveLength(2);
 });
 it('uses the original detection cards for all three models, separate from the board',()=>{
   const row=['small-geometry','large-geometry','vfirst'].map((method,i)=>({
     ...record(method),model:['Small','Large','Gemma'][i],multi:true,shortTitle:method,
     items:[{id:'c09',images:[],multi:true,rating:'green',outputText:'ok'}]
   }));
   const html=renderToStaticMarkup(createElement(DetectionHistory,{rows:[row],complete:[row],loadRun:()=>{},rate:()=>{}}));
   expect(html).toContain('id="fd-run-'+row[2].id+'"');
   expect(html.match(/<section /g)).toHaveLength(3);
   expect(html.match(/>#1 · /g)).toHaveLength(3);
   expect(html.match(/title="chat.reuse"/g)).toHaveLength(3);
   expect(html).not.toContain('<table');
 });
 it('keeps an interrupted run out of numbered comparisons',()=>{
   const row=[record('small-geometry'),record('large-geometry'),record('vfirst')];
   expect(fullRound(row)).toBe(true);
   expect(fullRound(row.slice(0,2))).toBe(false);
   expect(fullRound([...row.slice(0,2),{...row[2],total:2}])).toBe(false);
 });
 it('only attaches a backtest to declared sources with matching labels and input order',()=>{
   const a=record('small-plus'), c=record('vfirst');
   const b={...record('large-geometry'),id:'supplement.json',comparisonWith:[c.id]};
   expect(compareRows([b,a,c])).toEqual([[a,b,c]]);
   expect(compareRows([{...b,comparisonWith:['another']},a,c])).toHaveLength(2);
   expect(compareRows([{...b,items:record('large-geometry','changed').items},a,c])).toHaveLength(2);
 });
 it('does not infer a missing score from an unrelated or rearranged round',()=>{
   const s={...record('small-plus'),id:'2026-12-22T09-35-16-053Z-small-plus.json'};
   const g={...record('vfirst'),id:'2026-12-22T09-44-22-645Z-vfirst.json',createdAt:5};
   expect(compareRows([s,g])[0][0].reused).toBe(true);
   expect(compareRows([s,{...g,items:[{...g.items[0],images:['b','a']}]}])[0]).toEqual([expect.objectContaining({method:'vfirst'})]);
 });
});

describe('Small geometry trial',()=>{
 const batch=(day,id)=>['small-geometry','large-geometry','vfirst'].map(method=>({
   id:'2026-12-2'+day+'T09-00-00-000Z-'+method+'.json',method,createdAt:day,
   items:[{id,images:[id+'-1',id+'-2'],referenceKey:'FR',rating:'green'}]
 }));
 const a=batch(1,'a'), b=batch(2,'b');
 const trial={...batch(3,'c')[0],method:'small-geometry-plus',items:[...a[0].items,...b[0].items],compareTo:[a[2].id,b[2].id]};
 const first=(t=trial,parts=[...a,...b])=>compareRows([t,...parts])[0];
 it('only counts the new Small measurement and links ratings to the original two sources',()=>{
   const row=first();
   expect(fullRound(row)).toBe(true);
   expect(row[0]).toBe(trial);
   for(const i of [1,2]){
     expect(row[i].reused).toBe(true);
     expect(row[i].reuseFiles).toEqual({a:a[i].id,b:b[i].id});
     expect(row[i].items).toEqual([...a[i].items,...b[i].items]);
   }
 });
 it('requires complete matching inputs, references, methods and prompts',()=>{
   expect(first({...trial,items:trial.items.slice().reverse()})).toHaveLength(1);
   for(const change of [{id:'new'},{images:['a-2','a-1']},{referenceKey:'FB'}]){
     expect(first({...trial,items:[{...a[0].items[0],...change},b[0].items[0]]})).toHaveLength(1);
   }
   expect(first(trial,[...a,b[0],b[1]])).toHaveLength(1);
   expect(first(trial,[...a,b[0],b[1],{...b[2],prompt:'other'}])).toHaveLength(1);
 });
});

describe('optional perspective fit',()=>{
 afterEach(()=>vi.unstubAllGlobals());
 it('requests perspective only with the explicit template, refusing stale responses',async()=>{
  const {predict}=await import('../features/eval/MultiView');
  const fetcher=vi.fn(async()=>({ok:true,json:async()=>({labels:'FRRB',reference:'first',geometryVersion:'small-perspective-1'})}));
  vi.stubGlobal('fetch',fetcher);
  const images=['a','b','c','d'];
  expect((await predict(images,'small-perspective')).labels).toBe('FRRB');
  await predict(images,'small-geometry');
  expect(fetcher.mock.calls.map(([,options])=>JSON.parse(options.body).strategy)).toEqual(['geometry-perspective','geometry']);
  fetcher.mockResolvedValueOnce({ok:true,json:async()=>({geometryVersion:'small-review-1',reference:'first'})});
  await expect(predict(images,'small-perspective')).rejects.toThrow('透视拟合未加载');
 });
 it('keeps the archived grade separate when the same pictures were relabeled',()=>{
  const sample={id:'a',images:['a','b','c','d'],rating:'green',referenceKey:'FRRB'};
  const row=['small-perspective','large-geometry','vfirst'].map((method,i)=>({
    method,id:'2026-12-23T07-59-34-598Z-'+method+'.json',items:[sample],createdAt:5,replay:i!==0
  }));
  expect(compareRows(row)).toEqual([row]);
  const prior={...row[2],items:[{...sample,referenceKey:'FLBR'}]};
  expect(compareRows([...row.slice(0,2),prior])).toHaveLength(2);
 });
});

describe('optional multiview cross-checks',()=>{
 afterEach(()=>vi.unstubAllGlobals());
 it('uses Large explicitly and rejects a fallback to the old solver',async()=>{
  const {predict}=await import('../features/eval/MultiView');
  const r={reference:'first',model:'Orient Anything Large + geometry',labels:'FLBR'};
  const post=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({...r,geometryVersion:'large-review-1'})})
    .mockResolvedValue({ok:true,json:async()=>r});
  vi.stubGlobal('fetch',post);
  expect((await predict(['a','b','c','d'],'large-review')).labels).toBe('FLBR');
  expect(JSON.parse(post.mock.calls[0][1].body).strategy).toBe('large-review');
  await expect(predict(['a'],'large-review')).rejects.toThrow('Large 几何复核未加载');
  await predict(['a'],'large-geometry');
  expect(JSON.parse(post.mock.calls[2][1].body).strategy).toBe('large-geometry');
 });
 it('preserves raw Gemma output, leaves ordinary calls and parse errors alone',async()=>{
  const {checkedDirections}=await import('../features/eval/MultiView');
  const raw='{"Directions":["Right","Right"]}', images=['a','b'];
  const post=vi.fn().mockResolvedValue({ok:true,json:async()=>({geometryVersion:'gemma-local-1',
    labels:'FB',baselineLabels:'FF',reference:'first',localMs:5})});
  vi.stubGlobal('fetch',post);
  expect((await checkedDirections(async()=>raw,prompt,images,'vfirst')).labels).toBe('FF');
  expect((await checkedDirections(async()=>'bad',prompt,images,'vlocal')).parseFailed).toBe(true);
  expect(post).not.toHaveBeenCalled();
  const r=await checkedDirections(async()=>raw,prompt,images,'vlocal');
  expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({images,strategy:'gemma-local',labels:'FF',originalLabels:'RR'});
  expect(r).toMatchObject({modelOutputText:raw,labels:'FB',originalLabels:'RR',Directions:['Front','Back']});
 });
});

describe('Gemma prompt-only experiments',()=>{
 afterEach(()=>vi.unstubAllGlobals());
 it('passes each preset verbatim without image review or a history lookup',async()=>{
   const {gemmaProfiles}=await import('../views.mjs');
   const {checkedDirections}=await import('../features/eval/MultiView');
   const post=vi.fn();
   vi.stubGlobal('fetch',post);
   for(const [id,profile] of Object.entries(gemmaProfiles)){
     const run=vi.fn(async()=>'{"Directions":["Right","Back"]}');
     const result=await checkedDirections(run,profile.prompt,['a','b'],id);
     expect(run).toHaveBeenCalledExactlyOnceWith(profile.prompt,['a','b'],false);
     expect(result.labels).toBe('FR');
     expect(result.originalLabels).toBe('RB');
   }
   expect(post).not.toHaveBeenCalled();
 });
 it('links only matching ordered inputs and references and omits reused deltas',()=>{
   const items=[{id:'fixture',referenceKey:'FR',images:['a','b'],baseline:'FL'}];
   const s={id:'old-s',method:'small-perspective',items,createdAt:1};
   const l={id:'old-l',method:'large-review',items,createdAt:2,baselineFile:'previous'};
   const g={id:'fresh',method:'vpair',items,createdAt:3,referenceFiles:[s.id,l.id]};
   const row=compareRows([g,l,s])[0];
   expect(fullRound(row)).toBe(true);
   expect(row[1].reused).toBe(true);
   expect(row[1].baselineFile).toBeUndefined();
   expect(row[1].items[0].baseline).toBeUndefined();
   for(const diff of [{images:['b','a']},{referenceKey:'FL'}]){
     expect(compareRows([g,l,{...s,items:[{...items[0],...diff}]}])[0]).toEqual([g]);
   }
 });
});
