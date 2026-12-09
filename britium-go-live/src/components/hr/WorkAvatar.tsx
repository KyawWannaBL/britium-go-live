import { useState } from "react";

export default function WorkAvatar({ name, src, className = "" }: { name: string; src?: string; className?: string }) {
  const [failed, setFailed] = useState<string>();
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : undefined]
    .map(word => Array.from(word || "")[0] || "").join("").toUpperCase() || "?";

  return (
    <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#e4edf8] font-bold text-[#284969] ${className}`}>
      {src && failed !== src
        ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} className="size-full object-cover" />
        : initials}
    </span>
  );
}
