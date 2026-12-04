"use client";

import { useEffect, useState } from "react";
import { getDownloadURL, ref } from "firebase/storage";
import { storage } from "@/firebase";
import { ChatPhoto, chatPhotoSize, fitInside } from "@/lib/photos";
import { CloseIcon } from "./ui/Icons";

// shrinks a photo from the phone to a JPEG that fits inside 1600px, so uploads are small and quick.
// it also turns iPhone HEIC photos into JPEGs. throws if the browser can't open the file
export async function shrinkPhoto(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // the browser turns it the right way up (from the photo's EXIF) on its own
    const size = fitInside(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext("2d")!.drawImage(img, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!blob) throw new Error("Couldn't read that photo");
    return { blob, ...size };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// download links for photos already shown, so scrolling back doesn't ask again
const urls = new Map<string, string>();

// a photo in the chat. the link comes from storage, which checks you're in the arena.
// tapping it opens it full screen
export function PhotoImage({ photo, onOpen }: { photo: ChatPhoto; onOpen: () => void }) {
  const [url, setUrl] = useState(urls.get(photo.path) ?? "");
  const [failed, setFailed] = useState(false);
  const size = chatPhotoSize(photo.width, photo.height);

  useEffect(() => {
    if (urls.has(photo.path)) return;
    getDownloadURL(ref(storage, photo.path))
      .then((u) => {
        urls.set(photo.path, u);
        setUrl(u);
      })
      .catch(() => setFailed(true)); // deleted, or you've left the arena
  }, [photo.path]);

  return (
    <button type="button" className="chat-photo" style={{ width: size.width, height: size.height }} onClick={onOpen} aria-label="Open photo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="Photo" draggable={false} />}
      {failed && <span className="chat-photo-gone">Photo unavailable</span>}
    </button>
  );
}

// a photo full screen over everything. tap anywhere, the X, or Escape to close it
export function PhotoViewer({ path, onClose }: { path: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const url = urls.get(path);
  return (
    <div className="photo-viewer" onClick={onClose} role="dialog" aria-modal="true" aria-label="Photo">
      <button type="button" className="icon-button photo-viewer-close" onClick={onClose} aria-label="Close">
        <CloseIcon size={26} />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="Photo" />}
    </div>
  );
}
