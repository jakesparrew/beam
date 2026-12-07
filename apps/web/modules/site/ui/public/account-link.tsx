"use client";

/**
 * The header's account link: "Log in" for a visitor, "My account" with an initial for someone
 * signed in (customers go to their account, staff to the back-office). Public pages stay cacheable,
 * so it asks `/api/public/me` after load and stays transparent until it knows (at most 1.5 s, `.site-await`),
 * instead of flashing the wrong label.
 */
import { useEffect, useState } from "react";

type Me = { firstName: string; audience: "customer" | "staff" } | null;

export function AccountLink({ accountHref, label, loginLabel, className }: { accountHref: string; label: string; loginLabel: string; className?: string }) {
  const [me, setMe] = useState<Me | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void fetch("/api/public/me", { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
      .catch(() => null)
      .then((v) => alive && setMe(v));
    return () => {
      alive = false;
    };
  }, []);
  const href = me?.audience === "staff" ? "/admin" : accountHref;
  return (
    <a href={href} className={`${className ?? ""} ${me === undefined ? "site-await" : ""}`} data-signed-in={me ? "true" : undefined}>
      {me ? (
        <>
          <span aria-hidden="true" className="inline-flex size-7 items-center justify-center rounded-full bg-[#d1a64a] text-xs font-semibold text-[#212842]">
            {me.firstName.charAt(0).toUpperCase()}
          </span>
          {label}
        </>
      ) : (
        loginLabel
      )}
    </a>
  );
}
