import {describe,it,expect} from 'vitest';
import {analyzeRound,errorTypes} from './viewAnalysis';
const item=(truth,prediction,rating='red')=>({truth,prediction,rating});
const col=(...items)=>({items});
describe('multiview error analysis',()=>{
  it('counts a swapped pair once per group and preserves multiple distinct errors',()=>{
    expect(errorTypes(item('FLRB','FRLF'))).toEqual(['左右混淆','把后判成正']);
    expect(errorTypes(item('FRLB','FLRB'))).toEqual(['左右混淆']);
    expect(errorTypes(item('FBRF','FBRF','green'))).toEqual([]);
  });
  it('keeps only rated errors and requires all three records for common misses',()=>{
    const r=col(item('FB','FF'),item('FL','FR','yellow'),item('FL','FR',null));
    const s=col(item('FB','FF'),item('FL','FL','green'),item('FL','FR'));
    expect(analyzeRound([r,s,null]).common).toEqual([]);
    const {common,issues,rated}=analyzeRound([r,s,r]);
    expect(rated).toBe(5);
    expect(common).toEqual([r.items[0]]);
    expect(issues).toHaveLength(4);
    expect(analyzeRound([null,null,col(item('FB','FF',null))]).rated).toBe(0);
  });
  it('separates old rejection criteria from direction errors',()=>{
    expect(errorTypes({...item('review','FBLR'),result:'误放'})).toEqual(['异常组未拦截']);
    expect(errorTypes({...item('FBLR',''),result:'误拦'})).toEqual(['有效组被拦截']);
  });
  it('orders patterns by affected groups and recalculates after rating changes',()=>{
    const a=col(item('FL','FR')), b=col(item('FB','FF'),item('FB','FF'));
    expect(analyzeRound([a,b,null]).issues[0].model).toBe('Large');
    b.items[0].rating='green';
    expect(analyzeRound([a,b,null]).issues[0].model).toBe('Small');
  });
});

import {indexCases} from './viewAnalysis';
describe('case tracking',()=>{
 const make=(id,ids,src,ref='F',extra={})=>({id,cols:[{id,items:ids.map(k=>({id:k,images:src,referenceKey:ref,rating:'red'})),...extra},null,null]});
 it('aligns case IDs across order changes and leaves untested slots empty',()=>{
   const result=indexCases([make('a',['c02','c01'],['a']),make('b',['c01'],['a'])]);
   expect(result.ids).toEqual(['c01','c02']);
   expect(result.byRound.get('b').has('c02')).toBe(false);
   expect(result.repeats.map(v=>v.sample.id)).toEqual(['c01']);
 });
 it('splits changes of image order, content or grading convention',()=>{
   const result=indexCases([make('1',['c'],['a','b']),make('2',['c'],['b','a']),make('3',['c'],['a','b'],'B'),make('4',['c'],['a','c'])]);
   expect(result.byId.get('c')).toHaveLength(4);
   expect(result.repeats).toHaveLength(0);
 });
 it('does not count shared results, replays or reused records as new failures',()=>{
   const result=indexCases([make('1',['c'],['a']),make('2',['c'],['a'],'F',{id:'1'}),make('3',['c'],['a'],'F',{replay:true}),make('4',['c'],['a'],'F',{reused:true})]);
   expect(result.byId.get('c')[0].counts[0].red).toBe(1);
   expect(result.repeats).toHaveLength(0);
 });
});

it('counts a cached Large direct prediction once across different batch files',()=>{
  const rows=['01','10'].map(t=>({id:t,cols:[null,{id:'2026-12-23T06-02-'+t+'-large-direct.json',source:'supplement',method:'large-direct',items:[{id:'c21',images:['a'],referenceKey:'first',rating:'red'}]},null]}));
  expect(indexCases(rows).repeats).toHaveLength(0);
});
