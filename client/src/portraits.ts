export * from "../../shared/portraits";

import { portraits, portraitUrl } from "../../shared/portraits";

// The gallery uses square scenic artwork. The stage keeps its own animated busts.
export function galleryPortrait(key: string) {
  const slug = portraits.get(key);
  return slug ? `/cast/gallery/${slug}.webp` : portraitUrl(key);
}
