"use client";
// The home page runs edge to edge (big sections, scroll effects);
// every other page sits in a centred column with some padding.
import { usePathname } from "next/navigation";

export function PageFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path === "/") return <main className="flex-1">{children}</main>;
  return <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10">{children}</main>;
}
