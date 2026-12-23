import {expect,it} from 'vitest';
import {normalizeEvalSet,bumpCriteriaVersions} from './evalCore';
import {loadEvalSets} from './evalStore';
const images=['1.jpg','2.jpg','3.jpg','4.jpg'];
const m={id:'mv-test',kind:'multi',groups:[{name:'c1',images,expect:'review'}]};
it('keeps four views together through normalize and save',()=>{
 const {set}=bumpCriteriaVersions({},m);
 expect(set.groups).toEqual(m.groups);
 expect(set.cases).toHaveLength(0);
 expect(normalizeEvalSet({cases:[{image:'1.jpg'}]}).cases).toHaveLength(1)
});
it('does not add the 4 thumbnails as standalone cases on reload',async()=>{
 const folder={kind:'directory',getFileHandle:async()=>({getFile:async()=>({text:async()=>JSON.stringify(m)})}),entries:async function*(){for(const n of images)yield[n,{kind:'file'}]}};
 const root={getDirectoryHandle:async()=>root,entries:async function*(){yield ['mv-test',folder]}};
 const [set]=await loadEvalSets(root);
 expect(set.groups).toEqual(m.groups);expect(set.cases).toHaveLength(0);
});
it.each([1,2,3,4,5,50])('preserves groups of %i views',n=>{
 const groups=[{name:'short',images:Array.from({length:n},(_,i)=>i+".jpg")}];
 expect(normalizeEvalSet({...m,groups}).groups).toEqual(groups)
});
it.each([0,51])('rejects groups of %i views',n=>{
 expect(normalizeEvalSet({...m,groups:[{images:Array(n).fill('x.jpg')}]}).groups).toHaveLength(0)
});
