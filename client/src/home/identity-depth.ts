const clamp = (x: number) => Math.max(0, Math.min(1, x));

// A single continuous passage. The reading interval never changes the selected role.
export function atlasDepth(top: number, bottom: number, height: number) {
  const enter = clamp((0.92 - top / height) / 0.63);
  const leave = clamp((bottom / height - 0.08) / 0.54);
  const open = Math.min(enter, leave);
  const reveal = clamp((open - 0.54) / 0.46);
  return {
    spread: 1 - (1 - open) ** 3,
    flip: reveal * reveal * (3 - 2 * reveal),
    depth: clamp(0.5 - top / height) * 2 - 1,
  };
}

// Fixed seats: selecting a card only swaps its place with the previous draw.
export const seats = [0, -1, 1, -2, 2, -3, 3, 4];
export function drawCard(positions: number[], index: number) {
  const next = positions.slice();
  next[next.indexOf(0)] = positions[index];
  next[index] = 0;
  return next;
}
