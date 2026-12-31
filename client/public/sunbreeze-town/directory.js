// The portrait layout reuses one atlas cell per resident, without another image request.
export function mountDirectory(residents,profiles,sprites,visit) {
  const portrait=matchMedia('(orientation: portrait)')
  const list=document.querySelector('.directory-grid')
  function populate(){
    if(!portrait.matches||list.children.length)return
    for(const {key,cells,columns} of residents){
      const button=document.createElement('button')
      const icon=document.createElement('canvas')
      icon.width=icon.height=96
      const context=icon.getContext('2d')
      context.imageSmoothingEnabled=false
      const frame=cells[0]
      context.drawImage(sprites[key],frame%columns*192,Math.floor(frame/columns)*192,192,192,0,0,96,96)
      const name=document.createElement('span')
      name.textContent=profiles[key].name
      button.appendChild(icon)
      button.appendChild(name)
      button.onclick=()=>visit(key)
      list.appendChild(button)
    }
  }
  portrait.addEventListener('change',populate)
  populate()
}
