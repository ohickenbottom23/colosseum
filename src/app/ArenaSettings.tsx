"use client";

import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { errorText } from "@/format";
import { MAX_ARENA_NAME } from "@/lib/constants";
import { canRenameArena } from "@/lib/arenas";
import { Arena, User } from "@/lib/types";
import BottomSheet from "./ui/BottomSheet";
import MembersPanel from "./MembersPanel";
import NewArenaForm from "./NewArenaForm";

// the arena's Settings sheet: rename it (whoever made it), the members (they can remove people),
// leave, and make a new arena
export default function ArenaSettings({
  open,
  onClose,
  arena,
  players,
  myUid,
  onLeft,
  onMade,
}: {
  open: boolean;
  onClose: () => void;
  arena: Arena;
  players: User[];
  myUid: string;
  onLeft: () => void;
  onMade: (arenaId: string) => void;
}) {
  const [name, setName] = useState(arena.name);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const iOwnIt = arena.ownerId === myUid;

  async function rename(e: React.FormEvent) {
    e.preventDefault();
    const problem = canRenameArena(arena, myUid, name);
    if (problem) {
      setMessage(problem);
      return;
    }
    setMessage("");
    setSaving(true);
    try {
      await httpsCallable(functions, "renameArena")({ arenaId: arena.id, name });
      setMessage("Renamed");
    } catch (err) {
      setMessage(errorText(err, "Couldn't rename it"));
    }
    setSaving(false);
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={`${arena.name} settings`}>
      <div className="arena-settings">
        {iOwnIt && (
          <form className="field" onSubmit={rename}>
            <span>Name</span>
            <div className="rename-row">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_ARENA_NAME} aria-label="Arena name" />
              <button type="submit" disabled={saving || name.trim() === arena.name}>
                {saving ? "Saving..." : "Rename"}
              </button>
            </div>
            {message && <p className={message === "Renamed" ? "muted" : "error"}>{message}</p>}
          </form>
        )}

        <MembersPanel arena={arena} players={players} myUid={myUid} onLeft={onLeft} alwaysOpen />

        {/* make another arena (the form has its own "Name your arena" label) */}
        <NewArenaForm onMade={onMade} />
      </div>
    </BottomSheet>
  );
}
