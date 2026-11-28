"use client";

import { useRouter } from "next/navigation";
import { auth } from "@/firebase";

// where someone's Record lives: yours is /record, anyone else's is /record/{uid}
export function recordHref(uid: string): string {
  return uid === auth.currentUser?.uid ? "/record" : `/record/${uid}`;
}

// makes a face or a name open that person's Record. it's a span, not a link, so it can sit
// inside a call card (which is already a link) and still go to the Record instead of the call
export default function PersonLink({ uid, children }: { uid: string; children: React.ReactNode }) {
  const router = useRouter();
  const go = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    router.push(recordHref(uid));
  };
  return (
    <span
      role="link"
      tabIndex={0}
      className="person-link"
      onClick={go}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && go(e)}
    >
      {children}
    </span>
  );
}
