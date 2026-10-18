import LoadingAnimation from "@/components/LoadingAnimation";

export default function BoardLoading() {
  return (
    <main className="flex min-h-[70vh] items-center justify-center px-6 py-16">
      <div className="rounded-3xl border border-white/70 bg-white/80 px-8 py-6 text-center shadow-sm">
        <LoadingAnimation label="Joining your retro…" className="text-sm font-medium text-slate-600" />
        <p className="mt-3 text-xs text-slate-500">Getting your board ready.</p>
      </div>
    </main>
  );
}
