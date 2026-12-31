import type { frameRect } from "./dither";

type Box = ReturnType<typeof frameRect>;
type Point = [number, number];

// Occlusion edges traced on a 640×360 reference. Each layer is solid below
// its skyline: as the sky recedes, nearer layers cover the hidden pixels.
const town: Point[][] = [
  [
    [0, 284],
    [9, 282],
    [13, 296],
    [41, 285],
    [63, 289],
    [82, 279],
    [105, 277],
    [114, 282],
    [139, 271],
    [154, 268],
    [162, 278],
    [166, 278],
    [167, 260],
    [170, 255],
    [172, 276],
    [176, 276],
    [177, 251],
    [179, 276],
    [195, 274],
    [250, 259],
    [640, 260],
  ],
  [
    [0, 195],
    [31, 201],
    [55, 195],
    [77, 198],
    [90, 194],
    [145, 202],
    [180, 195],
    [208, 184],
    [232, 188],
    [234, 171],
    [238, 168],
    [241, 153],
    [244, 166],
    [248, 164],
    [252, 175],
    [261, 169],
    [290, 168],
    [640, 180],
  ],
  [
    [0, 189],
    [40, 196],
    [70, 188],
    [130, 196],
    [164, 188],
    [206, 184],
    [231, 189],
    [236, 168],
    [241, 153],
    [245, 168],
    [248, 164],
    [253, 176],
    [278, 166],
    [640, 180],
  ],
];
const cast: Point[][] = [
  [
    [0, 360],
    [158, 360],
    [181, 347],
    [176, 333],
    [196, 311],
    [204, 296],
    [196, 275],
    [184, 276],
    [176, 263],
    [181, 254],
    [198, 248],
    [188, 239],
    [194, 219],
    [204, 211],
    [219, 211],
    [231, 194],
    [235, 177],
    [230, 167],
    [240, 150],
    [251, 138],
    [263, 122],
    [284, 120],
    [280, 100],
    [285, 89],
    [301, 81],
    [312, 84],
    [321, 97],
    [333, 84],
    [346, 77],
    [362, 80],
    [368, 62],
    [366, 46],
    [378, 29],
    [396, 19],
    [409, 22],
    [418, 40],
    [414, 59],
    [428, 59],
    [431, 34],
    [445, 18],
    [465, 12],
    [483, 22],
    [486, 45],
    [491, 45],
    [494, 19],
    [512, 10],
    [538, 9],
    [554, 23],
    [558, 45],
    [568, 15],
    [586, 3],
    [603, 1],
    [616, 12],
    [620, 51],
    [640, 75],
  ],
  [
    [0, 360],
    [228, 360],
    [252, 330],
    [253, 311],
    [267, 291],
    [262, 280],
    [259, 251],
    [267, 216],
    [266, 192],
    [263, 171],
    [267, 151],
    [273, 134],
    [285, 121],
    [280, 109],
    [295, 101],
    [277, 98],
    [300, 84],
    [290, 78],
    [311, 72],
    [303, 64],
    [335, 61],
    [322, 52],
    [357, 44],
    [367, 23],
    [378, 13],
    [389, 36],
    [401, 43],
    [417, 49],
    [435, 46],
    [429, 64],
    [443, 90],
    [431, 103],
    [418, 120],
    [434, 114],
    [452, 115],
    [460, 98],
    [495, 78],
    [529, 72],
    [554, 45],
    [580, 25],
    [606, 31],
    [625, 50],
    [629, 91],
    [640, 106],
  ],
  [
    [0, 360],
    [225, 360],
    [234, 345],
    [254, 339],
    [254, 315],
    [267, 290],
    [260, 274],
    [258, 250],
    [269, 211],
    [262, 172],
    [268, 148],
    [285, 120],
    [276, 114],
    [299, 100],
    [277, 98],
    [301, 85],
    [290, 79],
    [315, 70],
    [302, 63],
    [337, 59],
    [321, 52],
    [357, 44],
    [375, 13],
    [390, 36],
    [410, 47],
    [436, 46],
    [430, 65],
    [444, 90],
    [430, 104],
    [417, 121],
    [446, 114],
    [464, 113],
    [461, 99],
    [507, 70],
    [526, 50],
    [550, 34],
    [582, 32],
    [604, 41],
    [633, 55],
    [640, 62],
  ],
];

