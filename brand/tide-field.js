// A coarse displacement field lets a moving pointer leave a local wake.
// The exact damped-oscillator solution keeps both position and velocity
// continuous when the target force changes, including across window exits.
function createWake(){
  const cols=128,rows=64,step=10,top=-70
  const offsets=new Float32Array(cols*rows*2),velocity=new Float32Array(offsets.length)
  const texels=new Uint8Array(cols*rows*4)
  const omega=9.6,decay=5.9,freq=Math.sqrt(omega*omega-decay*decay)
  let held=false,mx=0,my=0,resting=true,dirty=true
  function steer(x,y){
    mx=x;my=y;held=true;resting=false
  }
  function release(){held=false}
  function advance(dt){
    if(resting)return
    const damp=Math.exp(-decay*dt),c=damp*Math.cos(freq*dt),s=damp*Math.sin(freq*dt)/freq
    const pp=c+decay*s,pv=s,vp=-omega*omega*s,vv=c-decay*s
    let peak=0
    for(let y=0,i=0;y<rows;y++){
      const dy=top+y*step-my
      for(let x=0;x<cols;x++,i+=2){
        const dx=x*step-mx
        const q=dx*dx+dy*dy
        const gain=held&&q<85000?Math.exp(-q/7450):0
        const tx=gain*(dx*.42-dy*.29),ty=gain*(dy*.42+dx*.29)
        const ex=offsets[i]-tx,ey=offsets[i+1]-ty,vx=velocity[i],vy=velocity[i+1]
        offsets[i]=tx+pp*ex+pv*vx; offsets[i+1]=ty+pp*ey+pv*vy
        velocity[i]=vp*ex+vv*vx; velocity[i+1]=vp*ey+vv*vy
        if(!held)peak=Math.max(peak,Math.abs(offsets[i]),Math.abs(offsets[i+1]),Math.abs(velocity[i])/omega,Math.abs(velocity[i+1])/omega)
      }
    }
    if(!held&&peak<.002){resting=true;offsets.fill(0);velocity.fill(0)}
    dirty=true
  }
  function upload(gl){
    if(!dirty)return
    // Linear filtering of the two bytes is equivalent to interpolating
    // the signed 16-bit displacement before unpacking.
    for(let i=0;i<offsets.length;i++){
      const n=Math.round(offsets[i]*512)+32768
      texels[i*2]=n>>8;texels[i*2+1]=n&255
    }
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,cols,rows,gl.RGBA,gl.UNSIGNED_BYTE,texels)
    dirty=false
  }
  const sample=new Float32Array(2)
  function at(x,y){
    const gx=Math.max(0,Math.min(cols-1.001,x/step)),gy=Math.max(0,Math.min(rows-1.001,(y-top)/step))
    const l=gx|0,t=gy|0,a=gx-l,b=gy-t
    const k=(t*cols+l)*2,n=k+2*cols
    for(let i=0;i<2;i++){
      sample[i]=(1-b)*((1-a)*offsets[k+i]+a*offsets[k+i+2])+b*((1-a)*offsets[n+i]+a*offsets[n+i+2])
    }
    return sample
  }
  return {cols,rows,step,top,steer,release,advance,upload,at,get resting(){return resting}}
}

