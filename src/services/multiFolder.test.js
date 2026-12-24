import {afterEach,expect,it,vi} from 'vitest';
import {folderReader,folderBenchmark,selectedRoot,setImage,clearMultiCache,mapLimited,folderMetadata} from './multiFolder.mjs';

function file(path,content){
  return {webkitRelativePath:'archive/eval/'+path,name:path.split('/').at(-1),
    text:async()=>JSON.stringify(content)};
}
const run=images=>file('multiview/runs/a.json',{cases:[{images}]});
const hash='a'.repeat(64)+'.jpg';
const embedded='data:image/jpeg;base64,QUJD';
afterEach(()=>vi.unstubAllGlobals());

it('loads old embedded history without a benchmark or a server',async()=>{
  const root=selectedRoot([run([embedded])]);
  expect(await folderBenchmark(root)).toEqual({cases:[],samples:[]});
  expect((await folderReader(root)('a.json')).cases[0].images).toEqual([embedded]);
});
it('resolves shared images once and preserves order, duplicates and sample labels',async()=>{
  const read=vi.fn(function(){this.result=embedded;this.onload()});
  vi.stubGlobal('FileReader',class {readAsDataURL=read});
  const other='data:image/jpeg;base64,REVG';
  const root=selectedRoot([run([hash,other,hash]),file('multiview/images/'+hash),
    file('sets/mv-all/set.json',{groups:[{name:'abc',expect:'FR',images:['1.jpg','2.jpg']}]}),
    file('sets/mv-all/1.jpg'),file('sets/mv-all/2.jpg')]);
  const load=folderReader(root);
  expect((await load('a.json')).cases[0].images).toEqual([embedded,other,embedded]);
  await load('a.json');
  expect(read).toHaveBeenCalledTimes(1);
  expect((await folderBenchmark(root)).samples[0]).toMatchObject({expect:'FR',images:[embedded,embedded]});
});
it('reports an incorrect folder and broken image references',async()=>{
  expect(()=>selectedRoot([file('runs/a.json',{})])).toThrow(/上一级/);
  await expect(folderReader(selectedRoot([run([hash])]))('a.json')).rejects.toMatchObject({name:'NotFoundError'});
  for(const src of ['../bad.jpg','https://example.invalid/1.jpg']){
    await expect(folderReader(selectedRoot([run([src])]))('a.json')).rejects.toThrow(/本地/);
  }
});

it('opens incremental sets and reuses images until a refresh, without crossing folders',async()=>{
  const read=vi.fn(function(){this.result=embedded;this.onload()});
  vi.stubGlobal('FileReader',class {readAsDataURL=read});
  const groups=[{name:'step2',images:['1.jpg','2.jpg']},{name:'step3',images:['1.jpg','2.jpg','3.jpg']}];
  const files=[run([embedded]),file('sets/mv-steps/set.json',{kind:'multi',groups}),
    ...[1,2,3].map(i=>file('sets/mv-steps/'+i+'.jpg'))];
  const root=selectedRoot(files);
  await folderMetadata(root);
  expect(read).not.toHaveBeenCalled();
  const [db]=await Promise.all([folderBenchmark(root),setImage(root,'mv-steps','1.jpg')]);
  expect(db.samples.map(s=>[s.name,s.images.length])).toEqual([['step2',2],['step3',3]]);
  expect(read).toHaveBeenCalledTimes(3);
  await folderBenchmark(selectedRoot(files));
  expect(read).toHaveBeenCalledTimes(6);
  clearMultiCache(root);
  await folderBenchmark(root);
  expect(read).toHaveBeenCalledTimes(9);
});
it('shares history across tabs, allows retry after failure and rereads on refresh',async()=>{
  const data=run([embedded]);
  const read=vi.spyOn(data,'text').mockRejectedValueOnce(Error('read failure'));
  const root=selectedRoot([data]);
  await expect(folderReader(root)('a.json')).rejects.toThrow('read failure');
  await Promise.all([folderReader(root)('a.json'),folderReader(root)('a.json')]);
  expect(read).toHaveBeenCalledTimes(2);
  clearMultiCache(root);
  await folderReader(root)('a.json');
  expect(read).toHaveBeenCalledTimes(3);
});
it('bounds simultaneous reads and preserves input order',async()=>{
  let peak=0,active=0;
  const values=await mapLimited([3,1,2,4],2,async n=>{
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setTimeout(resolve,n));
    active--;
    return n;
  });
  expect(peak).toBe(2);
  expect(values).toEqual([3,1,2,4]);
});
