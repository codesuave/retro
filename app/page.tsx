"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { slugify, titleFromSlug } from "@/lib/retro";
import { loadProfile, sanitizeName, saveProfile, type UserProfile } from "@/lib/profile";
import type { BoardSummary, SessionUser } from "@/lib/session";

const lobbyScope = "lobby";

function defaultSlug() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `retro-${year}-${month}-${day}`;
}

export default function Home() {
  return (
    <Suspense fallback={<HomeContent authRequired={false} boardMissing={false} />}>
      <HomeSearchParams />
    </Suspense>
  );
}

function HomeSearchParams() {
  const searchParams = useSearchParams();

  return (
    <HomeContent
      authRequired={searchParams.get("auth") === "required"}
      boardMissing={searchParams.has("missing")}
    />
  );
}

function HomeContent({
  authRequired,
  boardMissing
}: {
  authRequired: boolean;
  boardMissing: boolean;
}) {
  const router = useRouter();
  const [authModeState, setAuthMode] = useState<"register" | "login" | null>(null);
  const authMode = authModeState ?? (authRequired ? "login" : "register");
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);

  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authGroupCode, setAuthGroupCode] = useState("");
  const [authGroupName, setAuthGroupName] = useState("");

  const [eventName, setEventName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [boardsLoading, setBoardsLoading] = useState(false);
  const [boardsError, setBoardsError] = useState("");
  const [carryOpenActions, setCarryOpenActions] = useState(true);

  const [groupNameDraft, setGroupNameDraft] = useState("");
  const [groupCodeDraft, setGroupCodeDraft] = useState("");
  const [groupError, setGroupError] = useState("");

  const [resetEmail, setResetEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetError, setResetError] = useState("");
  const [resetMessage, setResetMessage] = useState("");
  const [lastResetToken, setLastResetToken] = useState("");

  const [profile, setProfile] = useState<UserProfile>(() => {
    const loaded = loadProfile(lobbyScope);
    return { ...loaded, nameLocked: false };
  });
  const [nameDraft, setNameDraft] = useState(profile.name);

  const generatedSlug = useMemo(() => slugify(eventName), [eventName]);
  const upcomingSlug = generatedSlug || defaultSlug();
  const authErrorMessage = authError ?? (authRequired ? "Please sign in to access that board." : "");
  const joinErrorMessage =
    joinError ?? (boardMissing ? "Board not found or you do not have access." : "");
  const latestCarrySource = useMemo(
    () => boards.find((board) => board.open_action_count > 0) ?? null,
    [boards]
  );

  const syncProfileWithSession = useCallback((user: SessionUser) => {
    setProfile((prev) => {
      const next = {
        ...prev,
        id: user.id,
        name: prev.id === user.id ? prev.name || user.name : user.name
      };
      saveProfile(next, lobbyScope);
      return next;
    });
    setNameDraft(user.name);
  }, []);

  const fetchBoards = useCallback(async () => {
    setBoardsLoading(true);
    try {
      const response = await fetch("/api/boards");
      if (!response.ok) {
        setBoardsError("Unable to load retros.");
        return;
      }
      const data = (await response.json()) as { boards?: BoardSummary[] };
      setBoardsError("");
      setBoards(data.boards ?? []);
    } finally {
      setBoardsLoading(false);
    }
  }, []);

  const fetchSession = useCallback(async () => {
    const response = await fetch("/api/auth/me");
    if (!response.ok) {
      setSessionUser(null);
      setBoards([]);
      setBoardsError("");
      return null;
    }
    const data = (await response.json()) as { user?: SessionUser | null };
    const user = data.user ?? null;
    setSessionUser(user);
    if (!user) {
      setBoards([]);
      setBoardsError("");
      return null;
    }
    syncProfileWithSession(user);
    if (user.activeGroup?.id) {
      await fetchBoards();
    } else {
      setBoards([]);
      setBoardsError("");
    }
    return user;
  }, [fetchBoards, syncProfileWithSession]);

  useEffect(() => {
    const boot = async () => {
      try {
        await fetchSession();
      } catch {
        setSessionUser(null);
        setBoards([]);
      }
    };
    void boot();
  }, [fetchSession]);

  const rememberName = (value: string) => {
    const trimmed = sanitizeName(value);
    if (!trimmed) return;
    const next = {
      ...profile,
      id: sessionUser?.id ?? profile.id,
      name: trimmed,
      nameLocked: false
    };
    setProfile(next);
    setNameDraft(trimmed);
    saveProfile(next, lobbyScope);
  };

  const persistBoardProfile = (slug: string) => {
    const trimmed = sanitizeName(nameDraft);
    if (!trimmed) return;
    const next = {
      ...profile,
      id: sessionUser?.id ?? profile.id,
      name: trimmed,
      nameLocked: true
    };
    saveProfile(next, slug);
  };

  const handleCreate = async () => {
    setJoinError("");
    if (!sessionUser?.activeGroup?.id) {
      setGroupError("Select or join a team before creating boards.");
      return;
    }

    rememberName(nameDraft);
    const title = eventName.trim() || titleFromSlug(upcomingSlug);

    try {
      const response = await fetch("/api/boards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: upcomingSlug,
          title,
          carryOpenActions: carryOpenActions && Boolean(latestCarrySource)
        })
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setJoinError(data.error || "Unable to create board.");
        return;
      }
      persistBoardProfile(upcomingSlug);
      router.push(`/board/${upcomingSlug}`);
    } catch {
      setJoinError("Unable to create board.");
    }
  };

  const handleJoinBoard = () => {
    setJoinError("");
    const slug = slugify(joinCode);
    if (!slug) {
      setJoinError("Enter a valid board code.");
      return;
    }
    if (!sessionUser?.groups.length) {
      setGroupError("Join a team before opening a board.");
      return;
    }

    rememberName(nameDraft);
    persistBoardProfile(slug);
    router.push(`/board/${slug}`);
  };

  const handleAuthSubmit = async () => {
    setAuthError("");

    const payload =
      authMode === "register"
        ? {
            name: authName.trim(),
            email: authEmail.trim(),
            password: authPassword,
            groupCode: authGroupCode.trim(),
            groupName: authGroupName.trim()
          }
        : {
            email: authEmail.trim(),
            password: authPassword
          };

    try {
      const response = await fetch(`/api/auth/${authMode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = (await response.json().catch(() => ({}))) as {
        user?: SessionUser;
        error?: string;
      };
      if (!response.ok || !data.user) {
        setAuthError(data.error || "Authentication failed.");
        return;
      }
      setSessionUser(data.user);
      syncProfileWithSession(data.user);
      if (data.user.activeGroup?.id) {
        await fetchBoards();
      } else {
        setBoards([]);
      }
      setAuthPassword("");
      setAuthGroupCode("");
      setAuthGroupName("");
      setGroupError("");
      setBoardsError("");
    } catch {
      setAuthError("Authentication failed.");
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setSessionUser(null);
    setBoards([]);
    setBoardsLoading(false);
    setBoardsError("");
    setGroupError("");
  };

  const handleSwitchGroup = async (groupId: string) => {
    if (!sessionUser || sessionUser.activeGroup?.id === groupId) return;
    setGroupError("");

    try {
      const response = await fetch("/api/groups/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId })
      });
      const data = (await response.json().catch(() => ({}))) as {
        user?: SessionUser;
        error?: string;
      };
      if (!response.ok || !data.user) {
        setGroupError(data.error || "Unable to switch group.");
        return;
      }
      setSessionUser(data.user);
      syncProfileWithSession(data.user);
      if (data.user.activeGroup?.id) {
        await fetchBoards();
      } else {
        setBoards([]);
      }
    } catch {
      setGroupError("Unable to switch group.");
    }
  };

  const handleCreateGroup = async () => {
    if (!sessionUser) return;
    setGroupError("");

    try {
      const response = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", name: groupNameDraft.trim() })
      });
      const data = (await response.json().catch(() => ({}))) as {
        user?: SessionUser;
        error?: string;
      };
      if (!response.ok || !data.user) {
        setGroupError(data.error || "Unable to create group.");
        return;
      }
      setSessionUser(data.user);
      syncProfileWithSession(data.user);
      if (data.user.activeGroup?.id) {
        await fetchBoards();
      } else {
        setBoards([]);
      }
      setGroupNameDraft("");
    } catch {
      setGroupError("Unable to create group.");
    }
  };

  const handleJoinGroup = async () => {
    if (!sessionUser) return;
    setGroupError("");

    try {
      const response = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join", code: groupCodeDraft.trim() })
      });
      const data = (await response.json().catch(() => ({}))) as {
        user?: SessionUser;
        error?: string;
      };
      if (!response.ok || !data.user) {
        setGroupError(data.error || "Unable to join group.");
        return;
      }
      setSessionUser(data.user);
      syncProfileWithSession(data.user);
      if (data.user.activeGroup?.id) {
        await fetchBoards();
      } else {
        setBoards([]);
      }
      setGroupCodeDraft("");
    } catch {
      setGroupError("Unable to join group.");
    }
  };

  const handleResetRequest = async () => {
    setResetError("");
    setResetMessage("");
    setLastResetToken("");

    try {
      const response = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resetEmail.trim() })
      });
      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        resetToken?: string;
        error?: string;
      };
      if (!response.ok) {
        setResetError(data.error || "Could not request reset.");
        return;
      }
      setResetMessage(data.message || "If the account exists, reset code was generated.");
      setLastResetToken(data.resetToken || "");
    } catch {
      setResetError("Could not request reset.");
    }
  };

  const handleResetConfirm = async () => {
    setResetError("");
    setResetMessage("");

    try {
      const response = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: resetToken.trim(),
          password: resetPassword
        })
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setResetError(data.error || "Could not reset password.");
        return;
      }
      setResetMessage("Password updated. You can sign in now.");
      setResetToken("");
      setResetPassword("");
      setLastResetToken("");
      setAuthMode("login");
    } catch {
      setResetError("Could not reset password.");
    }
  };

  return (
    <div className="px-6 py-12">
      <div className="mx-auto flex max-w-6xl flex-col gap-8">
        <header className="space-y-3">
          <span className="chip">Retro Bloom</span>
          <h1 className="text-4xl font-display text-slate-900 sm:text-5xl">
            Run retros your team actually wants to join.
          </h1>
          <p className="max-w-3xl text-lg text-slate-600">
            One clean workspace to create, join, and revisit team retros by group.
          </p>
        </header>

        {!sessionUser ? (
          <section className="mx-auto w-full max-w-xl glass-panel p-6">
            <div className="mb-4 flex items-center gap-2">
              <button
                onClick={() => {
                  setAuthMode("register");
                  setAuthError("");
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  authMode === "register"
                    ? "bg-slate-900 text-white"
                    : "border border-white/70 bg-white/80 text-slate-600"
                }`}
              >
                Register
              </button>
              <button
                onClick={() => {
                  setAuthMode("login");
                  setAuthError("");
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  authMode === "login"
                    ? "bg-slate-900 text-white"
                    : "border border-white/70 bg-white/80 text-slate-600"
                }`}
              >
                Login
              </button>
            </div>

            <div className="grid gap-3">
              {authMode === "register" ? (
                <>
                  <input
                    value={authName}
                    onChange={(event) => setAuthName(event.target.value)}
                    placeholder="Full name"
                    className="w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />
                  <input
                    value={authGroupName}
                    onChange={(event) => setAuthGroupName(event.target.value)}
                    placeholder="Create team name (optional)"
                    className="w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />
                  <input
                    value={authGroupCode}
                    onChange={(event) => setAuthGroupCode(event.target.value)}
                    placeholder="Or join with team code"
                    className="w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />
                </>
              ) : null}
              <input
                value={authEmail}
                onChange={(event) => setAuthEmail(event.target.value)}
                placeholder="Email"
                className="w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
              />
              <input
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                type="password"
                placeholder="Password"
                className="w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
              />
              {authErrorMessage ? <p className="text-xs font-semibold text-rose-600">{authErrorMessage}</p> : null}
              <button
                onClick={handleAuthSubmit}
                className="rounded-full bg-slate-900 px-5 py-2 text-sm font-semibold text-white"
              >
                {authMode === "register" ? "Create account" : "Sign in"}
              </button>
            </div>

            <details className="mt-4 rounded-2xl border border-white/70 bg-white/70 p-3">
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                Forgot password
              </summary>
              <div className="mt-3 grid gap-2">
                <input
                  value={resetEmail}
                  onChange={(event) => setResetEmail(event.target.value)}
                  placeholder="Email"
                  className="rounded-xl border border-white/70 bg-white/90 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                />
                <button
                  onClick={handleResetRequest}
                  className="rounded-full border border-slate-900 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                >
                  Generate reset code
                </button>
                {lastResetToken ? (
                  <p className="text-xs text-slate-600">
                    Reset code: <span className="font-semibold text-slate-900">{lastResetToken}</span>
                  </p>
                ) : null}
                <input
                  value={resetToken}
                  onChange={(event) => setResetToken(event.target.value)}
                  placeholder="Reset code"
                  className="rounded-xl border border-white/70 bg-white/90 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                />
                <input
                  value={resetPassword}
                  onChange={(event) => setResetPassword(event.target.value)}
                  type="password"
                  placeholder="New password"
                  className="rounded-xl border border-white/70 bg-white/90 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                />
                <button
                  onClick={handleResetConfirm}
                  className="rounded-full bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                >
                  Reset password
                </button>
                {resetError ? <p className="text-xs font-semibold text-rose-600">{resetError}</p> : null}
                {resetMessage ? <p className="text-xs text-slate-600">{resetMessage}</p> : null}
              </div>
            </details>
          </section>
        ) : (
          <section className="grid gap-6 lg:grid-cols-[1.1fr,0.9fr]">
            <div className="glass-panel space-y-5 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-display text-slate-900">Workspace</h2>
                  <p className="text-sm text-slate-600">Signed in as {sessionUser.name}</p>
                </div>
                <button
                  onClick={handleLogout}
                  className="rounded-full border border-white/70 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600"
                >
                  Log out
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                  Active team
                </p>
                <div className="flex flex-wrap gap-2">
                  {sessionUser.groups.map((group) => {
                    const isActive = sessionUser.activeGroup?.id === group.id;
                    return (
                      <button
                        key={group.id}
                        onClick={() => handleSwitchGroup(group.id)}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                          isActive
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-white/70 bg-white/80 text-slate-600"
                        }`}
                      >
                        {group.name}
                      </button>
                    );
                  })}
                </div>
                {sessionUser.activeGroup ? (
                  <p className="text-xs text-slate-500">Team code: {sessionUser.activeGroup.code}</p>
                ) : null}
              </div>

              <details className="rounded-2xl border border-white/70 bg-white/75 p-3">
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                  Manage teams
                </summary>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <input
                    value={groupNameDraft}
                    onChange={(event) => setGroupNameDraft(event.target.value)}
                    placeholder="New team name"
                    className="rounded-xl border border-white/70 bg-white/90 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />
                  <button
                    onClick={handleCreateGroup}
                    className="rounded-full bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                  >
                    Create team
                  </button>
                  <input
                    value={groupCodeDraft}
                    onChange={(event) => setGroupCodeDraft(event.target.value)}
                    placeholder="Join team code"
                    className="rounded-xl border border-white/70 bg-white/90 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />
                  <button
                    onClick={handleJoinGroup}
                    className="rounded-full border border-slate-900 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                  >
                    Join team
                  </button>
                </div>
                {groupError ? <p className="mt-2 text-xs font-semibold text-rose-600">{groupError}</p> : null}
              </details>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                    Display name
                  </label>
                  <input
                    value={nameDraft}
                    onChange={(event) => setNameDraft(event.target.value)}
                    onBlur={(event) => rememberName(event.target.value)}
                    className="mt-2 w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                    placeholder="Your board name"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                    New retro name
                  </label>
                  <input
                    value={eventName}
                    onChange={(event) => setEventName(event.target.value)}
                    className="mt-2 w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                    placeholder="Sprint 32 Retro"
                  />
                  <p className="mt-1 text-xs text-slate-500">Code: {upcomingSlug}</p>
                </div>
              </div>

              {latestCarrySource ? (
                <label className="flex items-start gap-3 rounded-2xl border border-white/70 bg-white/75 p-3 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    checked={carryOpenActions}
                    onChange={(event) => setCarryOpenActions(event.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-amber-200"
                  />
                  <span>
                    Bring{" "}
                    <span className="font-semibold text-slate-900">
                      {latestCarrySource.open_action_count} open action
                      {latestCarrySource.open_action_count === 1 ? "" : "s"}
                    </span>{" "}
                    forward from{" "}
                    <span className="font-semibold text-slate-900">{latestCarrySource.title}</span>.
                    They’ll appear in the new board’s action column as carried items.
                  </span>
                </label>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  onClick={handleCreate}
                  disabled={!sessionUser.activeGroup?.id}
                  className={`rounded-full px-5 py-2.5 text-sm font-semibold ${
                    sessionUser.activeGroup?.id
                      ? "bg-slate-900 text-white"
                      : "cursor-not-allowed bg-slate-300 text-white"
                  }`}
                >
                  Create board
                </button>
                <div className="flex gap-2">
                  <input
                    value={joinCode}
                    onChange={(event) => {
                      setJoinCode(event.target.value);
                      setJoinError("");
                    }}
                    className="w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                    placeholder="Board code"
                  />
                  <button
                    onClick={handleJoinBoard}
                    className="rounded-full border border-slate-900 bg-white/90 px-4 py-2 text-sm font-semibold text-slate-900"
                  >
                    Join
                  </button>
                </div>
              </div>
              {joinErrorMessage ? <p className="text-xs font-semibold text-rose-600">{joinErrorMessage}</p> : null}
            </div>

            <div className="glass-panel space-y-4 p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-display text-slate-900">Previous retros</h2>
                {boardsLoading ? null : <span className="chip">{boards.length}</span>}
              </div>

              {boardsLoading && (
                <div className="overflow-hidden rounded-full h-1 bg-amber-100">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all duration-[3000ms] ease-out"
                    style={{ width: "85%" }}
                  />
                </div>
              )}

              {boardsError ? (
                <p className="text-sm text-rose-600">{boardsError}</p>
              ) : boardsLoading ? (
                <div className="space-y-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="note-card p-4 animate-pulse">
                      <div className="mb-3 h-4 w-3/4 rounded-full bg-slate-200/80" />
                      <div className="mb-3 h-3 w-1/3 rounded-full bg-slate-100/80" />
                      <div className="flex gap-2">
                        <div className="h-5 w-16 rounded-full bg-slate-100/80" />
                        <div className="h-5 w-20 rounded-full bg-slate-100/80" />
                        <div className="h-5 w-14 rounded-full bg-slate-100/80" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : boards.length ? (
                <div className="space-y-3">
                  {boards.map((board) => (
                    <Link
                      key={board.id}
                      href={`/board/${board.slug}`}
                      className="note-card block p-4 transition hover:-translate-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-800">{board.title}</p>
                          <p className="text-xs text-slate-500">{board.slug}</p>
                        </div>
                        <span className="text-xs text-slate-500">
                          {new Date(board.updated_at ?? board.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <span className="chip">{board.note_count} notes</span>
                        <span className="chip">{board.open_action_count} open actions</span>
                        <span className="chip">{board.completed_action_count} planted</span>
                        {board.carried_action_count ? (
                          <span className="chip">{board.carried_action_count} carried</span>
                        ) : null}
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  No retros yet for this team. Create your first board.
                </p>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
