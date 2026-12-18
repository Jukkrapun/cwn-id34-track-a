"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function Refresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) router.refresh(); }, 1000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
