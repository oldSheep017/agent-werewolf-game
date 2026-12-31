import './bit-masks.mjs'
// Build both delivery formats from exactly the same entries and public assets.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { build } from 'vite'
import { background,tracks,scenePaths } from '../client/public/sunbreeze-town/resources.js'
import { townMotion } from '../client/public/sunbreeze-town/motion.js'

export const root=fileURLToPath(new URL('../',import.meta.url))
export const town=resolve(root,'client/public/sunbreeze-town')
export const read=path=>readFileSync(resolve(town,path))
execFileSync(process.execPath,['--import','tsx',resolve(root,'scripts/sync-sunbreeze-profiles.mjs')],{cwd:root})
const {townProfiles,townRoles}=await import('../client/public/sunbreeze-town/profiles.js')
export const scene=Object.values(scenePaths(townMotion))
const art=Object.values(townProfiles).map(p=>p.art)
const gallery=[background,...art,...Array.from({length:4},(_,i)=>'turn'+i+'.webp')]
for(const {key} of townMotion){
  const states=key==='joey'?[]:['sean','lindsay','jessie'].includes(key)
    ?['happy','suspicious','angry','surprised','worried']:['expressions']
  gallery.push('characters/'+key+'/idle.png','../premiere/'+key+'.wav','../premiere/'+key+'.webp',
    '../cast/'+key+'-idle-bust.webp','../cast/'+key+'-night.webp',
    ...states.map(s=>'../cast/faces/'+key+'-'+s+'.webp'))
}
export const pages={
  index:{entry:'environment',paths:[...scene,...art,...townRoles.map(r=>r.image),'../stage/lobby-day.webp',...tracks.map(t=>'../audio/'+t)]},
  gallery:{entry:'gallery',paths:gallery}
}
export const scriptData=value=>JSON.stringify(value).replaceAll('<','\\u003c')

export async function renderPage(name,assets,scripts,inline=false){
  const {entry}=pages[name]
  const [ {output} ]=await build({
    configFile:false,publicDir:false,logLevel:'error',root:town,
    build:{write:false,target:'es2020',minify:'esbuild',
      lib:{entry:resolve(town,entry+'.js'),formats:['iife'],name:'BitInspiration'}}
  })
  const tag='<script type="module" src="./'+entry+'.js"></script>'
  const html=read(name+'.html').toString()
  if(!html.includes(tag)||output.length!==1)throw Error('Unexpected entry '+name)
  return html.replace(tag,()=>scripts(output[0].code))
    .replace('url('+background+')',()=> inline&&name==='index'?'none':'url('+assets[background]+')')
}
