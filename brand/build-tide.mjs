import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const src=p=>readFileSync(p,'utf8')
const uri=(data,type='image/webp')=>'data:'+type+';base64,'+data.toString('base64')
const fonts='../node_modules/@fontsource-variable/noto-sans-sc/'
const latin='../node_modules/@fontsource-variable/manrope/'
const manrope=uri(readFileSync(latin+'files/manrope-latin-wght-normal.woff2'),'font/woff2')
const python=process.env.FONT_PYTHON||(existsSync('/opt/anaconda3/bin/python3')?'/opt/anaconda3/bin/python3':'python3')
const fontsCSS='/* '+src(fonts+'LICENSE')+'\n'+src(latin+'LICENSE')+' */\n'
  +'@font-face{font-family:Manrope;font-weight:200 800;font-display:swap;src:url('+manrope+') format("woff2")}\n'
  +execFileSync(python,['subset.py'],{
    input:src('tide.html')+src('tide-site.js'),
    encoding:'utf8',maxBuffer:5e6
  })
const pub='../client/public/'
const webp=(p,args=[])=>uri(execFileSync('cwebp',['-quiet',...args,pub+p,'-o','-']))
const images={
  town:uri(readFileSync('town.webp')),
  crab:webp('sunbreeze-town/characters/joey/idle.png',['-lossless']),
  worlds:JSON.stringify(['Bit-Inspiration','Character-Book'].map(name=>
    src('../generated_images/sunbreeze-town/'+name+'.html').replaceAll('比特灵感','像素小镇')
      .replace('location.assign(C+"#"+(A||"joey"))','parent.showTownPage(A||"joey")')
  )).replaceAll('<','\\u003c')
}
const page=src('tide.html').replace('/* STYLE */',()=>src('studio.css')+src('tide.css')).replace('/* FONTS */',()=>fontsCSS)
  .replace('/* FIELD */',()=>src('tide-field.js')).replace('/* SITE */',()=>src('tide-site.js'))
  .replace(/@@(\w+)@@/g,(_,key)=>images[key])
const code=page.split('<script>')[1].split('</script>')[0]
new Function(code)
if(!fontsCSS.includes('@font-face')||page.includes('@@'))throw Error('Failed to inline assets')
writeFileSync('Bit-Inspiration-Tide.html',page)
console.log(Buffer.byteLength(page),'bytes')
