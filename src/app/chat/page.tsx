"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthUser, usePlayer } from "@/hooks";
import AppHeader from "../AppHeader";
import TabBar from "../TabBar";
import { ChatIcon } from "../ui/Icons";

// a placeholder until chat gets built
export default function ChatPage() {
  const router = useRouter();
  const { authUser, loading } = useAuthUser();
  const player = usePlayer(authUser?.uid ?? null);

  useEffect(() => {
    if (!loading && !authUser) router.replace("/");
  }, [loading, authUser, router]);

  if (!authUser) return <main><p>Loading...</p></main>;

  return (
    <main className="with-tabs">
      <AppHeader uid={authUser.uid} tokens={player?.tokens ?? null} />
      <div className="placeholder">
        <ChatIcon size={40} />
        <h1>Chat</h1>
        <p className="muted">Talking with your arena is coming soon.</p>
      </div>
      <TabBar />
    </main>
  );
}