// Foreground silhouettes overlap the ensemble, or the wolf and its companion.
const front: Point[][] = [
  [
    [0, 360],
    [158, 360],
    [181, 347],
    [176, 333],
    [196, 311],
    [204, 296],
    [196, 275],
    [184, 276],
    [176, 263],
    [181, 254],
    [198, 248],
    [188, 239],
    [194, 219],
    [204, 211],
    [219, 211],
    [238, 210],
    [246, 193],
    [254, 174],
    [279, 162],
    [311, 151],
    [344, 157],
    [372, 176],
    [395, 184],
    [403, 160],
    [423, 141],
    [444, 137],
    [459, 130],
    [489, 134],
    [510, 151],
    [516, 176],
    [535, 157],
    [559, 141],
    [587, 141],
    [606, 157],
    [624, 185],
    [640, 206],
  ],
  [
    [0, 360],
    [228, 360],
    [251, 329],
    [253, 299],
    [289, 281],
    [266, 263],
    [278, 244],
    [336, 232],
    [353, 205],
    [391, 167],
    [418, 129],
    [440, 114],
    [462, 115],
    [487, 135],
    [504, 185],
    [505, 214],
    [537, 231],
    [573, 261],
    [598, 304],
    [640, 317],
  ],
  [
    [0, 360],
    [225, 360],
    [254, 336],
    [255, 305],
    [281, 286],
    [313, 279],
    [295, 264],
    [309, 247],
    [348, 244],
    [363, 209],
    [385, 157],
    [420, 122],
    [446, 114],
    [482, 124],
    [505, 151],
    [517, 190],
    [529, 208],
    [564, 211],
    [598, 231],
    [570, 248],
    [584, 284],
    [586, 322],
    [621, 360],
    [640, 360],
  ],
];

export function heroOffsets(scroll: number, height: number, portrait: boolean) {
  // Never reveal the top edge, even when the user jumps directly to a hash.
  const travel = Math.max(0, scroll);
  const limit = Math.max(1, height * (portrait ? 0.34 : 0.43));
  const depth = limit * (1 - Math.exp(-travel / limit));
  return {
    sky: Math.round(depth * 0.91),
    town: Math.round(depth * 0.58),
    ensemble: Math.round(depth * 0.34),
    cast: Math.round(depth * (portrait ? 0.16 : 0.09)),
    leaves: -Math.round(depth * 0.71),
  };
}

// Rasterize once on resize. Use binary alpha so outlines never introduce
// intermediate colors, even around the spires and individual strands of hair.
function stencil(width: number, height: number, box: Box, path: Point[]) {
  const mask = document.createElement("canvas");
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext("2d")!;
  ctx.beginPath();
  ctx.moveTo(box.x, box.y + box.h);
  for (const [x, y] of path)
    ctx.lineTo(box.x + (x * box.w) / 640, box.y + (y * box.h) / 360);
  ctx.lineTo(width, box.y + box.h);
  ctx.fill();
  const bytes = ctx.getImageData(0, 0, width, height).data;
  // Extend occlusion to the bottom, including spaces between loose curls.
  // Otherwise the old silhouette can show through when the layers slide.
  const covered = new Uint8Array(width);
  const ranges: number[] = [];
  let start = -1;
  for (let i = 0; i <= width * height; i++) {
    const x = i % width;
    if (bytes[4 * i + 3] >= 128) covered[x] = 1;
    const inside = i < width * height && covered[x];
    if (inside && start < 0) start = i;
    if (!inside && start >= 0) {
      ranges.push(start, i);
      start = -1;
    }
  }
  return ranges;
}

export function depthComposer(
  ctx: CanvasRenderingContext2D,
  box: Box,
  scene: number,
) {
  const { width, height } = ctx.canvas;
  const village = stencil(width, height, box, town[scene]);
  const ensemble = stencil(width, height, box, cast[scene]);
  const players = stencil(width, height, box, front[scene]);
  const output = ctx.createImageData(width, height);
  const pixels = new Uint32Array(output.data.buffer);
  function overlay(source: Uint32Array, spans: number[], dy: number) {
    const offset = dy * width;
    for (
      let i = 0;
      i < spans.length && spans[i] + offset < pixels.length;
      i += 2
    ) {
      pixels.set(
        source.subarray(
          spans[i],
          Math.min(spans[i + 1], pixels.length - offset),
        ),
        spans[i] + offset,
      );
    }
  }
  return (frame: ImageData, offsets: ReturnType<typeof heroOffsets>) => {
    if (!offsets.sky) return ctx.putImageData(frame, 0, 0);
    const source = new Uint32Array(frame.data.buffer);
    const skip = width * offsets.sky;
    pixels.set(source.subarray(0, skip));
    pixels.set(source.subarray(0, pixels.length - skip), skip);
    overlay(source, village, offsets.town);
    overlay(source, ensemble, offsets.ensemble);
    overlay(source, players, offsets.cast);
    ctx.putImageData(output, 0, 0);
  };
}
