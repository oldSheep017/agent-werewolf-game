/** Layout breakpoints use the space in CSS pixels available after the user's
 * in-app zoom, not the physical browser viewport alone. Keep this function
 * independent of the DOM so the zoom and breakpoint boundaries can be tested. */
const widthMax = [520, 600, 660, 740, 800, 850, 900, 1000, 1050, 1100, 1150, 1190];
const widthMin = [741, 901, 1001, 1191];
const heightMax = [620, 679, 800, 820];
const heightMin = [680];

export function moonViewport(width: number, height: number, zoomPercent: number) {
  const zoom = Number.isFinite(zoomPercent) && zoomPercent > 0 ? zoomPercent / 100 : 1;
  // Integer boundaries avoid gaps between e.g. <=1000 and >=1001 at 125%.
  const w = Math.floor(width / zoom), h = Math.floor(height / zoom);
  const tokens = [
    ...widthMax.filter(n => w <= n).map(n => `w-max-${n}`),
    ...widthMin.filter(n => w >= n).map(n => `w-min-${n}`),
    ...heightMax.filter(n => h <= n).map(n => `h-max-${n}`),
    ...heightMin.filter(n => h >= n).map(n => `h-min-${n}`),
    ...(width / Math.max(1, height) <= 5 / 4 ? ["portrait"] : []),
  ];
  return { width: w, height: h, tokens };
}
