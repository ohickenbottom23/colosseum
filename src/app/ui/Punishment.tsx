// what the people who get a call wrong have to do (a Plus thing the creator can add).
// shows nothing if there isn't one. onCream for cards, otherwise it's on the garnet background
export default function Punishment({ text, onCream = false }: { text?: string | null; onCream?: boolean }) {
  if (!text) return null;
  return (
    <p className={onCream ? "punishment on-cream" : "punishment"}>
      <span className="punishment-label">Punishment</span> {text}
    </p>
  );
}
