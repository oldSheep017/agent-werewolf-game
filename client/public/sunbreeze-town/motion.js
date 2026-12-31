// Shared by the market and character book. Each sprite cell measures 192 px.
  export const townMotion = [
    {
      key:'tracy', columns:3, cells:[0,1,2,3,4,5,4,5],
      ends:[1.36,1.68,1.91,2.47,2.88,3.14,3.48,4.46],
      x:558, y:794, anchor:[88,185], size:128,
      shadow:[47,62,76,64,43],
    },
    {
      key:'wendy', columns:4, cells:[0,1,2,3,4,5,6,7],
      ends:[.91,1.4,1.86,2.95,3.64,4.12,4.69,5.86],
      x:1338, y:815, anchor:[110,183], size:218,
      shadow:[87,117,129,112,80],
    },
    {
      key:'susan', columns:4, cells:[0,1,2,3,4,5,6,7],
      ends:[.55,1.03,1.54,1.84,2.35,2.83,3.34,3.64],
      x:998, y:506, anchor:[89,181], size:150,
      shadow:[79,97,105,96,74],
    },
    {
      // Match Lindsay's 3.6-second loop. She raises her apple just as Luke looks up.
      key:'luke', columns:3, cells:[0,1,0,1,2,3,4,3,4,3,5,2],
      ends:[.29,.54,.78,1.12,1.49,1.72,2.03,2.22,2.52,2.69,3.18,3.6],
      x:194, y:520, anchor:[93,182], size:192, shadow:[],
    },
    {
      key:'hugh', columns:3, cells:[0,5,1,2,3,4,2,3,4,1,5,0],
      ends:[.62,.98,1.23,1.55,1.83,2.22,2.59,2.87,3.18,3.42,3.83,4.26],
      x:1320, y:532, anchor:[107,169], size:172,
      shadow:[53,72,84,73,48],
    },
    {
      key:'gavin', columns:4, cells:[0,1,2,3,4,3,5,6,7],
      ends:[1.18,1.52,1.82,2.12,3.02,3.26,3.56,3.93,5.4],
      x:291, y:806, anchor:[105,166], size:252,
      shadow:[136,169,188,172,128],
    },
    {
      key:'bella', columns:4, cells:[0,1,2,3,4,5,6,7],
      ends:[1.08,1.25,1.36,1.52,1.69,1.81,1.96,2.22],
      x:1132, y:616, anchor:[96,180], size:148,
      shadow:[52,74,83,70,46],
      jump:{start:1.25, duration:.56, height:34},
    },
    {
      key:'allen', columns:3, cells:[0,1,0,2,3,4,5],
      ends:[.92,1.08,1.63,1.86,2.07,2.26,4.15],
      x:451, y:507, anchor:[96,181], size:158,
      shadow:[43,59,69,56,36],
    },
    {
      key:'jessie', columns:3, cells:[0,1,2,3,2,3,4,1,5,0],
      ends:[.94,1.21,1.59,2.02,2.38,2.84,3.15,3.40,3.56,4.6],
      x:651, y:535, anchor:[119,173], size:176,
      shadow:[64,83,97,85,58],
    },
    {
      key:'lindsay', columns:3, cells:[0,1,2,3,4,5],
      ends:[1.16,1.40,1.72,2.49,2.77,3.6],
      x:338, y:544, anchor:[94,177], size:154,
      shadow:[61,81,88,76,50],
    },
    {
      key:'joey', columns:3, cells:[0,1,2,3,4,5],
      ends:[1.55,1.94,2.21,2.61,2.76,4.8],
      x:929, y:834, anchor:[115,167], size:164,
      shadow:[70,96,113,99,69],
    },
    {
      // The sheet faces left toward the bay, so each row reads right to left.
      key:'sean', columns:4, cells:[3,2,1,0,7,6,5,4],
      ends:[1.07,1.22,1.43,1.62,1.84,3.67,4.86,5.02],
      x:1506, y:554, anchor:[98,182], size:144,
      shadow:[68,88,96,74],
    },
  ]
  export const greetings = {
    joey:    {label:'挥挥小钳', line:'嘿，你也喜欢海边吗？', poses:[0,2,3,2,3,4,0], duration:1.8, icon:'spark', color:'#ffcb68'},
    sean:    {label:'抬头问好', line:'等一下，我记个笔记。', poses:[3,2,1,5,5,6,7,3], duration:2.0, icon:'book', color:'#ffe7a1'},
    lindsay: {label:'举起苹果', line:'来，尝尝这个！', poses:[0,1,2,2,3,2,5,0], duration:1.7, icon:'apple', color:'#f76a49'},
    jessie:  {label:'迎风致意', line:'今天是个好天气！', poses:[0,1,2,3,3,4,5,0], duration:1.8, icon:'wind', color:'#c7f4fb'},
    allen:   {label:'亮起烛光', line:'啊，您好！', poses:[0,2,3,4,4,5,1,0], duration:1.8, icon:'flame', color:'#ffb550'},
    bella:   {label:'欢快跳跃', line:'叮铃，欢迎你！', poses:[0,1,2,3,4,5,6,7,0], duration:1.45, icon:'note', color:'#f7c5f5', jump:43},
    gavin:   {label:'举杯示意', line:'坐下来，喝杯茶吧。', poses:[0,1,2,3,4,4,3,5,0], duration:2.3, icon:'flower', color:'#fff2a6'},
    hugh:    {label:'展示信封', line:'有你的来信哦。', poses:[0,1,2,3,3,4,5,0], duration:1.9, icon:'mail', color:'#ffdfb9'},
    luke:    {label:'热情招呼', line:'俺给你留了个苹果！', poses:[0,2,3,4,4,3,5,0], duration:1.9, icon:'heart', color:'#ff9b9b'},
    susan:   {label:'优雅吐泡泡', line:'亲爱的，下午好。', poses:[0,2,3,4,5,6,7,0], duration:2.0, icon:'bubble', color:'#c3f6ff'},
    tracy:   {label:'开心摇摇菌盖', line:'嘿嘿，一起去探险吧！', poses:[0,1,2,3,4,3,2,5,0], duration:1.6, icon:'mushroom', color:'#fcdd77'},
    wendy:   {label:'轻轻摇动花枝', line:'愿你今天心情很好。', poses:[0,2,3,4,5,6,7,0], duration:2.1, icon:'leaf', color:'#deefae'},
  }
