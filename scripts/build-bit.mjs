// Build a self-contained static site. Only explicitly referenced public files ship.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync,writeFileSync,mkdtempSync,rmSync,renameSync } from 'node:fs'
import { resolve,extname } from 'node:path'
import { pages,root,town,read,renderPage,scene,scriptData } from './bit-pages.mjs'
import { background } from '../client/public/sunbreeze-town/resources.js'
import { townMotion } from '../client/public/sunbreeze-town/motion.js'

const theater=process.env.BIT_THEATER_URL
if(theater && !/^https?:$/.test(new URL(theater).protocol))throw Error('BIT_THEATER_URL must be HTTP(S)')
const dist=resolve(root,'dist-bit')
const temp=mkdtempSync(resolve(root,'.bit-build-'))
const sizes=new Map(),cache=new Map()
function emit(data,ext){
  const hash=createHash('sha256').update(data).digest('hex').slice(0,16)
  const url='assets/'+hash+ext
  if(!sizes.has(url))writeFileSync(resolve(temp,url),data)
  sizes.set(url,Buffer.byteLength(data))
  return url
}
function webp(path,args){
  return execFileSync('cwebp',['-quiet',...args,resolve(town,path),'-o','-'],{maxBuffer:8*1024*1024})
}
function publish(path){
  if(!cache.has(path)){
    const ext=extname(path)
    const data=ext!=='.png'?read(path):webp(path,path===background?
      ['-q','93','-sharp_yuv','-m','5']:['-lossless'])
    cache.set(path,emit(data,ext==='.png'?'.webp':ext))
  }
  return cache.get(path)
}
try{
  mkdirSync(resolve(temp,'assets'))
  for(const [name,{paths}] of Object.entries(pages)){
    const assets=Object.fromEntries(paths.map(path=>[path,publish(path)]))
    if(name==='gallery')for(const {key,cells,columns} of townMotion){
      const cell=cells[0],x=cell%columns*192,y=Math.floor(cell/columns)*192
      assets['icon/'+key]=emit(webp('characters/'+key+'/idle.png',['-crop',String(x),String(y),'192','192','-lossless']),'.webp')
    }
    let js
    const html=(await renderPage(name,assets,code=>{
      js=emit('window.bitAssets='+scriptData(assets)+';\n'+
        (theater?'window.bitTheater='+scriptData(theater)+';\n':'')+code,'.js')
      return '<script src="'+js+'"></script>'
    })).replace('<html lang="zh-CN">','<html lang="zh-CN" data-preview="static">')
    writeFileSync(resolve(temp,name+'.html'),html)
    console.log(name+'.html + JS',Buffer.byteLength(html)+sizes.get(js),'bytes')
  }
  const bytes=scene.reduce((n,p)=>n+sizes.get(cache.get(p)),0)
  console.log('Scene bytes (source → WebP)',scene.reduce((n,p)=>n+read(p).length,0),'→',bytes)
  if(bytes>3.5*1024*1024)throw Error('Scene exceeds 3.5 MiB')
  console.log('Hashed files',sizes.size,'· total bytes',Array.from(sizes.values()).reduce((a,b)=>a+b,0))
  rmSync(dist,{recursive:true,force:true})
  renameSync(temp,dist)
  const bundles=resolve(root,'generated_images/sunbreeze-town')
  mkdirSync(bundles,{recursive:true})
  execFileSync('zip',['-q','-FS',resolve(bundles,'Bit-Inspiration-Web.zip'),'index.html','gallery.html',...sizes.keys()],{cwd:dist})
}finally{
  rmSync(temp,{recursive:true,force:true})
}
