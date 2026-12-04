import { MAX_PHOTO_SIDE } from "./constants";

// a photo on a chat message. the file is in storage, at path
export interface ChatPhoto {
  path: string; // chat/{arenaId}/{uid}/{fileName}.jpg
  width: number;
  height: number;
}

// the size a photo gets shrunk to: it fits inside max x max and keeps its shape.
// small ones stay the size they are
export function fitInside(width: number, height: number, max = MAX_PHOTO_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// where a photo you send to an arena's chat is stored. the rules check the same pattern
export function photoPath(arenaId: string, uid: string, fileId: string): string {
  return `chat/${arenaId}/${uid}/${fileId}.jpg`;
}

// how big a photo shows in the chat: at most 240 wide and 320 tall, keeping its shape
export function chatPhotoSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(240 / width, 320 / height, 1);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
