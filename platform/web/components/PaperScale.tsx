"use client";

import { useEffect } from "react";

// Questions imported from a PDF are pictures cut from the paper: the
// question at full column width, each option cut tight around its text.
// Shown "fit to the box", a long option shrinks and a short one stays big,
// so the text size jumps from option to option. This shows every option
// picture at the same scale as its question picture (the scale the paper
// was printed at), so all the text is the same size.
//
// Mark each question card with data-paper-scope; its question text/picture
// sits in .paper-q and the options in .paper-opt.
const COLUMN_PX = 1162; // a 558pt text column at the 150 dpi the pictures are cut at (lib/pdfPictures)

function apply(scope: HTMLElement) {
  const stem = scope.querySelector<HTMLImageElement>(".paper-q img");
  let k = 0;
  if (stem && stem.complete && stem.naturalWidth && stem.clientWidth) k = stem.clientWidth / stem.naturalWidth;
  else {
    const box = scope.querySelector<HTMLElement>(".paper-box") || scope;
    k = Math.min(1, box.clientWidth / COLUMN_PX);
  }
  if (!k) return;
  scope.querySelectorAll<HTMLImageElement>(".paper-opt img").forEach((img) => {
    if (!img.naturalWidth) return;
    const w = Math.round(img.naturalWidth * k);
    if (img.style.width !== `${w}px`) {
      img.style.width = `${w}px`;
      img.style.maxWidth = "100%";
    }
  });
}

export default function PaperScale() {
  useEffect(() => {
    let raf = 0;
    const all = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => document.querySelectorAll<HTMLElement>("[data-paper-scope]").forEach(apply));
    };
    all();
    document.addEventListener("load", all, true); // images finishing (load doesn't bubble; capture does)
    window.addEventListener("resize", all);
    const mo = new MutationObserver(all);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("load", all, true);
      window.removeEventListener("resize", all);
      mo.disconnect();
    };
  }, []);
  return null;
}
