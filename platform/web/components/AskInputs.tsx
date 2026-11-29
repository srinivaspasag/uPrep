"use client";

import { useEffect, useRef, useState } from "react";

// Ask Aira by voice or photo — shared by the new-doubt box and the
// follow-up box. Voice records with the browser's MediaRecorder (any modern
// browser, phone or desktop) and the server turns it into text; a photo is
// read on the server into question text and kept to show in the chat.

export function useVoiceRecorder(onText: (text: string) => void, onError: (msg: string) => void) {
  const [state, setState] = useState<"idle" | "recording" | "working">("idle");
  const [supported, setSupported] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<any>(null);

  useEffect(() => {
    setSupported(typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined");
    return () => {
      clearTimeout(timer.current);
      rec.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        clearTimeout(timer.current);
        const blob = new Blob(chunks.current, { type: r.mimeType || "audio/webm" });
        if (blob.size < 1000) {
          setState("idle");
          onError("That was too short — hold on a moment longer and speak your question.");
          return;
        }
        setState("working");
        try {
          const ext = (r.mimeType || "").includes("mp4") ? "m4a" : (r.mimeType || "").includes("ogg") ? "ogg" : "webm";
          const fd = new FormData();
          fd.append("file", new File([blob], `voice.${ext}`, { type: blob.type }));
          const res = await fetch("/api/learn/doubts/transcribe", { method: "POST", body: fd });
          const d = await res.json().catch(() => ({}));
          if (!res.ok || !d.text) onError(d.error || "Couldn't understand the recording — please try again.");
          else onText(d.text);
        } catch {
          onError("Couldn't send the recording — check your connection and try again.");
        } finally {
          setState("idle");
        }
      };
      rec.current = r;
      r.start();
      setState("recording");
      timer.current = setTimeout(() => r.state === "recording" && r.stop(), 120_000); // 2 minutes max
    } catch {
      onError("Please allow the microphone to ask by voice.");
      setState("idle");
    }
  }
  function toggle() {
    if (state === "recording") rec.current?.stop();
    else if (state === "idle") start();
  }
  return { state, supported, toggle };
}

// Reads a photo / PDF / Word file into question text (+ the kept photo).
export async function readQuestionFile(file: File): Promise<{ text: string; imageUrl: string | null } | { error: string }> {
  try {
    const fd = new FormData();
    fd.append("file", await shrinkPhoto(file));
    const res = await fetch("/api/learn/doubts/extract-file", { method: "POST", body: fd });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || d.error) return { error: d.error || "Couldn't read that file." };
    return { text: String(d.text || ""), imageUrl: d.imageUrl || null };
  } catch {
    return { error: "Couldn't read that file — please try again or type your question." };
  }
}

// Phone photos are often 4000px / several MB: send a 1600px JPEG instead.
async function shrinkPhoto(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const f = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * f);
    c.height = Math.round(bmp.height * f);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

export const photoMarkdown = (url: string | null) => (url ? `![photo](${url})` : "");

export function MicIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  );
}
export function CameraIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}
