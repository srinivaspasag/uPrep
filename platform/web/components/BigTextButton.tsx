"use client";

import { useEffect, useState } from "react";

// Questions cut from a paper are pictures of a full page line, so on a small
// tablet held upright they shrink to about 9pt. This button enlarges them
// (swipe sideways to read the end of a long line); typed questions just get a
// bigger font. The choice is remembered on the device. Styles: globals.css
// "[data-big-text]". Hidden on wide screens, where the text is already big.
const KEY = "uprep_big_text";

export default function BigTextButton({ className = "" }: { className?: string }) {
  const [big, setBig] = useState(false);
  useEffect(() => setBig(localStorage.getItem(KEY) === "1"), []);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-big-text", big);
    // option pictures follow the question's scale (components/PaperScale)
    window.dispatchEvent(new Event("resize"));
    return () => document.documentElement.removeAttribute("data-big-text");
  }, [big]);
  return (
    <button
      type="button"
      onClick={() => {
        localStorage.setItem(KEY, big ? "0" : "1");
        setBig(!big);
      }}
      aria-pressed={big}
      className={`shrink-0 rounded-md border px-3 py-1.5 text-sm font-semibold lg:hidden ${
        big ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-700"
      } ${className}`}
    >
      {big ? "A− Normal text" : "A+ Bigger text"}
    </button>
  );
}
