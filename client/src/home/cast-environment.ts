// Match the square gallery artwork. Only the foreground uses viewport-relative coordinates.
type Brush = CanvasRenderingContext2D;
const { sin, cos, PI } = Math;
const tau = PI * 2;

function oval(
  c: Brush,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  stroke = false,
  angle = 0,
) {
  c.beginPath();
  c.ellipse(x, y, w, h, angle, 0, tau);
  if (stroke) {
    c.strokeStyle = color;
    c.stroke();
  } else {
    c.fillStyle = color;
    c.fill();
  }
}
const paths = new Map<string, Path2D>();
function shape(c: Brush, d: string, color: string, outline?: string) {
  let path = paths.get(d);
  if (!path) {
    path = new Path2D(d);
    paths.set(d, path);
  }
  c.fillStyle = color;
  c.fill(path);
  if (outline) {
    c.strokeStyle = outline;
    c.stroke(path);
  }
}
function glint(c: Brush, x: number, y: number, r: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(r, r);
  shape(
    c,
    "M0 -1 Q.1 -.1 .85 0 Q.1 .1 0 1 Q-.1 .1 -.85 0 Q-.1 -.1 0 -1",
    color,
  );
  c.restore();
}
function light(c: Brush, x: number, y: number, r: number, color: string) {
  const bloom = c.createRadialGradient(x, y, 0, x, y, r);
  bloom.addColorStop(0, color + "bd");
  bloom.addColorStop(1, color + "00");
  c.fillStyle = bloom;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}
export function scenery(c: Brush, slug: string, t: number) {
  c.save();
  c.globalCompositeOperation = "screen";
  const flicker = sin(t * 5) * 0.6 + sin(t * 8.3) * 0.4;
  switch (slug) {
    case "wendy":
      light(c, 410, 36, 125 + 20 * sin(t), "#ffe690");
      for (let i = 0; i < 13; i++) {
        c.globalAlpha = 0.16 + 0.13 * sin(t * 1.4 + i);
        oval(
          c,
          410 + 58 * sin(i * 7 + t * 0.4),
          50 + ((i * 47) % 235),
          6 + (i % 4) * 3,
          4 + (i % 3),
          "#fffbb6",
          false,
          -0.6,
        );
      }
      break;
    case "joey":
      light(c, 439, 70, 83 + 9 * flicker, "#ffac39");
      glint(c, 439, 70, 12 + 4 * flicker, "#fff5b8");
      break;
    case "tracy":
      for (let i = 0; i < 5; i++) {
        c.save();
        c.translate(
          410 + 54 * sin(t * 0.52 + i),
          270 + i * 37 + 19 * sin(t * 0.8 + i),
        );
        c.scale(1, 0.26);
        light(c, 0, 0, 115, "#408ace");
        c.restore();
      }
      break;
    case "sean":
      c.translate(465, 229);
      for (let i = 0; i < 3; i++) {
        c.rotate(PI / 3);
        oval(c, 0, 0, 69, 26, "#ffde8399", true);
        glint(
          c,
          69 * cos(t * 0.55 + i * 2),
          26 * sin(t * 0.55 + i * 2),
          6,
          "#fff7b9",
        );
      }
      break;
    case "luke":
      light(c, 102, 66, 85 + 12 * flicker, "#ffae34");
      light(c, 464, 68, 79 - 9 * flicker, "#ff9824");
      light(c, 450, 395, 135 + 24 * flicker, "#f9701e");
      break;
    case "bella":
      c.translate(422, 61);
      c.rotate(0.32 + 0.16 * sin(t * 0.8));
      shape(c, "M-17 0 L-54 325 L62 325 L15 0Z", "#ffd6fd24");
      shape(c, "M-9 0 L-28 323 L-5 323 L0 0Z", "#fff4bc24");
      oval(c, 4, 325, 58, 9, "#ffcce649");
      break;
    case "allen":
      light(c, 210, 65, 82 + 15 * flicker, "#ff8421");
      c.translate(203, 77);
      c.rotate(flicker * 0.14);
      shape(
        c,
        "M-9 5 Q-20 -23 19 -29 Q40 -31 57 -46 Q44 -23 29 -19 Q22 11 -9 5",
        "#ffe46dba",
      );
      break;
    case "hugh":
      for (let i = 0; i < 3; i++) {
        const p = (t / 5 + i / 3) % 1;
        c.globalAlpha = sin(p * PI) * 0.6;
        c.save();
        c.translate(490 - p * 110, 90 + i * 55 + 12 * sin(p * tau));
        c.rotate(-0.35);
        shape(c, "M-52 0 Q-15 -12 49 0 Q-15 -9 -52 0", "#b5d6ff");
        c.restore();
      }
      break;
    case "jessie":
      for (let i = 0; i < 20; i++) {
        const p = (t * 0.66 + i * 0.37) % 1;
        c.globalAlpha = sin(p * PI);
        const x = (i % 2 ? 387 : 53) + ((i * 23) % 65) - 25 * p,
          y = 243 + ((i * 37) % 64) + 3 * sin(t * 3 + i);
        oval(c, x, y, 14, 1, "#c8ffff");
        glint(c, x, y, 6, "#ffffff");
      }
      break;
    case "susan":
      for (let i = 0; i < 3; i++) {
        const p = (t * 0.45 + i / 3) % 1;
        c.globalAlpha = sin(p * PI);
        oval(c, 265, 142, 46 * p, 6 * p, "#c6ffff", true);
        glint(c, 265 + 44 * p, 142, 4, "#fff");
      }
      break;
    case "lindsay":
      light(c, 35, 235, 119 + 18 * flicker, "#ff6011");
      for (let i = 0; i < 4; i++) {
        const p = (t * 0.55 + i * 0.25) % 1;
        c.save();
        c.globalAlpha = 0.35 * sin(p * PI);
        c.translate(27 + 9 * i + 6 * sin(t * 3 + i), 248 - 110 * p);
        shape(c, "M0 0 C-20 -25 16 -28 -4 -55 C23 -29 -12 -24 0 0", "#ffbe49");
        c.restore();
      }
      break;
    case "gavin":
      for (let i = 0; i < 4; i++) {
        const p = (t * 0.32 + i * 0.25) % 1;
        c.globalAlpha = sin(p * PI);
        oval(
          c,
          i % 2 ? 462 : 427,
          i % 2 ? 315 : 348,
          40 * p,
          8 * p,
          "#faffbc",
          true,
        );
      }
  }
  c.restore();
}

