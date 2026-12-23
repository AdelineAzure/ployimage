import {afterEach,expect,it,vi} from 'vitest';
import {folderReader,folderBenchmark,selectedRoot} from './multiFolder.mjs';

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
