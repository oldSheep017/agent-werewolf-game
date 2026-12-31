// Run with node --import tsx scripts/cast-cels.mjs and sharp 0.34 installed.
// Coordinates in the two original 3x2 sheets, relative to the top left of each cell.
import sharp from "sharp";
import {layouts} from "../client/src/face-layout.ts";
const faces={
 wendy:["#f6a272",[277,215,14,0],[242,169,21,10],[308,169,21,10]],
 sean:["#ffcd9e",[261,247,15,0],[229,192,17,8],[291,192,17,8]],
 tracy:["#ffe4be",[265,247,15,0],[228,219,15,15],[296,219,15,15]],
 luke:["#ffcf94",[316,209,26,0],[262,141,17,11,"#965336"],[328,139,16,11,"#965336"]],
 bella:["#ffdfac",[268,233,32,0],[229,192,23,21],[306,181,22,20]],
 jessie:["#ee9158",[279,223,16,0],[238,170,21,10],[311,169,21,10]],
 hugh:["#292538",[339,228,34,14],[269,175,24,10,"#323454"],[341,160,12,10,"#323454"]],
 susan:["#ff7733",[374,200,7,-30],[335,190,18,9]],
 lindsay:["#ffcb9f",[219,233,12,-8],[180,188,11,11],[244,171,18,12]],
 gavin:["#928583",[323,235,77,0],[284,172,24,9],[380,183,18,10]],
 allen:["#ffe3b9",[281,271,13,-8],[231,199,25,9],[307,199,15,9]],
 joey:["#ffcf9f",[302,203,8,-24],[258,176,16,15,"#df8d56"],[303,163,8,14,"#df8d56"],[136,279,10,15,"#ffe4b9"],[192,281,18,16,"#ffe4b9"],[308,306,19,19,"#bfa8ae"],[366,294,11,17,"#bfa8ae"]],
};

