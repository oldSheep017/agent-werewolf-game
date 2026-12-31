const colors: Record<string, string> = {
  wendy: "#ffafab",
  joey: "#ffbd52",
  tracy: "#a2edc8",
  sean: "#b5dbff",
  luke: "#efab53",
  bella: "#ff8a93",
  allen: "#ffb854",
  hugh: "#a4b9fd",
  jessie: "#87e0ef",
  susan: "#ffd4c0",
  lindsay: "#ff8a49",
  gavin: "#9addac",
};

export function paintStars(
  ctx: Pick<
    CanvasRenderingContext2D,
    "fillStyle" | "clearRect" | "fillRect"
  > & { canvas: { width: number; height: number } },
  slug: string,
) {
  const { width, height } = ctx.canvas;
  const color = colors[slug];
  ctx.clearRect(0, 0, width, height);
  // Keep both sides of the face clear even at maximum lateral travel.
  for (let i = 0; i < 95; i++) {
    const x = Math.round(width * (0.045 + (0.18 * ((i * 37) % 53)) / 53));
    const left = i % 2 ? width - x : x;
    const top = Math.floor(height * (0.13 + (0.74 * ((i * 23) % 97)) / 97));
    ctx.fillStyle = i % 3 ? "#fff1d4" : color;
    const r = i % 9 ? 0 : 2;
    ctx.fillRect(left - r, top, 1 + r * 2, 1);
    ctx.fillRect(left, top - r, 1, 1 + r * 2);
  }
}
