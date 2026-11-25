"use client";

import { useState } from "react";
import MathText from "@/components/MathText";

// Picture-only fields (Bulk Import cuts questions/options/solutions as
// pictures) are stored as `![question](/uploads/….png)`. Staff should see the
// picture, not that link: show only the picture, with "Edit text" to open the
// normal box (to add words or replace the picture).

export const isPictureOnly = (v: string) => /^\s*(!\[[^\]]*\]\([^)\s]+\)\s*)+$/.test(v || "");

export function useEditing() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  return {
    isOpen: (k: string) => open.has(k),
    openField: (k: string) => setOpen((s) => new Set(s).add(k)),
  };
}

export default function PictureOnly({
  value,
  onEdit,
  className = "",
}: {
  value: string;
  onEdit: () => void;
  className?: string;
}) {
  return (
    <div className={`flex items-start gap-2 rounded-md border border-slate-200 bg-white px-2 py-1 ${className}`}>
      <div className="min-w-0 flex-1">
        <MathText>{value}</MathText>
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="shrink-0 whitespace-nowrap rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-700"
        title="Show the text box to add words or replace the picture"
      >
        ✎ Edit text
      </button>
    </div>
  );
}
