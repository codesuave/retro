export default function CardStamp({ kind }: { kind: string }) {
  const tone = kind === "stamp:love" ? "#8b5cf6" : kind === "stamp:idea" ? "#d97706" : kind === "stamp:discuss" ? "#2563eb" : "#c2410c";
  return <svg viewBox="0 0 64 64" width="48" height="48" fill="none" aria-hidden="true" className="card-stamp-art" style={{ color: tone }}>
    <path d="m32 3 6 4 7-1 3 6 7 3-1 7 4 6-4 6 1 7-7 3-3 6-7-1-6 4-6-4-7 1-3-6-7-3 1-7-4-6 4-6-1-7 7-3 3-6 7 1Z" fill="currentColor" opacity="0.12" />
    <circle cx="32" cy="30" r="20" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 3" />
    {kind === "stamp:love" ? <path d="M32 42 20 31c-9-10 5-19 12-10 7-9 21 0 12 10Z" fill="currentColor" /> : null}
    {kind === "stamp:idea" ? <g stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M26 35c-12-12 0-25 10-19 8 5 5 12 1 16l-2 5h-8Z" fill="currentColor" opacity="0.2" /><path d="M27 37h9m-7 5h5M32 9V6m-15 9-3-2m33 2 3-2M18 28h-4m33 0h4M29 31l-2-6m7 6 3-6" /></g> : null}
    {kind === "stamp:discuss" ? <g stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"><path d="M18 19h22v15H27l-6 5v-5h-3Z" fill="currentColor" opacity="0.25" /><path d="M26 27h20v15h-4v5l-6-5H26Z" fill="white" /><path d="M31 33h10m-10 4h7" strokeLinecap="round" /></g> : null}
    {kind === "stamp:needs-work" ? <g stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m32 14 17 17-17 17-17-17Z" fill="currentColor" opacity="0.12" /><path d="M32 23v12m0 5v.5" /><path d="m14 12 3 3m33-3-3 3" /></g> : null}
    <path d="M22 55h20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.45" />
  </svg>;
}