// Positions are in the artboard of the opening spread (1100 × 560).
function mountField(surface,initial=0) {
  const PI=Math.PI, tau=2*PI, {cos,sin,pow,sqrt}=Math
  let seed=64037
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const bell=()=>rand()+rand()+rand()-1.5
  const mix=(a,b,t)=>a+(b-a)*t
  const palettes=[[.97,.19,.038],[1,.34,.09],[.86,.26,.093],[.38,.25,.25],[.115,.145,.205]]
  function color(f) {
    const p=Math.min(3.999,Math.max(0,f*4)),i=Math.floor(p)
    return palettes[i].map((a,j)=>mix(a,palettes[i+1][j],p-i))
  }
  function cubic(a,b,c,d,t) {
    const r=1-t
    return a*r*r*r+3*b*t*r*r+3*c*t*t*r+d*t*t*t
  }
  const data=[]
  // Each sample has a stable identity and three destinations. Transition on the
  // sphere and helicoid in 3D before projecting; the loop is a loft of splines.
  function dot(x,y,z,hue,radius,energy,flutter,kind=0){
    const col=color(hue)
    x+=19*Math.exp(-(((x-430)/92)**2+((y-380)/140)**2))
    const u=(x-437)/673, v=(y-258)/243
    const angle=5*u+v*1.56
    const z2=118*cos(angle+v*.32)
    const y2=259-56*u+139*sin(angle)+v*44
    const x2=485+u*565+v*38+z2*.13
    const p=(u*3.85+v*.6)*PI,b=v*1.52
    const R=165+19*cos(p*3+b)+16*sin(b*5)+6*bell()
    const xx=R*cos(b)*cos(p),yy=R*sin(b)
    data.push(x,y,z,x2,y2,z2,775+xx*.92-yy*.4,269+xx*.4+yy*.92,R*cos(b)*sin(p),
      ...col,energy,radius,flutter,rand(),kind)
  }
  function arc(c,n,paint){
    for(let i=0;i<n;i++){
      const u=i/n
      paint(cubic(c[0],c[2],c[4],c[6],u),cubic(c[1],c[3],c[5],c[7],u),u)
    }
  }
  // The two edges cross near the waist. The lightest layers leave the
  // silhouette and advect into the wake on the right.
  for(let j=0;j<29;j++){
    const a=j/28, k=1-a
    const L=444+65*a, Y=370-128*a
    const B=557+119*a, H=501-123*a
    const m=575-65*a, n=74+168*a
    const z=(a-.5)*66
    const solid=(x,y,u,fade=1)=>{
      const heat=Math.exp(-(((x-517)/29)**2+((y-177)/64)**2))
      dot(x,y,z,.017+.09*heat,2.48-.54*a,(.82-.22*a)*fade,0)
      if(rand()<.31)dot(x,y,z,.025,17,.037*fade,0,1)
    }
    arc([L,Y,L,Y+88-12*a,B-73,H,B,H],420,solid)
    arc([L,Y,L,Y-88*k,m-47*k,n+74*k,m,n],Math.ceil(435*k),(x,y,u)=>solid(x,y,u,1-.83*Math.sin(1.88*u)*(.72+.28*a)))
    // Upper return, deep behind the central fold.
    arc([m,n,m+104-104*a*a,n-149+173*a*a,799-280*a*a,34+260*a*a,635-105*a,235+77*a],Math.ceil(555-403*a**3),(x,y,u)=>{
      const broken=Math.max(0,Math.min(1,(x-592)/132+.04*sin(12*u)))
      const dust=rand()<broken*.78
      if(dust&&rand()<.45)return
      dot(x+(dust?bell()*4:0),y+(dust?bell()*4:0),mix(z,34,u*u),.025+broken**2*.98,
        dust?.5+rand()*1.45:2.08,.54*(1-.23*broken),broken*.15)
      if(rand()<.16)dot(x,y,mix(z,34,u*u),.05+broken**2*.94,14,.035,broken*.15,1)
    })
    // Lower return, curves continue into progressively more diffuse particles.
    const ex=650+74*k,ey=256-73*k
    arc([B,H, B+121+45*k,H,ex+164+77*k,ey+12,ex,ey],585,(x,y,u)=>{
      const fuzz=Math.min(1,Math.max(0,(x-698)/159))
      const dust=rand()<fuzz*1.08
      if(dust&&rand()<.5)return
      const f=dust?1+fuzz**3*20:0
      dot(x+bell()*f,y+bell()*f,z,.037+fuzz*.51, dust?.7+rand()*1.38:2.09,.57-.22*fuzz,fuzz*.19)
      if(rand()<.23)dot(x,y,z,.04+fuzz*.44,17,.032,fuzz*.19,1)
    })
    arc([ex,ey,599,ey+4,550,286,532,311],235,(x,y,u)=>{
      const fuzz=(1-u)*k
      dot(x+fuzz*bell()*7,y+fuzz*bell()*7,mix(z,34,u),.05+fuzz*.33,1.85,.35,fuzz*.15)
    })
  }
  // Turbulent ribbons. A narrow caustic and a broad cloud share each spine.
  const trails=[
    [532,311, 670,193, 698,239, 777,145, 849,74, 863,218, 979,133, 1041,88,1110,102,1155,20],
    [562,286, 695,186, 718,239, 787,201, 888,190, 891,319, 992,207,1048,150,1100,174,1170,99],
    [597,493, 704,454, 723,347, 831,324,929,313,913,252,1010,222,1062,210,1097,180,1149,128],
    [612,487, 736,414, 809,452, 931,315,984,257,975,192,1077,127,1110,112,1138,101,1194,53],
    [43,550,200,550,268,471,395,501,495,524,483,433,580,472,641,496,687,459,746,420]
  ]
  trails.forEach((path,k)=>{
    const count=[8200,6350,5700,3850,1450][k]
    for(let seg=0;seg<3;seg++)arc(path.slice(seg*6,seg*6+8),count,(x,y,s)=>{
      const u=(seg+s)/3, tails=k===4
      const f=tails?.49:Math.min(1,Math.max(0,(x-559)/314))
      const type=rand(),mist=type<.43,far=type<.13
      const scale=(far?165:mist?54:2+6*s*s+5*f*f)*(.18+.95*f)
      const depth=bell()*scale
      const intensity=(k===0?1:k===1?.57:k===2?.78:k===3?.47:.78)
      const cat=far?rand()**3:rand()
      const life=Math.min(1,u*8)*(tails?.6:1)
      const tint=tails?Math.max(.06,1.2-u):f*f*(3-2*f)
      const r=(far?.55+2.35*cat:.68+cat*1.1)
      const X=x+bell()*scale*.56,Y=y+depth
      dot(X,Y,depth+sin(u*5+k)*46+34*(1-f),tint,r,(mist?.43:.46)*intensity*life*(.4+cat),.10+f*(mist?.89:.32)+Math.abs(depth)*.012)
      if(rand()<.129&&!far)dot(X,Y,depth+sin(u*5+k)*46,tint,rand()*19+9,.029*life*intensity,.1+f*.58,1)
    })
  })
  for(let i=0;i<2700;i++){
    const u=rand()
    dot(586+u*568,78+rand()*381-53*u,120*bell(),u,rand()*1.86+.35,rand()*.44,1.8)
  }
  // Cubic splines on the 1672 x 941 reference grid, sampled as layered surf.
  const ribbons=[
    [1,0,[-150,742,210,680,278,796,504,723,695,710,760,601,864,589,1032,487,1062,531,1157,307,1232,139,1272,274,1392,181,1550,87,1645,103,1870,-50]],
    [.95,1,[-150,697,15,614,129,754,324,702,544,624,589,651,685,631,852,527,989,655,1193,479,1360,264,1430,431,1540,364,1710,236,1722,304,1890,269]],
    [.74,1,[-150,706,64,621,141,725,256,719,470,667,571,850,818,633,983,477,1012,581,1128,362,1253,66,1276,395,1473,351,1645,292,1743,162,1900,159]],
    [.64,2,[-150,866,214,753,250,889,568,774,762,721,846,646,958,577,1125,492,1217,705,1388,583,1629,397,1621,551,1900,394]],
    [.55,1,[-150,808,130,634,221,730,361,757,505,814,573,727,720,697,873,659,926,854,1110,686,1310,499,1516,754,1870,436]],
    [.49,1,[-150,657,95,606,173,734,350,662,477,581,464,708,592,568,687,509,691,665,866,480,1030,355,1186,541,1370,232,1554,125,1661,247,1880,17]],
    [.68,3,[-150,732,92,725,190,923,495,805,676,732,766,832,907,796,1130,734,1269,859,1463,693,1640,600,1722,568,1870,572]],
    [.47,4,[-150,727,74,765,205,785,382,869,589,944,692,741,938,850,1124,994,1354,881,1543,757,1739,598,1793,675,1900,494]]
  ]
  for(let i=0;i<data.length;i+=17){
    const k=Math.floor(rand()**1.32*ribbons.length)
    const [brightness,tint,line]=ribbons[k]
    const u=rand()*(line.length-2)/6,j=6*Math.floor(u),v=u%1
    const sample=o=>cubic(line[j+o],line[j+o+2],line[j+o+4],line[j+o+6],v)
    let x=sample(0),y=sample(1)
    const strength=Math.max(.22,Math.min(1,(x-320)/525))
    const chance=rand(),fog=chance<.158,far=chance>.925,sharp=chance<.38
    const spread=far?220:sharp?4:58
    const delta=(bell()+(!sharp&&!far?.28*Math.sin(x*.015+k*2):0))*spread*(.48+strength*.78)
    const front=k>=6
    const glitter=rand()**4
    let size=fog?17+rand()*33:far?1.12+glitter*2.2:.82+rand()*1.56
    let power=brightness*(fog?.043:far?.23+.78*glitter:(sharp?.42:.25)*(.7+glitter*3))
    if(front){
      size=k===6?2+rand()**3*11:10+rand()*24
      power=brightness*(k===6?.42:.082)*(.26+rand())
    }
    const aqua=tint===2||(tint===4&&x<280)||(!tint&&rand()<.53)
    const ink=aqua?[.18,1,.94]:tint===1||front?[.49,.76,1]:[.66,.89,1]
    // Fan individual filaments out between neighbouring crests.
    const thread=Math.floor(rand()*18)/17
    if(!far&&chance>.045&&chance<.72){
      y+=thread*thread*(22+48*Math.sin(x*.008+k*2.2)+25*Math.sin(x*.019+k))
    }
    if(k===0) power*=Math.max(.025,Math.min(1,(1530-x)/300))
    if(k===7) power*=Math.max(.15,1-x/980)
    if(k===3||k===5)power*=.7
    if(k===1)power*=1.25
    data[i]=(x+bell()*spread*.42)/1.52
    data[i+1]=(y+delta)/1.52
    data[i+2]=30*bell()
    data[i+9]=ink[0];data[i+10]=ink[1];data[i+11]=ink[2]
    data[i+12]=power*(.58+.42*strength)
    data[i+13]=size
    data[i+14]=.08+Math.abs(delta)*.008
    data[i+16]=Number(fog||front)
  }
  // Sample the strokes directly, keeping each point paired with its original path.
  function bowl(x,y,cx,cy,r){
    return (Math.max(0,x-cx)**2+(y-cy)**2)<=r*r
  }
  function glyph(x,y){
    if(x<160){
      const outer=bowl(x,y,96,49,49)||bowl(x,y,106,136,54)
      const hole=x>46&&(bowl(x,y,81,56,19)||bowl(x,y,89,132,21))
      return outer&&!hole
    }
    return (x>=204&&x<=252)||(x>=296&&(y<=43||(x>=354&&x<=402)))
  }
  const stride=20,points=new Float32Array(data.length/17*stride)
  for(let i=0,j=0;i<data.length;i+=17,j+=stride){
    for(let k=0;k<17;k++)points[j+k]=data[i+k]
    let x,y
    do{x=rand()*460;y=rand()*190}while(!glyph(x,y))
    const drift=rand()**8
    const scatter=1.4+drift*drift*92
    points[j+17]=x-230+bell()*scatter
    points[j+18]=y-95+bell()*scatter
    points[j+19]=drift
  }
  let target=0,blend=0,speed=0,bx,by,unit
  // Measure movement from a fixed resting point, so slow sweeps also reset dwell.
  const dwellMs=1000
  let anchorX=0,anchorY=0,gatherAt=Infinity
  function stepLetters(dt,ms){
    if(!target && ms>=gatherAt){
      target=1
      dt=Math.min(dt,(ms-gatherAt)/1000)
    }
    // Critically damped motion, preserving velocity on rapid re-entry.
    const omega=target?5.05:6.4,dx=blend-target,k=speed+omega*dx,e=Math.exp(-omega*dt)
    blend=target+(dx+k*dt)*e
    speed=(speed-k*omega*dt)*e
    if(Math.abs(dx)<.00005&&Math.abs(speed)<.0005){blend=target;speed=0}
  }
  data.length=0
  let canvas=surface,draw,renderer,paused=matchMedia('(prefers-reduced-motion: reduce)').matches
  const wakeField=createWake()
  let clock=0,scroll=0,goal=initial,motion=[0,1,2].map(i=>Number(i===initial)),last=0,raf=0
  let tilt=0,scale,ox,oy,dpr,box,active=true,force=true
  const vertex=`
    precision highp float;
    attribute vec3 loopPos,wavePos,orbPos,letter;
    uniform vec4 word;
    attribute vec4 light,detail;
    uniform vec3 modes;
    uniform vec4 rect;
    uniform sampler2D wakeTex;
    uniform vec4 grid;
    uniform vec2 size;
    uniform float time,depart;
    varying vec4 ink;
    void main(){
      float r=detail.x, flex=detail.y, seed=detail.z;
      vec3 p=loopPos*modes.x+wavePos*modes.y+orbPos*modes.z;
      float t=time, x=p.x, y=p.y;
      float turn=.14*sin(t*.64)+modes.z*1.5*sin(t*.24);
      float c=cos(turn),s=sin(turn);
      p.x=762.+(x-762.)*c+p.z*s;
      p.z=p.z*c-(x-762.)*s;
      float a=.034*sin(t*.78);
      p.xy+=vec2(-(y-260.)*a,(x-730.)*a)+vec2(6.*sin(.87*t+y*.01),9.*sin(.68*t+x*.009));
      float flow=sin(.022*x-1.32*t+.008*y)+.47*sin(.034*x+.014*y-1.73*t);
      p.y+=modes.x*6.*sin(.016*x+.021*y-1.16*t);
      p.y+=flex*(17.*flow+sin(seed*312.+1.12*t)*7.);
      p.x+=flex*(10.*cos(.02*y+t)+sin(seed*152.+.75*t)*12.);
      p.xy+=modes.y*vec2(20.*cos(t+y*.015),29.*sin(t*1.1+x*.012));
      float space=1.-dot(modes,modes);
      p.xy+=space*vec2(cos(seed*244.),sin(seed*244.))*140.;
      float tilt=rect.w*modes.y;
      vec2 rel=p.xy-vec2(682.,295.);
      p.xy+=vec2(rel.x*(cos(tilt)-1.)-rel.y*sin(tilt),rel.y*(cos(tilt)-1.)+rel.x*sin(tilt));
      vec2 uv=((p.xy-vec2(0.,grid.w))/grid.z+.5)/grid.xy;
      vec4 encoded=texture2D(wakeTex,uv);
      vec2 shift=(encoded.xz*256.+encoded.yw)*(255./512.)-64.;
      float proximity=min(1.,length(shift)/18.);
      p.xy+=shift*(1.+min(flex,1.5));
      p.xy+=depart*vec2((seed-.5)*520.,-100.-220.*fract(seed*517.));
      vec2 px=p.xy*rect.x+rect.yz;
      float u=word.w;
      float m=u+u*(1.-u)*(.88-1.76*seed);
      float drift=letter.z;
      vec2 dest=word.xy+word.z*(letter.xy+(.75+drift*15.)*vec2(sin(t*1.6+seed*734.),cos(t*1.3+seed*432.))+shift*.21);
      dest+=depart*rect.x*vec2((seed-.5)*520.,-100.-220.*fract(seed*517.));
      px=mix(px,dest,m)+word.z*m*(1.-m)*vec2(158.*sin(seed*204.),210.*cos(seed*204.));
      gl_Position=vec4(2.*px.x/size.x-1.,1.-2.*px.y/size.y,0.,1.);
      float twinkle=1.+min(1.,flex)*.48*sin(t*(1.+fract(seed*73.)*2.)+seed*384.);
      float beam=pow(max(0.,cos(t*1.45-.021*x-.011*y)),12.);
      float radius=max(1.25,rect.x*r*(1.+.21*proximity+.07*beam));
      gl_PointSize=mix(radius,max(1.25,word.z*(1.+seed*1.22)),m);
      float power=light.a*(.28+.72*modes.x)*twinkle*(1.+beam*.24+.20*proximity)*(1.-depart);
      vec3 rgb=light.rgb;
      rgb=mix(rgb,vec3(.11,.18,.39)+vec3(.045,.16,.56)*light.r,modes.y);
      rgb=mix(rgb,mix(vec3(.2,.11,.25),vec3(.98,.49,.02),light.r),modes.z);
      float tone=smoothstep(-168.,190.,letter.x+letter.y*.65+60.*sin(seed*436.));
      vec3 pigment=mix(vec3(.15,.93,.84),vec3(.44,.69,.93),tone);
      pigment=mix(pigment,mix(vec3(.12,.27,.97),vec3(.04,.07,.22),tone),modes.y);
      pigment=mix(pigment,mix(vec3(.98,.42,.01),vec3(.26,.08,.19),tone),modes.z);
      float density=(.23+.16*sin(seed*211.+t*1.8))*(1.-drift*.55)*(1.-depart);
      ink=vec4(mix(rgb,pigment,m),mix(power,density,m)*(detail.w>.5?-.42:1.12));
    }`
  const fragment=`
    precision mediump float;
    varying vec4 ink;
    void main(){
      vec2 p=gl_PointCoord*2.-1.;
      float q=dot(p,p);
      float fall=ink.w<0.?exp(-4.*q):1.-smoothstep(.04,1.,q);
      gl_FragColor=vec4(ink.rgb,min(1.,abs(ink.w)*fall));
    }`
  function gpu(){
    const gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,powerPreference:'low-power'})
    if(!gl||!gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS))return null
    const program=gl.createProgram()
    for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(type)
      gl.shaderSource(shader,src);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
      gl.attachShader(program,shader)
    }
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW)
    let offset=0
    for(const [name,n] of [['loopPos',3],['wavePos',3],['orbPos',3],['light',4],['detail',4],['letter',3]]){
      const i=gl.getAttribLocation(program,name)
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,4*stride,offset*4);offset+=n
    }
    const U=Object.fromEntries(['word','modes','rect','grid','wakeTex','size','time','depart'].map(k=>[k,gl.getUniformLocation(program,k)]))
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,wakeField.cols,wakeField.rows,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    gl.uniform1i(U.wakeTex,0)
    gl.uniform4f(U.grid,wakeField.cols,wakeField.rows,wakeField.step,wakeField.top)
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE)
    gl.clearColor(0,0,0,1)
    return ()=>{
      gl.viewport(0,0,canvas.width,canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform3fv(U.modes,motion);gl.uniform1f(U.time,clock);gl.uniform1f(U.depart,scroll)
      wakeField.upload(gl);gl.uniform2f(U.size,canvas.width,canvas.height)
      gl.uniform4f(U.rect,scale,ox,oy,tilt)
      gl.uniform4f(U.word,bx,by,unit,blend)
      gl.drawArrays(gl.POINTS,0,points.length/stride)
    }
  }
  // Software rasterizer for browsers with hardware acceleration disabled.
  function cpu(){
    const ctx=canvas.getContext('2d',{alpha:false})
    let frame
    return ()=>{
      const w=canvas.width,h=canvas.height
      if(!frame||frame.width!==w||frame.height!==h)frame=ctx.createImageData(w,h)
      const buf=frame.data
      new Uint32Array(buf.buffer).fill(0xff000000)
      const [a,b,c]=motion,t=clock,angle=.14*sin(t*.64)+c*1.5*sin(t*.24),C=cos(angle),S=sin(angle),rot=.034*sin(t*.78)
      const ct=cos(tilt*b),st=sin(tilt*b)
      const split=140*(1-a*a-b*b-c*c)
      for(let i=0;i<points.length;i+=stride){
        const x=points[i]*a+points[i+3]*b+points[i+6]*c,y=points[i+1]*a+points[i+4]*b+points[i+7]*c
        const z=points[i+2]*a+points[i+5]*b+points[i+8]*c,f=points[i+14],seed=points[i+15]
        let X=762+(x-762)*C+z*S-(y-260)*rot+6*sin(.87*t+y*.01)
        let Y=y+(x-730)*rot+9*sin(.68*t+x*.009)
        Y+=a*6*sin(.016*x+.021*y-1.16*t)
        if(f){
          X+=f*(10*cos(.02*y+t)+sin(seed*152+.75*t)*12)
          Y+=f*(17*(sin(.022*x-1.32*t+.008*y)+.47*sin(.034*x+.014*y-1.73*t))+sin(seed*312+1.12*t)*7)
        }
        if(b){X+=b*20*cos(t+y*.015);Y+=b*29*sin(t*1.1+x*.012)}
        if(split>.01){X+=split*cos(seed*244);Y+=split*sin(seed*244)}
        if(tilt&&b){const dx=X-682,dy=Y-295;X=682+dx*ct-dy*st;Y=295+dx*st+dy*ct}
        let proximity=0,sx=0,sy=0
        if(!wakeField.resting){
          const shift=wakeField.at(X,Y),weight=1+Math.min(f,1.5)
          sx=shift[0];sy=shift[1]
          X+=shift[0]*weight;Y+=shift[1]*weight
          proximity=Math.min(1,sqrt(shift[0]*shift[0]+shift[1]*shift[1])/18)
        }
        X=(X+scroll*(seed-.5)*520)*scale+ox;Y=(Y-scroll*(100+220*(seed*517%1)))*scale+oy
        const m=blend+blend*(1-blend)*(.88-1.76*seed),drift=points[i+19]
        if(m){
          const dx=bx+unit*(points[i+17]+(.75+drift*15)*sin(t*1.6+seed*734)+sx*.21)+scroll*scale*(seed-.5)*520
          const dy=by+unit*(points[i+18]+(.75+drift*15)*cos(t*1.3+seed*432)+sy*.21)-scroll*scale*(100+220*(seed*517%1))
          X=mix(X,dx,m)+unit*m*(1-m)*158*sin(seed*204)
          Y=mix(Y,dy,m)+unit*m*(1-m)*210*cos(seed*204)
        }
        if(X<1||Y<1||X>=w-2||Y>=h-2)continue
        const beam=Math.pow(Math.max(0,cos(t*1.45-.021*x-.011*y)),12)
        let size=points[i+13],energy=points[i+12]*(.28+.72*a)*(1-scroll)*(1+beam*.24+.2*proximity)*(1+Math.min(f,1)*.48*sin(t*1.8+seed*384))
        const r=points[i+9],g=points[i+10],blue=points[i+11]
        const red=255*mix(mix(r,.11+.045*r,b),.2+.78*r,c)
        const green=255*mix(mix(g,.18+.16*r,b),.11+.38*r,c)
        const bl=255*mix(mix(blue,.39+.56*r,b),.25-.23*r,c)
        if(m){
          size=mix(size,unit/scale*(1+seed*1.22),m)
          energy=mix(energy,(.23+.16*sin(seed*211+t*1.8))*(1-drift*.55)*(1-scroll),m)
        }
        const radius=Math.max(1.05,size*scale*.5*(1+.21*proximity+.07*beam)),rad2=radius*radius
        const power=energy*Math.min(1,(size*scale)**2*.39)
        const halo=points[i+16],lo=Math.max(0,Math.ceil(X-radius)),hi=Math.min(w-1,X+radius)
        for(let row=Math.max(0,Math.ceil(Y-radius));row<h&&row<Y+radius;row++){
          const k=(row-Y)**2
          for(let col=lo;col<=hi;col++){
            const d=1-((col-X)**2+k)/rad2
            if(d<=0)continue
            const n=(row*w+col)*4,val=Math.min(1,power*(halo?.42*d*d*d:1.12*d))
            buf[n]+=val*red;buf[n+1]+=val*green;buf[n+2]+=val*bl
          }
        }
      }
      ctx.putImageData(frame,0,0)
    }
  }
  function fit(){
    box=canvas.getBoundingClientRect()
    dpr=renderer==='gpu'?Math.min(2.35,Math.max(devicePixelRatio,1850/box.width)):Math.min(2,1450/box.width,Math.sqrt(1650000/(box.width*box.height)))
    canvas.width=Math.round(box.width*dpr);canvas.height=Math.round(box.height*dpr)
    compose()
    force=true;wake()
  }
  // Scale the artwork around its visual centre, independently of the type.
  function compose(){
    const compact=innerWidth<=760&&innerHeight>=innerWidth
    bx=canvas.width*(compact?.5:.717)
    by=canvas.height*(compact?.705:.534)
    unit=Math.min(canvas.width*(compact?.88:.476)/460,canvas.height/315)
    tilt=compact?-.34:0
    const [loop,wave,orb]=motion
    const w=canvas.width,h=canvas.height
    if(compact){
      scale=Math.min(w/(loop*421+wave*390+orb*402),h/700)
      ox=w*.52-(loop*649+wave*682+orb*770)*scale
      oy=h*.724-(loop*286+wave*295+orb*262)*scale
    }else{
      scale=Math.min(w/(loop*923+wave*890+orb*733),h/(loop*556+wave*520+orb*485))
      ox=w*.72-(loop*716+wave*742+orb*765)*scale
      oy=h*.538-(loop*282+wave*253+orb*267)*scale
    }
      const ts=compact?Math.max(w/705,h/1150):Math.max(w/1100,h/674)
    scale=mix(scale,ts,loop)
    ox=mix(ox,w*(compact?.718:.732)-802*ts,loop)
    oy=mix(oy,h*(compact?.698:.608)-376*ts,loop)
  }
  function fallback(){
    const replacement=canvas.cloneNode()
    canvas.replaceWith(replacement);canvas=replacement
    renderer='cpu';draw=cpu();fit()
  }
  function wake(){
    if(!raf&&active&&!document.hidden)raf=requestAnimationFrame(frame)
  }
  function frame(ms){
    raf=0
    if(!active||document.hidden)return
    if(last&&ms-last<(renderer==='gpu'?15:32)){wake();return}
    const dt=last?Math.min(.06,(ms-last)/1000):.016
    last=ms
    if(!paused){clock+=dt;stepLetters(dt,ms)}
    let moving=false
    for(let i=0;i<3;i++){
      const d=Number(i===goal)-motion[i]
      if(Math.abs(d)>.0005){motion[i]+=d*(1-Math.exp(-dt*4));moving=true}else motion[i]=Number(i===goal)
    }
    if(!paused)wakeField.advance(dt)
    if(!paused||moving||force){compose();draw()}
    force=false
    if(!paused||moving)wake()
  }
  function sync(){
    active=!document.hidden&&surfaceHost.getBoundingClientRect().bottom>0
    last=0;force=true;wake()
  }
  const surfaceHost=canvas.parentNode
  function scrollScene(){
    const b=surfaceHost.getBoundingClientRect()
    scroll=paused?0:Math.max(0,Math.min(1,-b.top/b.height))**1.55
    const now=b.bottom>0
    if(active!==now){active=now;last=0}
    if(active)wake()
  }
  function release(){gatherAt=Infinity;target=0;wakeField.release()}
  function hover(e){
    if(paused||e.target.closest('a,button'))return release()
    const b=canvas.getBoundingClientRect()
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)return release()
    const rx=(e.clientX-b.left)/b.width,ry=(e.clientY-b.top)/b.height
    if(tilt?ry<.46:rx<.425)return release()
    const tolerance=target?14:e.pointerType==='touch'?10:6
    if(gatherAt===Infinity||Math.hypot(e.clientX-anchorX,e.clientY-anchorY)>tolerance){
      anchorX=e.clientX
      anchorY=e.clientY
      gatherAt=performance.now()+dwellMs
      target=0
    }
    wakeField.steer(((e.clientX-b.left)*dpr-ox)/scale,((e.clientY-b.top)*dpr-oy)/scale)
  }
  surfaceHost.addEventListener('pointermove',hover)
  surfaceHost.addEventListener('pointerdown',hover)
  surfaceHost.addEventListener('pointerup',e=>{if(e.pointerType==='touch')release()})
  surfaceHost.addEventListener('pointerleave',release)
  surfaceHost.addEventListener('pointercancel',release)
  window.addEventListener('pointerout',e=>{if(!e.relatedTarget)release()})
  window.addEventListener('blur',release)
  window.addEventListener('scroll',release,{passive:true})
  window.addEventListener('resize',release)
  document.addEventListener('visibilitychange',release)
  try{draw=gpu()}catch{draw=null}
  if(!draw)fallback()
  else {renderer='gpu';canvas.addEventListener('webglcontextlost',fallback,{once:true});fit()}
  addEventListener('resize',fit)
  addEventListener('scroll',scrollScene,{passive:true})
  document.addEventListener('visibilitychange',sync)
  return {
    get paused(){return paused},
    select(i){release();goal=i;if(paused)motion=[0,1,2].map(j=>Number(j===goal));sync()}
  }
}
