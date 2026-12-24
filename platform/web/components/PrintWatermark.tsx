// Faint institute watermark behind every printed / "Save as PDF" page.
// `position: fixed` repeats on each printed page; it shows only when printing.
// Pass the institute's watermark picture (or its logo if there is none).
export default function PrintWatermark({ src }: { src?: string }) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      aria-hidden
      className="pointer-events-none fixed left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.15] print:block"
      style={{ width: "70%", maxHeight: "90vh", zIndex: 0, WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}
    />
  );
}
