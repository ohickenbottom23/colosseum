import { MAX_GIF_SEARCH } from "./constants";

// a GIF as the app keeps it, on a chat message and in search results
export interface Gif {
  id: string;
  url: string; // the moving one, about 200px wide
  still: string; // its first frame, for people who turn motion off
  width: number;
  height: number;
  title: string;
}

// the bits of a GIPHY result we use. GIPHY sends sizes as strings
interface GiphyImage {
  url?: string;
  webp?: string;
  width?: string;
  height?: string;
}
export interface GiphyItem {
  id?: string;
  title?: string;
  images?: { fixed_width?: GiphyImage; fixed_width_still?: GiphyImage };
}

// only GIPHY's own image links can go in a message (the rules check this too)
export function isGiphyUrl(url: string): boolean {
  return /^https:\/\/(media[0-9]?|i)\.giphy\.com\/\S+$/.test(url);
}

// turns one GIPHY result into a Gif, or null if it's missing something we need
export function gifFromGiphy(item: GiphyItem): Gif | null {
  const moving = item.images?.fixed_width;
  const still = item.images?.fixed_width_still;
  const url = moving?.webp || moving?.url || ""; // webp is a lot smaller when there is one
  const width = Number(moving?.width);
  const height = Number(moving?.height);
  if (!item.id || !isGiphyUrl(url) || !still?.url || !isGiphyUrl(still.url)) return null;
  if (!(width > 0 && width <= 1000 && height > 0 && height <= 1000)) return null;
  return {
    id: item.id,
    url,
    still: still.url,
    width: Math.round(width),
    height: Math.round(height),
    title: (item.title ?? "").slice(0, 200),
  };
}

// null means the search is fine (empty is fine too, that shows trending), otherwise the problem
export function validateGifSearch(search: string): string | null {
  if (search.trim().length > MAX_GIF_SEARCH) return `Keep it under ${MAX_GIF_SEARCH} characters`;
  return null;
}
