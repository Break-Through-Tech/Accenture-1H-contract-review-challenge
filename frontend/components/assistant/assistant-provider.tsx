"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { PageContext } from "@/lib/ai/types";
import { AssistantWidget } from "./assistant-widget";

const SetPageContext = createContext<((page: PageContext | null | ((p: PageContext | null) => PageContext | null)) => void) | null>(
  null,
);

/** Mounts the site-wide "Ask AI" chat and lets pages tell it what the user is looking at. */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<PageContext | null>(null);
  return (
    <SetPageContext.Provider value={setPage}>
      {children}
      <AssistantWidget published={page} />
    </SetPageContext.Provider>
  );
}

/** Publish plain-text details about the current page to the assistant while this component is mounted. */
export function usePublishAssistantPage(label: string, details: string) {
  const setPage = useContext(SetPageContext);
  const path = usePathname();
  useEffect(() => {
    if (!setPage) return;
    const mine = { path, label, details };
    setPage(mine);
    return () => setPage((current) => (current === mine ? null : current));
  }, [setPage, path, label, details]);
}
