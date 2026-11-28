import Logo from "./ui/Logo";
import Bell from "./Bell";

// the top of Home, Record, and Arenas: the logo, your tokens, and the bell
export default function AppHeader({ uid, tokens }: { uid: string; tokens: number | null }) {
  return (
    <header className="app-header">
      <Logo />
      {tokens !== null && <span className="token-chip">{tokens} tokens</span>}
      <Bell uid={uid} />
    </header>
  );
}
