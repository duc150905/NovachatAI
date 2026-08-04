"use client";

import { useEffect, useState } from "react";

const STORAGE_KEY = "nc_model";
const DEFAULT_MODEL = "gemini-2.5-flash";

export function useSelectedModel() {
  const [selectedModel, setSelectedModel] = useState<string>(DEFAULT_MODEL);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring persisted preference on mount, matches existing pattern in chat-sidebar.tsx
    if (saved) setSelectedModel(saved);
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, selectedModel);
  }, [selectedModel]);

  return [selectedModel, setSelectedModel] as const;
}
