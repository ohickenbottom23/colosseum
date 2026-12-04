"use client";

import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { validateArenaName } from "@/lib/arenas";
import { MAX_ARENA_NAME } from "@/lib/constants";
import { errorText } from "@/format";

// name a new arena and make it. you're its first member.
// inside another form (Make a call) it's a plain div, since a form can't sit inside a form
export default function NewArenaForm({
  onMade,
  main = false,
  nested = false,
}: {
  onMade?: (arenaId: string) => void;
  main?: boolean;
  nested?: boolean;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [making, setMaking] = useState(false);

  async function make(e: React.SyntheticEvent) {
    e.preventDefault();
    const problem = validateArenaName(name);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setMaking(true);
    try {
      const res = await httpsCallable<{ name: string }, { id: string }>(functions, "createArena")({ name });
      setName("");
      onMade?.(res.data.id);
    } catch (err) {
      setError(errorText(err, "Something went wrong"));
    }
    setMaking(false);
  }

  const fields = (
    <>
      <label className="field">
        <span>Name your arena</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          // when nested, Enter here makes the arena instead of posting the call
          onKeyDown={(e) => nested && e.key === "Enter" && make(e)}
          maxLength={MAX_ARENA_NAME}
          placeholder="Third Floor"
        />
      </label>
      {error && <p className="error">{error}</p>}
      <button type={nested ? "button" : "submit"} onClick={nested ? make : undefined} className={main ? "main" : undefined} disabled={making}>
        {making ? "Making it..." : "Make the arena"}
      </button>
    </>
  );

  if (nested) return <div className="form">{fields}</div>;
  return (
    <form onSubmit={make} className="form">
      {fields}
    </form>
  );
}