function paper(c: Brush, letter: boolean) {
  shape(c, "M-12 -7 Q-3 -4 12 -8 L11 7 Q-3 11 -13 6Z", "#ffedbd", "#81503b");
  if (letter) {
    shape(c, "M-12 -7 L0 3 L12 -8 Q0 -3 -12 -7", "#fff6da", "#a46947");
    oval(c, 0, 2, 2.4, 2.4, "#b43930");
  } else {
    c.fillStyle = "#a36b4a";
    for (let i = 0; i < 3; i++) c.fillRect(-8, i * 3 - 3, i === 2 ? 7 : 15, 1);
  }
}

function sprite(c: Brush, slug: string, i: number, t: number) {
  switch (slug) {
    case "wendy":
    case "gavin":
      c.scale(1, 0.65 + 0.34 * sin(t * 2 + i));
      shape(
        c,
        "M-10 3 Q-8 -8 7 -6 L6 -3 L10 -4 Q10 6 -10 3",
        slug === "wendy" ? "#ffadc4" : "#ffe3ed",
        "#a95573",
      );
      shape(c, "M-9 3 Q-3 -2 8 -3 Q3 4 -9 3", "#fff7e7");
      break;
    case "joey":
      oval(c, 0, 0, 1.8, 1.4, "#fff6db");
      if (i % 4 === 0) glint(c, 0, 0, 6, "#ffde95");
      break;
    case "tracy":
      light(c, 0, 0, 14, "#46e6ef");
      oval(c, 0, 0, 3, 4, "#9affdc");
      oval(c, -1, -1, 1, 2, "white");
      break;
    case "sean":
      shape(c, "M-15 6 L-5 -7 L6 3 L17 -3", "transparent", "#ffde95");
      for (const [x, y] of [
        [-15, 6],
        [-5, -7],
        [6, 3],
        [17, -3],
      ])
        glint(c, x, y, 4, "#fff6bb");
      break;
    case "luke":
    case "lindsay":
      light(c, 0, 0, 10, "#ff600b");
      shape(
        c,
        "M0 -8 L2 1 L-1 5 L-2 1Z",
        slug === "luke" ? "#ffb632" : "#ff661b",
      );
      oval(c, 0, 1, 1, 2, "#fffac1");
      break;
    case "bella":
      c.scale(1, 0.6 + 0.4 * sin(t * 4 + i));
      shape(
        c,
        "M-4 -7 L4 -5 L4 7 L-4 5Z",
        ["#ff687d", "#ffcf45", "#79e4ff"][i % 3],
        "#572d4e",
      );
      shape(c, "M-4 -7 L4 -5 L4 3Z", "#fff9");
      break;
    case "allen":
      paper(c, false);
      break;
    case "hugh":
      if (i % 3 === 0) paper(c, true);
      else {
        shape(
          c,
          "M-12 11 Q-10 -8 12 -14 L9 -3 L5 -2 L8 -1 Q3 8 -12 11",
          "#191934",
          "#98a3ce",
        );
        shape(c, "M-15 14 Q-10 4 7 -9 Q-6 3 -15 14", "#aeabd6");
      }
      break;
    case "jessie":
      shape(c, "M0 -7 Q7 4 0 5 Q-6 4 0 -7", "#aeeaff", "#fff");
      oval(c, -1, 1, 1, 2, "white");
      break;
    case "susan":
      oval(c, 0, 0, 8, 8, "#c5edff38");
      oval(c, 0, 0, 8, 8, "#ffe6da", true);
      oval(c, -3, -4, 2.6, 1.4, "white", false, -0.6);
      glint(c, 5, 5, 4, "#ffe2b1");
  }
}

