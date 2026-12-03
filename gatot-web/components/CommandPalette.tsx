"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export interface PaletteAction {
  id: string;
  label: string;
  category: string;
  keywords: string;
  disabled?: boolean;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  actions: PaletteAction[];
}) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIdx(0);
      return;
    }
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette Gatot"
      onClick={onClose}
    >
      <div
        className="modal-box"
        style={{ maxWidth: 560 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIdx((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter" && filtered[activeIdx] && !filtered[activeIdx].disabled) {
            e.preventDefault();
            filtered[activeIdx].run();
            onClose();
          }
        }}
      >
        <div className="side-header">
          <h2 className="side-title">Cari Aksi Cepat (Ctrl+K)</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Tutup (Esc)
          </button>
        </div>

        <label htmlFor="palette-search" hidden>
          Cari aksi Gatot
        </label>
        <input
          ref={inputRef}
          id="palette-search"
          type="text"
          className="text-input"
          placeholder="Ketik aksi: kamera, layar, kunci, fokus, cleanup, file..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="list-stack" style={{ maxHeight: "50dvh", overflowY: "auto" }}>
          {filtered.length === 0 ? (
            <div className="brand-sub">Tidak ada aksi yang cocok dengan "{query}".</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className="list-item"
                disabled={item.disabled}
                style={{
                  textAlign: "left",
                  borderColor: idx === activeIdx ? "var(--accent)" : undefined,
                  background: idx === activeIdx ? "#103240" : undefined,
                }}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
              >
                <div className="list-main">
                  <span className="list-title">{item.label}</span>
                  <span className="list-sub">{item.category}</span>
                </div>
                <span className="brand-sub mono">
                  {item.disabled ? "Offline" : "Enter"}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
