import { mkdirSync,writeFileSync,existsSync,readFileSync } from 'node:fs'
import { resolve,extname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { pages,root,read,renderPage,scriptData } from './bit-pages.mjs'

const out=resolve(root,'generated_images/sunbreeze-town')
mkdirSync(out,{recursive:true})
const filenames={index:'Bit-Inspiration.html',gallery:'Character-Book.html'}
const types={'.png':'image/png','.webp':'image/webp','.wav':'audio/wav','.mp3':'audio/mpeg'}
for(const [name,{paths}] of Object.entries(pages)){
  const assets=Object.fromEntries(paths.map(path=>[path,'data:'+types[extname(path)]+';base64,'+read(path).toString('base64')]))
  // The gallery only uses the backdrop in CSS. Embed its URL there once,
  // without a multi-megabyte CSS custom property. The town uses Canvas.
  const bundleAssets={...assets}
  if(name==='gallery')delete bundleAssets['backgrounds/seaside-market.png']
  let html=(await renderPage(name,assets,code=>
    '<script>window.bitAssets='+scriptData(bundleAssets)+'</script>\n<script>'+code.replaceAll(/<\/script/gi,'<\\/script')+'</script>',true))
    .replace('<html lang="zh-CN">','<html lang="zh-CN" data-preview="offline">')
    .replaceAll('href="index.html"','href="'+filenames.index+'"')
    .replaceAll('href="gallery.html"','href="'+filenames.gallery+'"')
  // The old, locally rendered GIF is optional on a clean checkout.
  const gif=resolve(out,'market-twelve.gif')
  if(name==='index'){
    if(existsSync(gif))html=html.replace('</style>','.fallback{position:absolute;inset:0;width:100%;z-index:-1}.ready .fallback{display:none}</style>')
      .replace('<main>',()=>'<main><img class="fallback" alt="比特灵感海滨集市" src="data:image/gif;base64,'+readFileSync(gif).toString('base64')+'">')
  }
  writeFileSync(resolve(out,filenames[name]),html)
  console.log(filenames[name])
}
await import('./export-town-studio.mjs')
execFileSync('zip',['-q','-FS','Bit-Inspiration.zip',...Object.values(filenames)],{cwd:out})
