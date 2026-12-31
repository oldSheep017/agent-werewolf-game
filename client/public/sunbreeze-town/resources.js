// Source URLs in development, versioned URLs on the static site and data URIs offline.
export const asset = path => window.bitAssets?.[path] ?? path
export const background = 'backgrounds/seaside-market.png'
export const tracks = ['Morning in the Willow Village.mp3','Moonlit Village Secret.mp3']
export const scenery = ['cirrus','cumulus','sky','airship','gull','smoke','sea','fountain']

export function scenePaths(people) {
  return Object.fromEntries([
    ['base',background],
    ...scenery.map(id=>[id,'environment/'+id+'.png']),
    ...people.map(({key})=>[key,'characters/'+key+'/idle.png'])
  ])
}

export async function loadScene(people, progress) {
  const entries=Object.entries(scenePaths(people))
  const sprites={}
  let done=0,failed=false
  await Promise.all(entries.map(async ([key,path])=>{
    const img=new Image()
    img.src=asset(path)
    try {
      await img.decode()
    } catch {
      failed=true
      throw Error('小镇图片加载失败 · '+key)
    }
    sprites[key]=img
    if(!failed)progress.textContent='小镇准备中 · '+(++done)+' / '+entries.length
  }))
  return sprites
}
