"use client";

import { useEffect, useState } from "react";
import { DEFAULT_TEST_CATEGORIES, normalizeCategoryCode, type TestCategory } from "@/lib/testCategories";

// Test Category dropdown (Daily / Weekly / Monthly / Grand Test …) with
// "+ Add category" for the institute's own. Used by Create Test and Edit Test.
export function useTestCategories() {
  const [categories, setCategories] = useState<TestCategory[]>(DEFAULT_TEST_CATEGORIES);
  useEffect(() => {
    fetch("/api/cmds/tests/categories")
      .then((r) => r.json())
      .then((d) => Array.isArray(d.categories) && setCategories(d.categories))
      .catch(() => {});
  }, []);
  return [categories, setCategories] as const;
}

export default function TestCategoryPicker({
  value,
  onChange,
  categories,
  onCategoriesChange,
  suggested,
}: {
  value: string;
  onChange: (code: string) => void;
  categories: TestCategory[];
  onCategoriesChange: (c: TestCategory[]) => void;
  suggested?: boolean; // picked automatically from the test name
}) {
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function add() {
    setErr("");
    if (!normalizeCategoryCode(code) || !name.trim()) {
      setErr("Enter both a short code (e.g. UT) and a name (e.g. Unit Test).");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/cmds/tests/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, name }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't add the category");
      onCategoriesChange(d.categories);
      onChange(d.category.code);
      setAdding(false);
      setCode("");
      setName("");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700">Test category</label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select
          value={value}
          onChange={(e) => {
            if (e.target.value === "__add") setAdding(true);
            else onChange(e.target.value);
          }}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800"
        >
          <option value="">— None —</option>
          {categories.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name} ({c.code})
            </option>
          ))}
          <option value="__add">+ Add category…</option>
        </select>
        {suggested && value && <span className="text-xs text-slate-400">picked from the test name — change it if needed</span>}
      </div>
      {adding && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-slate-50 p-2 ring-1 ring-slate-200">
          <input
            value={code}
            onChange={(e) => setCode(normalizeCategoryCode(e.target.value))}
            placeholder="Code, e.g. UT"
            className="w-28 rounded-md border border-slate-300 px-2 py-1 font-mono text-sm"
          />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
            placeholder="Name, e.g. Unit Test"
            className="w-48 rounded-md border border-slate-300 px-2 py-1 text-sm"
          />
          <button
            type="button"
            onClick={add}
            disabled={busy}
            className="rounded-md bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {busy ? "Adding…" : "Add"}
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setErr("");
            }}
            className="text-sm text-slate-500 hover:text-slate-700"
          >
            Cancel
          </button>
          {err && <span className="w-full text-xs text-red-600">{err}</span>}
        </div>
      )}
    </div>
  );
}
