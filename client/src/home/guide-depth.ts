function ease(value: number) {
  const x = Math.max(0, Math.min(1, value));
  return x * x * (3 - 2 * x);
}

// Use the viewport, not the section height: expanding an answer must not rewind the show.
export function guideDepth(top: number, viewport: number, bar: number) {
  const progress = (viewport - top) / Math.max(1, viewport - bar);
  return {
    curtain: ease((progress - 0.08) / 0.74),
    lamps: ease((progress - 0.29) / 0.58),
    words: ease((progress - 0.52) / 0.37),
    drift: 1 - ease(progress / 1.22),
  };
}