// Source art cells have irregular gutters, especially around the beak and eyebrows.
const mouthRows=[[0,225,427,617,827,1030,1254],[0,256,466,651,896,1067,1254]];
const eyeRows=[
 [0,229,408,608,780,984,1160,1353,1536],
 [0,215,412,607,791,989,1176,1360,1536],
 [0,262,456,649,815,1012,1180,1367,1536],
 [0,223,404,597,767,966,1153,1334,1536],
];
const eyeColumns=[
 [[0,176,341],[341,520,690],[690,862,1024]],
 [[0,171,342],[342,505,672],[672,848,1024]],
 [[0,218,390],[390,630],[630,828,1024]],
 [[0,188,350],[350,538,700],[700,882,1024]],
];
const folder="client/public/cast/";
const transparent={r:0,g:0,b:0,alpha:0};
const blank=(width,height)=>sharp({create:{width,height,channels:4,background:transparent}});
const sheets=new Map();
async function crop(name,x,y,right,bottom){
  if(!sheets.has(name))sheets.set(name,await sharp("assets/cast/cels/"+name+".png").ensureAlpha().raw().toBuffer({resolveWithObject:true}));
  const {data,info}=sheets.get(name);
  // Ignore translucent specks outside the actual painted parts.
  let l=right,r=x,t=bottom,b=y;
  for(let j=y;j<bottom;j++)for(let i=x;i<right;i++){
    if(data[(j*info.width+i)*4+3]<115)continue;
    l=Math.min(l,i);r=Math.max(r,i);t=Math.min(t,j);b=Math.max(b,j);
  }
  if(l>=r||t>=b)throw Error("Missing cel in "+name);
  return sharp(data,{raw:info}).extract({left:l,top:t,width:r-l+1,height:b-t+1});
}
async function place(img,x,y,width,height,angle=0){
  const {data,info}=await img.resize(Math.round(width),height?Math.round(height):null,{fit:"fill"})
    .rotate(angle,{background:transparent}).png().toBuffer({resolveWithObject:true});
  return {input:data,left:Math.round(x-info.width/2),top:Math.round(y-info.height/2)};
}
// A soft matte hides the ink of the resting face under each replacement cel.
// It never supplies any facial linework, which comes entirely from the source PNGs.
function matte(x,y,w,h,color){
  const width=Math.ceil(w*2),height=Math.ceil(h*2);
  const rgb=Buffer.from(color.slice(1),"hex");
  const input=Buffer.alloc(width*height*4);
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const distance=Math.hypot((i-w)/w,(j-h)/h);
    const k=4*(j*width+i);
    rgb.copy(input,k);
    input[k+3]=Math.round(255*Math.min(1,Math.max(0,(1-distance)*4)));
  }
  return {input,raw:{width,height,channels:4},left:Math.round(x-w),top:Math.round(y-h)};
}
async function mouth(slug,n,frame){
  const [skin,[x,y,w,a]]=faces[slug];
  const sheet=Math.floor(n/6), row=n%6, ys=mouthRows[sheet];
  const xs=[0,254,498,760,982,1254];
  const img=await crop("mouth"+sheet,xs[frame],ys[row],xs[frame+1],ys[row+1]);
  if(slug==="hugh"){
    // Preserve the original upper beak. Register the painted lower jaw at the hinge.
    const h=[52,75,98,71,62][frame];
    const jaw=await place(img,351,218+h*.24,103,h,19);
    const {data,info}=await sharp(jaw.input).raw().toBuffer({resolveWithObject:true});
    for(let j=0;j<info.height;j++)for(let i=0;i<info.width;i++){
      const dx=i+jaw.left-310;
      if(j+jaw.top<218+.005*dx*dx) data[(j*info.width+i)*4+3]=0;
    }
    return [{...jaw,input:data,raw:info}];
  }
  if(slug==="gavin"){
    const h=[26,39,55,45,34][frame];
    return [await place(img,321,234+h*.14,164,h)];
  }
  if(slug==="susan")return [matte(373,199,9,13,skin),await place(img.flop(),374,200,18,[15,20,24,20,17][frame],-18)];
  const scale=slug==="joey" ? .62:slug==="luke"?1.3:1;
  const h=[6,14,23,18,10][frame]*scale;
  const width=w*[1.9,2.05,2.15,1.04,2.3][frame];
  return [matte(x,y,w*1.36,slug==="bella"?11:8,skin),await place(img,x,y+h*.22,width,h,a)];
}
async function eyes(slug,n,row){
  const [skin,,...points]=faces[slug];
  const sheet=Math.floor(n/3),ys=eyeRows[sheet],xs=eyeColumns[sheet][n%3];
  const layers=[];
  for(const [i,[x,y,w,h,color=skin]] of points.entries()){
    const side=i%2;
    const img=await crop("eyes"+sheet,xs[side],ys[row],xs[side+1],ys[row+1]);
    const shut=row===0||row===7;
    const button=slug==="bella";
    const tall=["tracy","joey"].includes(slug);
    const wide=slug==="gavin"||slug==="hugh";
    if(slug==="allen" || slug==="jessie" || slug==="luke") layers.push(matte(x,y-h*1.9,w*1.24,h*1.14,color));
    const height=button?54:tall?(shut?2.2:3.3)*h:wide?h*3.8:h*(row===4?3.8:3.1);
    const width=w*(wide?2.65:button?2.34:tall?2.32:2.6);
    layers.push(matte(x,y-1,w*1.39,h*1.57,button?(side?"#38304a":"#ffe5be"):color));
    layers.push(await place(img,x,y-height*(button ? .13 : shut ? .32 : wide ? .27 : .21),width,height));
  }
  return layers;
}
async function atlas(slug,kind,cells,columns,height){
  const layers=cells.flatMap((cell,i)=>cell.map(layer=>({...layer,
    left:layer.left+i%columns*512,top:layer.top+Math.floor(i/columns)*height})));
  await blank(columns*512,2*height).composite(layers).webp({lossless:true}).toFile(folder+"faces/"+slug+"-"+kind+".webp");
}
for(const [n,slug] of Object.keys(faces).entries()){
  // These redesigned animal portraits have their own faces; never overwrite them with the old cels.
  if(["joey", "sean", "lindsay", "jessie"].includes(slug)) continue;
  const {height}=layouts[slug];
  const parts=[[]],moods=[[]],accents=[];
  for(let f=0;f<5;f++)parts.push(await mouth(slug,n,f));
  for(let row=0;row<8;row++){
    const art=await eyes(slug,n,row);
    if(row<7)moods.push(art);
    if(row>=6)parts.push(art);
  }
  const [x,y,w]=faces[slug][2];
  for(let i=0;i<4;i++){
    const left=i%2*627,top=Math.floor(i/2)*627;
    const fx=await crop("effects",left,top,left+627,top+627);
    accents.push([await place(fx,x-w-22,y-(i===0?0:33),[15,32,19,30][i])]);
  }
  await atlas(slug,"parts",parts,4,height);
  await atlas(slug,"expressions",moods,4,height);
  await atlas(slug,"effects",accents,2,height);
  for(const [kind,layers] of [["night",parts[7]],["speaking",parts[2]],["bust",parts[2]]]){
    const img=sharp(folder+slug+"-idle-bust.webp");
    if(kind!=="bust")img.flatten({background:"#36334a"});
    await img.composite(layers).webp({quality:96}).toFile(folder+slug+"-"+kind+".webp");
  }
}
