"use client";

import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { errorText } from "@/format";
import { Gif, validateGifSearch } from "@/lib/gifs";
import { MAX_GIF_SEARCH } from "@/lib/constants";
import BottomSheet from "./ui/BottomSheet";

// the GIF picker in chat: trending to start, then search as you type. tapping one sends it.
// the search goes through the searchGifs Cloud Function so GIPHY's key stays on the server
export default function GifPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (gif: Gif) => void }) {
  const [search, setSearch] = useState("");
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false); // a search has come back at least once
  const [error, setError] = useState("");

  // wait until they stop typing for a moment, so every letter isn't its own search
  useEffect(() => {
    if (!open) return;
    const problem = validateGifSearch(search);
    if (problem) {
      setError(problem);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const res = await httpsCallable<{ search: string }, { gifs: Gif[] }>(functions, "searchGifs")({ search: search.trim() });
        if (!stale) {
          setGifs(res.data.gifs);
          setSearched(true);
        }
      } catch (err) {
        console.error("GIF search failed", err);
        if (!stale) setError(errorText(err, "Couldn't load GIFs right now"));
      } finally {
        if (!stale) setLoading(false);
      }
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [open, search]);

  // start fresh each time it opens
  function close() {
    setSearch("");
    onClose();
  }

  return (
    <BottomSheet open={open} onClose={close} title="GIFs">
      <input
        className="gif-search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        maxLength={MAX_GIF_SEARCH}
        placeholder="Search GIPHY"
        aria-label="Search GIFs"
        enterKeyHint="search"
      />
      {error && <p className="error">{error}</p>}
      {!error && !loading && searched && gifs.length === 0 && <p className="muted">No GIFs for that. Try something else.</p>}
      {!searched && !error && <p className="muted">Loading GIFs...</p>}
      <div className="gif-grid" aria-busy={loading}>
        {gifs.map((g) => (
          <button
            key={g.id}
            type="button"
            className="gif-choice"
            onClick={() => {
              onPick(g);
              close();
            }}
            aria-label={`Send ${g.title || "this GIF"}`}
          >
            <GifImage gif={g} />
          </button>
        ))}
      </div>
      <p className="gif-credit">Powered by GIPHY</p>
    </BottomSheet>
  );
}

// a GIF that stays still for people who turn motion off on their phone
export function GifImage({ gif }: { gif: Pick<Gif, "url" | "still" | "width" | "height" | "title"> }) {
  return (
    <picture>
      <source srcSet={gif.still} media="(prefers-reduced-motion: reduce)" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={gif.url} width={gif.width} height={gif.height} alt={gif.title || "GIF"} loading="lazy" draggable={false} />
    </picture>
  );
}
