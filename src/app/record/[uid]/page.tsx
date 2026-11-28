"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useAuthUser } from "@/hooks";
import RecordView from "../../RecordView";

// someone else's Record. if it's you, it goes to your own
export default function TheirRecordPage() {
  const { uid } = useParams<{ uid: string }>();
  const router = useRouter();
  const { authUser } = useAuthUser();

  useEffect(() => {
    if (authUser && authUser.uid === uid) router.replace("/record");
  }, [authUser, uid, router]);

  return <RecordView uid={uid} />;
}
