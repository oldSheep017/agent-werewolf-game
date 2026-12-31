import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {townMotion} from '../client/public/sunbreeze-town/motion.js'
import {townProfiles} from '../client/public/sunbreeze-town/profiles.js'
const root=fileURLToPath(new URL('../',import.meta.url))
const town=resolve(root,'client/public/sunbreeze-town'),out=resolve(root,'generated_images/sunbreeze-town')
const files=[]
for(const {key,anchor,columns,ends,cells} of townMotion){
  const dir='Studio/'+key+'/'
  mkdirSync(resolve(out,dir),{recursive:true})
  const png=resolve(town,'characters',key,'idle.png')
  const bytes=readFileSync(png)
  const rows=bytes.readUInt32BE(20)/192
  if(!Number.isInteger(rows)||bytes.readUInt32BE(16)!==columns*192)throw Error(key)
  const manifest={
    schemaVersion:1,characterKey:key,sourceIds:{moonlit:townProfiles[key].id},
    style:'pixel',action:'idle',image:'idle.png',frameSize:{width:192,height:192},
    grid:{columns,rows,order:'row-major'},cells,
    durationsMs:ends.map((t,i)=>Math.round(1000*(t-(ends[i-1]||0)))),loop:true,
    anchors:{ground:{x:anchor[0],y:anchor[1]}}
  }
  writeFileSync(resolve(out,dir+'idle.json'),JSON.stringify(manifest,null,2)+'\n')
  copyFileSync(png,resolve(out,dir+'idle.png'))
  files.push(dir+'idle.json',dir+'idle.png')
}
execFileSync('zip',['-q','-FS','Character-Studio.zip',...files],{cwd:out})
