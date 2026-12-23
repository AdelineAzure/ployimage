import {build} from 'vite';
import {writeFile} from 'node:fs/promises';
const buildResult=await build({configFile:false,esbuild:{jsx:'automatic'},build:{
 write:false,lib:{entry:'src/features/eval/ReviewFolder.jsx',formats:['iife'],name:'PolyReview'},
 rollupOptions:{output:{inlineDynamicImports:true}},cssCodeSplit:false
},define:{'process.env.NODE_ENV':'"production"'}});
const output=[buildResult].flat()[0].output;
const css=output.filter(f=>f.fileName.endsWith('.css')).map(f=>f.source).join('\n');
const js=output.find(f=>f.type==='chunk' && f.isEntry).code;
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>PolyImage 多视图评测</title>
<style>${css}
*{box-sizing:border-box}body{margin:0;color:#ddd;background:#0e1013;font:14px/1.6 system-ui}
main{max-width:1540px;margin:auto;padding:20px}
header,.folder-nav{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:22px}
header{padding-bottom:16px;border-bottom:1px solid #333}header strong{font-size:19px}
header span,.folder-nav span{color:#a1a1aa}
header label,.folder-nav button,.folder-grid button{cursor:pointer;font:inherit;color:#eee;padding:6px 12px;border:1px solid #ffffff32;background:#ffffff06;border-radius:7px}
header label,.folder-nav button[aria-pressed=true]{border-color:#facc15;color:#facc15;background:#facc1515}
header label{margin-left:auto}.folder-start{text-align:center;margin:14vh auto;color:#bbb}
.folder-start h1{color:#eee}.folder-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))}
.folder-grid button{text-align:left;padding:12px;cursor:zoom-in}.folder-grid div{display:flex;gap:6px;margin-top:9px}
.folder-grid span{flex:1;text-align:center}.folder-grid img{width:100%;height:110px;object-fit:contain;background:#28282d;display:block}
.mc-board>dialog{background:#17181a;color:white;max-width:96vw;cursor:zoom-out}
.mc-board>dialog img{max-width:40vw;max-height:38vh}.mc-board>dialog::backdrop{background:#000b}
</style></head><body><div id="root"></div><script>${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
await writeFile(process.argv[2]||'review.html',html);
