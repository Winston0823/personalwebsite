"use client";

import Link from "next/link";
import { useLiquidNavigation } from "./LiquidRouteTransition";

export default function StudioNav({ page = "home" }: { page?: "home" | "sandbox" }) {
  const crossing = useLiquidNavigation();
  const route = (href: string) => ({
    href,
    onPointerEnter: () => crossing.warm(href),
    onFocus: () => crossing.warm(href),
    onNavigate: (e: { preventDefault(): void }) => { if (crossing.go(href)) e.preventDefault(); },
  });
  return (
    <header className="portfolio-nav">
      <Link {...route("/")} aria-label="Winston Gu home">
        <img src="/images/cat-mark.png" alt="" width="54" height="28" />
      </Link>
      <nav aria-label="Main navigation">
        {(["Work", "Sandbox"] as const).map((label) => {
          const work = label === "Work";
          const selected = work === (page === "home");
          return (
            <Link key={label} {...route(work ? "/#work" : "/sandbox")} aria-current={selected ? "page" : undefined}>
              {label}
              {selected && <svg viewBox="0 0 60 6" preserveAspectRatio="none" aria-hidden="true">
                <path d="M-60 3 q15 -4 30 0 t30 0 q15 -4 30 0 t30 0" />
              </svg>}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
