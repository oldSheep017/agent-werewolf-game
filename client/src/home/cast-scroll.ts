// Each resident gets a full interval, including the first and last pages.
export function castFrame(offset: number, travel: number, count: number, current?: number) {
  const progress = Math.max(0, Math.min(1, offset / travel));
  const position = progress * count;
  const page = Math.min(count - 1, Math.floor(position));
  const phase = position - page;
  // Keep the artwork moving continuously, but ignore small reversals at a page edge.
  const margin = .12;
  const index = current !== undefined && Math.abs(position - current - .5) < .5 + margin
    ? current : page;
  return { progress, index, drift: page % 2 ? 1 - phase : phase };
}

export function castDestination(index: number, travel: number, count: number) {
  return (index + .5) * travel / count;
}
