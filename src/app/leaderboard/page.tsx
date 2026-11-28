import { redirect } from "next/navigation";

// the leaderboard moved into the Arenas tab. old links (and ?arena=) still land in the right place
export default async function OldLeaderboardPage({ searchParams }: { searchParams: Promise<{ arena?: string }> }) {
  const { arena } = await searchParams;
  redirect(arena ? `/arenas?arena=${encodeURIComponent(arena)}` : "/arenas");
}