const motion: Record<string, [count: number, seconds: number]> = {
  wendy: [12, 9],
  joey: [38, 13],
  tracy: [18, 10],
  sean: [5, 19],
  luke: [18, 6],
  bella: [16, 7],
  allen: [6, 11],
  hugh: [8, 10],
  jessie: [19, 2.6],
  susan: [11, 10],
  lindsay: [27, 3.8],
  gavin: [8, 13],
};
export function foreground(c: Brush, slug: string, t: number) {
  const [count, seconds] = motion[slug];
  const falls = ["wendy", "bella", "allen", "hugh", "gavin"].includes(slug);
  for (let i = 0; i < count; i++) {
    const p = (i * 0.618 + (t * (0.85 + (i % 5) * 0.09)) / seconds) % 1;
    const sway = sin(p * tau + i * 4);
    const side = i % 2 ? 1 : -1;
    let x = 253 + side * (157 + ((i * 31) % 62) + 16 * sway);
    let y = 32 + 442 * (falls ? p : 1 - p);
    let angle = falls
      ? sway * 0.9 + (slug === "bella" ? p * 12 : 0)
      : sway * 0.27;
    if (slug === "jessie") {
      x = 253 + side * (151 + (i * 13) % 34 + p * 57);
      y = 310 + (i % 6) * 14 - 98 * sin(p * PI);
      angle = side * (p - 0.5) * 3;
    } else if (slug === "lindsay") {
      y = (side > 0 ? 415 : 270) - 282 * p;
      angle = 0.44 * sway;
    } else if (slug === "sean") {
      angle += p * tau;
    }
    c.save();
    c.globalAlpha = Math.min(1, sin(p * PI) * 2) * 0.94;
    c.translate(x, y);
    c.rotate(angle);
    const size = 0.56 + ((i * 19) % 9) * 0.085;
    c.scale(size, size);
    sprite(c, slug, i, t);
    c.restore();
  }
}
