// the logo: the gold arena icon next to COLOSSEUM in Anton, gold. "full" is the big one on
// the sign in and shared link pages, the small one sits in headers
export default function Logo({ full = false }: { full?: boolean }) {
  return (
    <h1 className={full ? "logo full" : "logo"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/colosseum-logo/svg/colosseum-icon-gold.svg" alt="" className="logo-icon" />
      <span className="logo-word">Colosseum</span>
    </h1>
  );
}
