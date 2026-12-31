// Check the files that will be served, including the two real entry bundles.
import assert from 'node:assert/strict'
import { readFileSync,readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Script } from 'node:vm'
import { scenePaths } from '../client/public/sunbreeze-town/resources.js'
import { townMotion } from '../client/public/sunbreeze-town/motion.js'

const dist=new URL('../dist-bit/',import.meta.url)
const read=path=>readFileSync(new URL(path,dist))
const paths=new Set()
function inspect(name){
  const html=read(name+'.html').toString()
  assert(html.includes('data-preview="static"'))
  assert(!html.includes('data:image/'))
  const script=html.match(/<script src="(assets\/[0-9a-f]+\.js)">/)[1]
  paths.add(script)
  const code=read(script).toString()
  new Script(code)
  assert.doesNotMatch(code,/\b(?:getImageData|toDataURL|toBlob)\b/,'Static bundles must work without Canvas readback')
  const urls=JSON.parse(code.match(/^window\.bitAssets=(.*);\n/)[1])
  assert(html.includes('url('+urls['backgrounds/seaside-market.png']+')'))
  for(const url of Object.values(urls)){
    assert.match(url,/^assets\/[0-9a-f]{16}\.(wav|mp3|webp)$/)
    paths.add(url)
  }
  return urls
}
const town=inspect('index'),book=inspect('gallery')
for(const path of paths){
  const digest=createHash('sha256').update(read(path)).digest('hex').slice(0,16)
  assert(path.startsWith('assets/'+digest+'.'))
}
assert.deepEqual(new Set(readdirSync(new URL('assets/',dist)).map(f=>'assets/'+f)),paths)
const scene=Object.values(scenePaths(townMotion))
assert.equal(scene.length,21)
assert(scene.reduce((n,path)=>n+read(town[path]).length,0)<=3.5*1024*1024)
function losslessSize(path){
  const data=read(path)
  assert.equal(data.toString('ascii',12,16),'VP8L')
  const bits=data.readUInt32LE(21)
  return [(bits&16383)+1,((bits>>>14)&16383)+1]
}
let icons=0
for(const {key,columns} of townMotion){
  const sprite='characters/'+key+'/idle.png'
  assert.equal(town[sprite],book[sprite])
  assert.deepEqual(losslessSize(book[sprite]),[columns*192,384])
  assert.deepEqual(losslessSize(book['icon/'+key]),[192,192])
  icons+=read(book['icon/'+key]).length
}
const atlases=townMotion.reduce((n,{key})=>n+read(book['characters/'+key+'/idle.png']).length,0)
assert(icons<atlases/3)
console.log('Validated',paths.size,'files. Gallery navigation thumbnails:',icons,'bytes vs',atlases,'for full atlases.')
