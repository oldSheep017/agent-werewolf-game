export const scenes = [
  { src: "/premiere/ensemble.webp", name: "月下群像" },
  { src: "/stage/lobby-roles.webp", name: "长夜将至" },
  { src: "/stage/lobby-day.webp", name: "村庄破晓" },
];

export function Brand() {
  return <><img src="/favicon.png" alt="" width="44" height="44" />月下疑局</>;
}

export function Arrow({ back = false }: { back?: boolean }) {
  return <svg aria-hidden="true" width="30" height="16" viewBox="0 0 30 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" style={{transform: back ? "rotate(180deg)" : undefined}}>
    <path d="M0 8h28M20 2l8 6-8 6" />
  </svg>;
}
export function Play() {
  return <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10.7" fill="none" stroke="currentColor" strokeWidth="1.3" />
    <path d="M10 7.5l7 4.5-7 4.5z" fill="currentColor"/>
  </svg>;
}
export function Eye({ closed }: { closed: boolean }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <path d="M1.5 12Q12 -3 22.5 12Q12 27 1.5 12Z"/>
    <circle cx="12" cy="12" r="3.5"/>
    {closed && <path d="M3 3L21 21"/>}
  </svg>;
}
