"use client";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { levels } from "@/lib/harbor-demo";

export function Art({ name, size = 32 }: { name: string; size?: number }) {
  // These small local sprites have fixed dimensions and must preserve their pixel grid.
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      className="sprite"
      src={"/art/" + name + ".png"}
      alt=""
      width={size}
      height={size}
    />
  );
}
export function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    Leaderboard: "M3 20h18 M5 17v-6h3v6z M11 17V4h3v13z M17 17V8h3v9z",
    Dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    "My reports": "M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7",
    Rewards:
      "M8 3h8v5c0 5-2 7-4 7s-4-2-4-7z M8 5H4v3c0 3 2 4 5 4 M16 5h4v3c0 3-2 4-5 4 M12 15v5 M8 21h8",
    pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
    arrow: "M4 12h15 M14 7l5 5-5 5",
    down: "M6 9l6 6 6-6",
    plus: "M12 4v16 M4 12h16",
    close: "M5 5l14 14 M19 5L5 19",
  };
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Guide({ expanded = false }: { expanded?: boolean }) {
  return (
    <div className="guide-list">
      {levels.map((level, i) => (
        <div className="guide-row" key={level.name}>
          <span className={"level-art tone-" + i}>
            <Art name={level.icon} size={34} />
          </span>
          <div>
            <strong>{level.name} Level</strong>
            <small>{expanded ? level.description : level.severity}</small>
          </div>
          <span className="level-points">
            +{level.points} <small>PTS</small>
          </span>
        </div>
      ))}
    </div>
  );
}
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={onClose} aria-label={title}>
      <header className="dialog-head">
        <h2>{title}</h2>
        <button
          type="button"
          onClick={onClose}
          className="icon-button"
          aria-label="Close"
        >
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Evidence({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  if (!url) return null;
  return file.type.startsWith("video/") ? (
    <video className="evidence" controls src={url} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="evidence" src={url} alt="Submitted facility evidence" />
  );
}
