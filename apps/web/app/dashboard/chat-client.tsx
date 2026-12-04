"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { startGuestSession } from "@/utils/start-guest";
import {
  CHAT_STEPS,
  FREE_LIMIT_MESSAGE,
  UPLOAD_STEPS,
  type PipelineStep,
} from "@/utils/pipeline";
import { PipelineSteps } from "./pipeline-steps";
import { MessageBody } from "./message-body";
import { SidePanel, type PanelTab } from "./side-panel";
import type {
  Citation,
  DocumentStat,
  GraphData,
  Message,
  Session,
} from "./types";

const UPLOAD_WEIGHTS = { upload: 1, read: 1, chunk: 1, embed: 6, save: 1 };

const time = (ms?: number) =>
  ms
    ? new Date(ms).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

const upsertStep = (m: Message, step: PipelineStep): Message => ({
  ...m,
  steps: {
    ...m.steps,
    [step.id]: { ...m.steps?.[step.id], ...step },
  },
});

const shortModel = (model?: string) =>
  model ? model.replace(/^[^/]+\//, "").replace(/:free$/, "") : "";

export default function ChatClient({
  userEmail,
  isGuest,
  guestId,
  engine,
}: {
  userEmail: string | null;
  isGuest: boolean;
  guestId: string | null;
  engine: { chatModels: string[]; embeddingModel: string; chunkChars: number };
}) {
  const signedIn = !!userEmail || isGuest;
  const router = useRouter();
  const supabase = createClient();

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [lastModel, setLastModel] = useState<string | null>(null);

  const [keyLast4, setKeyLast4] = useState<string | null>(null);
  const [tempApiKey, setTempApiKey] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState(false);
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);

  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [section, setSection] = useState<"history" | "settings" | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [documents, setDocuments] = useState<DocumentStat[]>([]);
  const [storage, setStorage] = useState({
    percentage: 0,
    totalChunks: 0,
    maxChunks: 10000,
  });
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [scope, setScope] = useState<string[]>([]);

  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>("sources");
  const [maximized, setMaximized] = useState(false);
  const [sourcesFor, setSourcesFor] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const [graphs, setGraphs] = useState<Record<string, GraphData>>({});
  const [graphSource, setGraphSource] = useState<string | null>(null);
  const [graphLoading, setGraphLoading] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const patch = (id: string, fn: (m: Message) => Message) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));

  useEffect(() => {
    if (!userEmail) return;
    fetch("/api/user/key")
      .then((res) => res.json())
      .then((data) => setKeyLast4(data.last4 ?? null))
      .catch((err) => console.error("Failed to load API key", err));
  }, [userEmail]);

  useEffect(() => {
    const onResize = () => setIsSidebarOpen(window.innerWidth >= 1024);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const fetchStorage = useCallback(async () => {
    if (!signedIn) return;
    const res = await fetch("/api/storage").catch(() => null);
    if (res?.ok) setStorage(await res.json());
  }, [signedIn]);

  const fetchDocuments = useCallback(async () => {
    if (!signedIn) return;
    const res = await fetch("/api/documents").catch(() => null);
    if (res?.ok) setDocuments(await res.json());
  }, [signedIn]);

  const fetchSessions = useCallback(async () => {
    if (!signedIn) return;
    const res = await fetch("/api/sessions").catch(() => null);
    if (res?.ok) setSessions(await res.json());
  }, [signedIn]);

  useEffect(() => {
    fetchStorage();
    fetchDocuments();
    fetchSessions();
  }, [fetchStorage, fetchDocuments, fetchSessions]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  const requireSignIn = () => {
    if (signedIn) return false;
    setShowAuthModal(true);
    return true;
  };

  const closeSidebarOnMobile = () => {
    if (window.innerWidth < 1024) setIsSidebarOpen(false);
  };

  const loadSession = async (sessionId: string) => {
    const res = await fetch(`/api/sessions/${sessionId}/messages`).catch(
      () => null,
    );
    if (!res?.ok) return;
    const rows: {
      id: string;
      role: "user" | "assistant";
      content: string;
      createdAt?: string;
      metadata?: { citations?: Citation[]; model?: string } | null;
    }[] = await res.json();
    setMessages(
      rows.map((r) => ({
        id: r.id,
        role: r.role,
        content: r.content,
        kind: "chat",
        createdAt: r.createdAt ? Date.parse(r.createdAt) : undefined,
        citations: (r.metadata?.citations ?? []).map((c, i) => ({
          ...c,
          n: c.n ?? i + 1,
        })),
        model: r.metadata?.model,
      })),
    );
    setCurrentSessionId(sessionId);
    setSourcesFor(null);
    closeSidebarOnMobile();
  };

  const startNewSession = () => {
    if (requireSignIn()) return;
    setCurrentSessionId(null);
    setMessages([]);
    setSourcesFor(null);
    closeSidebarOnMobile();
  };

  const handleSignOut = async () => {
    if (isGuest) {
      await fetch("/api/guest/end", { method: "POST" });
      await supabase.auth.signOut();
      window.location.href = "/";
    } else if (userEmail) {
      await supabase.auth.signOut();
      router.push("/login");
    } else {
      router.push("/login");
    }
  };

  const openKeyModal = () => {
    setTempApiKey("");
    setKeyError(null);
    setShowApiKeyModal(true);
  };

  const saveApiKey = async () => {
    if (requireSignIn()) return;
    setSavingKey(true);
    setKeyError(null);
    try {
      const res = await fetch("/api/user/key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: tempApiKey }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setKeyError(body.error || `Could not save the key (${res.status})`);
        return;
      }
      setKeyLast4(body.last4 ?? null);
      setTempApiKey("");
      setShowApiKeyModal(false);
    } catch {
      setKeyError("Could not save the key. Check your connection.");
    } finally {
      setSavingKey(false);
    }
  };

  const openSources = (messageId: string, n: number | null) => {
    setSourcesFor(messageId);
    setHighlighted(n);
    setPanelTab("sources");
    setPanelOpen(true);
  };

  const openGraph = (source: string) => {
    setGraphSource(source);
    setPanelTab("graph");
    setPanelOpen(true);
  };

  const buildGraph = async (source: string) => {
    if (requireSignIn()) return;
    closeSidebarOnMobile();
    if (graphs[source]) {
      openGraph(source);
      return;
    }
    setGraphLoading(source);
    setGraphSource(source);
    setPanelTab("graph");
    setPanelOpen(true);
    try {
      const res = await fetch(
        `/api/documents/graph?source=${encodeURIComponent(source)}`,
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `Failed (${res.status})`);
      setGraphs((g) => ({ ...g, [source]: body as GraphData }));
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          kind: "graph",
          content: "",
          graphSource: source,
          createdAt: Date.now(),
        },
      ]);
    } catch (err) {
      alert(
        `Could not build graph: ${err instanceof Error ? err.message : err}`,
      );
      setPanelOpen(false);
    } finally {
      setGraphLoading(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const msgId = crypto.randomUUID();
    setIsUploading(true);
    setMessages((prev) => [
      ...prev,
      {
        id: msgId,
        role: "assistant",
        kind: "upload",
        content: file.name,
        isStreaming: true,
        stepOrder: UPLOAD_STEPS,
        steps: {
          upload: {
            id: "upload",
            status: "active",
            detail: `${file.name} · ${(file.size / 1024).toFixed(0)} KB`,
          },
        },
        createdAt: Date.now(),
      },
    ]);

    const fail = (error: string, errorTitle?: string) =>
      patch(msgId, (m) => {
        const active =
          UPLOAD_STEPS.find((id) => m.steps?.[id]?.status === "active") ??
          "upload";
        return {
          ...upsertStep(m, { id: active, status: "error", detail: error }),
          error: true,
          errorTitle,
        };
      });

    const startedAt = Date.now();
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/ingest", {
        method: "POST",
        body: formData,
        headers: { Accept: "application/x-ndjson" },
      });
      patch(msgId, (m) =>
        upsertStep(m, {
          id: "upload",
          status: "done",
          ms: Date.now() - startedAt,
        }),
      );
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        fail(body.error || `Upload failed (${res.status})`, body.title);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.type === "step") {
            const { type: _type, ...step } = event;
            void _type;
            patch(msgId, (m) => upsertStep(m, step as PipelineStep));
          } else if (event.type === "error") {
            fail(event.error);
          } else if (event.type === "done") {
            finished = true;
          }
        }
      }
      if (finished) {
        setScope((s) => (s.includes(file.name) ? s : [...s, file.name]));
        fetchDocuments();
        fetchStorage();
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : "Upload failed");
    } finally {
      patch(msgId, (m) => ({ ...m, isStreaming: false }));
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || isStreaming || requireSignIn()) return;

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: "user",
      kind: "chat",
      content: input.trim(),
      scope,
      createdAt: Date.now(),
    };
    const assistantId = crypto.randomUUID();
    const history = messages
      .filter((m) => (m.kind ?? "chat") === "chat" && !m.error && m.content)
      .concat(userMsg)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [
      ...prev,
      userMsg,
      {
        id: assistantId,
        role: "assistant",
        kind: "chat",
        content: "",
        isStreaming: true,
        stepOrder: CHAT_STEPS,
        steps: {},
        createdAt: Date.now(),
      },
    ]);
    setInput("");
    setIsStreaming(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: history,
          sessionId: currentSessionId,
          steps: true,
          sources: scope,
        }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Request failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let inBody = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if (!inBody) {
          let idx;
          while (!inBody && (idx = buffer.indexOf("\n\n")) !== -1) {
            const frame = buffer.slice(0, idx);
            if (frame.startsWith("step:")) {
              const step = JSON.parse(frame.slice(5)) as PipelineStep;
              patch(assistantId, (m) => upsertStep(m, step));
            } else if (frame.startsWith("metadata:")) {
              const meta = JSON.parse(frame.slice(9));
              if (meta.sessionId && !currentSessionId) {
                setCurrentSessionId(meta.sessionId);
              }
              if (typeof meta.model === "string") setLastModel(meta.model);
              patch(assistantId, (m) => ({
                ...m,
                citations: meta.citations ?? [],
                model: meta.model,
              }));
              inBody = true;
            } else if (frame.startsWith("error:")) {
              throw new Error(JSON.parse(frame.slice(6)).error);
            } else {
              inBody = true;
              break;
            }
            buffer = buffer.slice(idx + 2);
          }
          if (!inBody) continue;
        }
        if (buffer) {
          const text = buffer;
          buffer = "";
          patch(assistantId, (m) => ({ ...m, content: m.content + text }));
        }
      }
      fetchSessions();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Connection error";
      patch(assistantId, (m) => {
        const failed =
          CHAT_STEPS.find((id) => m.steps?.[id]?.status === "error") ??
          CHAT_STEPS.find((id) => m.steps?.[id]?.status === "active") ??
          "generate";
        const steps = Object.fromEntries(
          Object.entries(m.steps ?? {}).map(([id, s]) => [
            id,
            s.status === "active"
              ? { ...s, status: "pending" as const, detail: "stopped" }
              : s,
          ]),
        );
        return {
          ...upsertStep(
            { ...m, steps },
            { id: failed, status: "error", detail: message },
          ),
          error: true,
          content:
            m.content ||
            (message === FREE_LIMIT_MESSAGE
              ? message
              : `Something went wrong: ${message}`),
          limitOnChat: message === FREE_LIMIT_MESSAGE && failed === "generate",
        };
      });
    } finally {
      setIsStreaming(false);
      patch(assistantId, (m) => ({ ...m, isStreaming: false }));
    }
  };

  const sourcesMessage =
    messages.find((m) => m.id === sourcesFor) ??
    [...messages].reverse().find((m) => m.citations?.length);
  const panelCitations = sourcesMessage?.citations ?? [];
  const lastCitedId = [...messages]
    .reverse()
    .find((m) => m.citations?.length)?.id;
  const totalChunks = documents.reduce((a, d) => a + d.chunkCount, 0);

  const navRow =
    "w-full flex items-center justify-between px-5 py-3.5 border-b-2 border-[#1A1A1A] text-[13px] font-semibold transition-colors";

  return (
    <div className="flex h-screen w-full text-[#1A1A1A] overflow-hidden selection:bg-[#92B57A] selection:text-white">
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 bg-black/40 z-40 lg:hidden"
        />
      )}

      {isSidebarOpen && (
        <aside className="fixed lg:static z-50 w-[280px] h-full shrink-0 border-r-2 border-[#1A1A1A] flex flex-col bg-white">
          <div className="bg-[#92B57A] border-b-2 border-[#1A1A1A] px-5 h-16 flex items-center gap-2.5 shrink-0">
            <div className="w-4 h-4 bg-white border-2 border-[#1A1A1A]" />
            <span className="font-display font-black uppercase text-xl tracking-tight">
              Ragatouille
            </span>
          </div>

          <nav className="flex flex-col shrink-0">
            <button
              onClick={startNewSession}
              className={`${navRow} bg-[#D1D1F7] hover:bg-[#c3c3f3]`}
            >
              <span>✎ New chat</span>
              <span className="text-lg leading-none">+</span>
            </button>
            <button
              onClick={() => {
                if (requireSignIn()) return;
                setSection(section === "history" ? null : "history");
                fetchSessions();
              }}
              className={`${navRow} ${section === "history" ? "bg-[#F9F8F3]" : "hover:bg-[#F9F8F3]"}`}
            >
              <span>◷ History</span>
              <span className="font-mono text-[11px] opacity-60">
                {sessions.length}
              </span>
            </button>
            {section === "history" && (
              <div className="bg-[#F9F8F3] border-b-2 border-[#1A1A1A] p-2 max-h-[260px] overflow-y-auto space-y-1">
                {sessions.length === 0 ? (
                  <div className="p-3 text-[12px] opacity-50 text-center">
                    No past chats
                  </div>
                ) : (
                  sessions.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => loadSession(s.id)}
                      className={`w-full text-left px-3 py-2 rounded-md text-[13px] truncate border ${currentSessionId === s.id ? "bg-[#92B57A] text-white border-[#1A1A1A]" : "bg-white border-[#1A1A1A]/15 hover:border-[#1A1A1A]"}`}
                    >
                      {s.title}
                    </button>
                  ))
                )}
              </div>
            )}
            <button
              onClick={() =>
                setSection(section === "settings" ? null : "settings")
              }
              className={`${navRow} ${section === "settings" ? "bg-[#F9F8F3]" : "hover:bg-[#F9F8F3]"}`}
            >
              <span>⚙ Settings</span>
              <span className="text-[10px]">
                {section === "settings" ? "▾" : "▸"}
              </span>
            </button>
            {section === "settings" && (
              <div className="bg-[#F9F8F3] border-b-2 border-[#1A1A1A] p-4 space-y-3 text-[12px]">
                {[
                  [
                    "LLM engine",
                    lastModel ?? engine.chatModels[0],
                    lastModel
                      ? "answered your last message"
                      : `OpenRouter free, ${engine.chatModels.length - 1} fallbacks`,
                  ],
                  ["Embeddings", engine.embeddingModel, "1536 dims"],
                  [
                    "Chunking",
                    `up to ${engine.chunkChars} chars`,
                    "1-sentence overlap",
                  ],
                  ["Search", "Hybrid: full-text + vector", "fused with RRF"],
                ].map(([label, value, note]) => (
                  <div key={label}>
                    <div className="font-mono text-[10px] uppercase tracking-wider opacity-50">
                      {label}
                    </div>
                    <div className="font-semibold break-all">{value}</div>
                    <div className="opacity-50">{note}</div>
                  </div>
                ))}
                {isGuest && guestId && (
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider opacity-50">
                      Guest ID
                    </div>
                    <div className="font-semibold font-mono">{guestId}</div>
                    <div className="opacity-50">
                      Only this ID sees your chats and documents. Deleted on
                      sign out or after 24h idle.
                    </div>
                  </div>
                )}
                {!isGuest && userEmail && (
                  <div className="pt-3 border-t border-[#1A1A1A]/20">
                    <div className="font-mono text-[10px] uppercase tracking-wider opacity-50">
                      Your OpenRouter key (optional)
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="font-mono bg-black/5 px-2 py-0.5 rounded">
                        {keyLast4 ? `sk-or-…${keyLast4}` : "Not set"}
                      </span>
                      <button
                        onClick={openKeyModal}
                        className="rounded-md bg-[#1A1A1A] text-white px-2.5 py-1 text-[11px] font-semibold hover:bg-[#92B57A]"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </nav>

          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between px-5 pt-4 pb-2 font-mono text-[10px] uppercase tracking-wider opacity-60">
              <span>Indexed corpus</span>
              <span>{totalChunks} chunks</span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 space-y-1.5">
              {documents.length === 0 ? (
                <div className="px-2 py-4 text-[12px] opacity-50">
                  No documents yet. Use the 📎 button to add a PDF, Word or text
                  file.
                </div>
              ) : (
                documents.map((doc) => {
                  const inScope = scope.includes(doc.source);
                  return (
                    <div
                      key={doc.source}
                      className={`rounded-md border px-2.5 py-2 ${inScope ? "border-[#1A1A1A] bg-[#D1D1F7]/40" : "border-[#1A1A1A]/15 bg-[#F9F8F3]"}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          onClick={() =>
                            setScope((s) =>
                              inScope
                                ? s.filter((x) => x !== doc.source)
                                : [...s, doc.source],
                            )
                          }
                          className="min-w-0 flex items-center gap-2 text-left"
                          title={
                            inScope
                              ? "Remove from question scope"
                              : "Ask questions about this file only"
                          }
                        >
                          <span
                            className={`shrink-0 w-3.5 h-3.5 rounded-sm border border-[#1A1A1A] text-[9px] leading-none flex items-center justify-center ${inScope ? "bg-[#1A1A1A] text-white" : "bg-white"}`}
                          >
                            {inScope ? "✓" : ""}
                          </span>
                          <span className="truncate text-[13px] font-medium">
                            {doc.source}
                          </span>
                        </button>
                        <span className="font-mono text-[11px] opacity-50 shrink-0">
                          {doc.chunkCount}
                        </span>
                      </div>
                      <button
                        onClick={() => buildGraph(doc.source)}
                        disabled={graphLoading === doc.source}
                        className="mt-1.5 ml-5 text-[11px] font-medium underline decoration-dotted underline-offset-2 opacity-70 hover:opacity-100 disabled:opacity-40"
                        title="Counts which terms appear together in the same chunk. Not semantic, no AI/LLM."
                      >
                        {graphLoading === doc.source
                          ? "Building…"
                          : graphs[doc.source]
                            ? "Open keyword graph"
                            : "Build keyword graph"}{" "}
                        <span className="opacity-60">(no AI)</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="p-4 border-t-2 border-[#1A1A1A] space-y-3 shrink-0">
            <div className="flex justify-between font-mono text-[10px] uppercase tracking-wider">
              <span>
                Storage ({storage.totalChunks}/{storage.maxChunks})
              </span>
              <span className="text-[#5f8a43]">{storage.percentage}%</span>
            </div>
            <div className="h-2 rounded-full border border-[#1A1A1A] bg-[#F9F8F3] overflow-hidden">
              <div
                className="h-full bg-[#92B57A]"
                style={{ width: `${storage.percentage}%` }}
              />
            </div>
            <button
              onClick={() => {
                if (requireSignIn()) return;
                fileInputRef.current?.click();
              }}
              disabled={isUploading}
              className="w-full rounded-md border-2 border-[#1A1A1A] bg-white py-2 text-[13px] font-semibold shadow-[3px_3px_0_0_#1A1A1A] hover:bg-[#D1D1F7] disabled:opacity-50"
            >
              ⊕ Add document
            </button>
            <button
              onClick={handleSignOut}
              className="w-full text-[12px] font-semibold opacity-60 hover:opacity-100"
            >
              {signedIn ? "Sign out" : "Sign in"}
            </button>
          </div>
        </aside>
      )}

      <main className="flex-1 min-w-0 flex flex-col h-full bg-[#F9F8F3]">
        <header className="h-16 border-b-2 border-[#1A1A1A] bg-white flex items-center justify-between gap-3 px-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="w-9 h-9 rounded-md border-2 border-[#1A1A1A] flex items-center justify-center shadow-[2px_2px_0_0_#1A1A1A]"
              title={isSidebarOpen ? "Close sidebar" : "Open sidebar"}
            >
              ☰
            </button>
            <button
              onClick={() => {
                setPanelTab("graph");
                setPanelOpen(!(panelOpen && panelTab === "graph"));
              }}
              className={`rounded-full border px-3 py-1 text-[12px] font-medium ${panelOpen && panelTab === "graph" ? "border-[#1A1A1A] bg-[#D1D1F7]" : "border-[#1A1A1A]/30 bg-white hover:border-[#1A1A1A]"}`}
            >
              ✲ Graph
            </button>
            <button
              onClick={() => {
                setPanelTab("sources");
                setPanelOpen(!(panelOpen && panelTab === "sources"));
              }}
              className={`rounded-full border px-3 py-1 text-[12px] font-medium ${panelOpen && panelTab === "sources" ? "border-[#1A1A1A] bg-[#D1D1F7]" : "border-[#1A1A1A]/30 bg-white hover:border-[#1A1A1A]"}`}
            >
              ▤ Sources ({panelCitations.length})
            </button>
          </div>
          <div className="font-mono text-[10px] uppercase tracking-wider opacity-50 truncate">
            {userEmail ||
              (isGuest
                ? `guest ${guestId ?? ""} · resets on sign out`
                : "not signed in")}
          </div>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            {!signedIn ? (
              <div className="py-24 text-center space-y-6">
                <div className="font-display font-black text-3xl sm:text-5xl uppercase tracking-tight">
                  Sign in to explore your documents
                </div>
                <Link
                  href="/login"
                  className="inline-block rounded-md bg-[#D1D1F7] border-2 border-[#1A1A1A] font-semibold py-3 px-8 shadow-[4px_4px_0_0_#1A1A1A]"
                >
                  Go to login
                </Link>
              </div>
            ) : messages.length === 0 ? (
              <div className="py-20 text-center space-y-3">
                <div className="font-display font-black text-4xl sm:text-6xl uppercase tracking-tight opacity-15">
                  Ask anything
                  <br />
                  about your data
                </div>
                <p className="text-sm opacity-60">
                  Add a document with 📎, tick files in the sidebar to scope
                  your question, then ask.
                </p>
              </div>
            ) : (
              messages.map((msg) =>
                msg.role === "user" ? (
                  <div key={msg.id} className="flex flex-col items-end">
                    <div className="font-mono text-[10px] uppercase tracking-wider opacity-50 mb-1.5">
                      You · {time(msg.createdAt)}
                    </div>
                    <div className="max-w-[85%] rounded-xl border-2 border-[#1A1A1A] bg-white px-4 py-3 text-[15px] shadow-[3px_3px_0_0_#92B57A] whitespace-pre-wrap">
                      {msg.content}
                      {!!msg.scope?.length && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {msg.scope.map((s) => (
                            <span
                              key={s}
                              className="rounded border border-[#1A1A1A]/30 bg-[#F9F8F3] px-1.5 py-px font-mono text-[11px]"
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : msg.kind === "upload" ? (
                  <div
                    key={msg.id}
                    className="rounded-xl border-2 border-[#1A1A1A] bg-white p-4 shadow-[4px_4px_0_0_#D1D1F7]"
                  >
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full ${msg.error ? "bg-[#B4442C]" : msg.isStreaming ? "bg-[#E0B341] animate-pulse" : "bg-[#92B57A]"}`}
                        />
                        <span className="font-semibold text-[14px] truncate">
                          {msg.error
                            ? (msg.errorTitle ??
                              `Could not index ${msg.content}`)
                            : msg.isStreaming
                              ? `Indexing ${msg.content}…`
                              : `Indexed ${msg.content}`}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] opacity-50 shrink-0">
                        {time(msg.createdAt)}
                      </span>
                    </div>
                    <PipelineSteps
                      title="Ingestion pipeline"
                      order={msg.stepOrder ?? UPLOAD_STEPS}
                      steps={msg.steps ?? {}}
                      weights={UPLOAD_WEIGHTS}
                      running={!!msg.isStreaming}
                    />
                    {!msg.isStreaming && !msg.error && (
                      <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
                        <span className="opacity-60 self-center">
                          Added to your question scope.
                        </span>
                        <button
                          onClick={() => buildGraph(msg.content)}
                          className="rounded-md border border-[#1A1A1A]/30 px-2.5 py-1 font-medium hover:border-[#1A1A1A]"
                        >
                          ✲ Build keyword graph (no AI)
                        </button>
                      </div>
                    )}
                  </div>
                ) : msg.kind === "graph" ? (
                  <button
                    key={msg.id}
                    onClick={() => openGraph(msg.graphSource!)}
                    className="w-full text-left rounded-xl border-2 border-[#1A1A1A] bg-white p-4 shadow-[4px_4px_0_0_#D1D1F7] hover:-translate-y-0.5 transition-transform flex items-center gap-4"
                  >
                    <div className="w-12 h-12 shrink-0 rounded-lg border-2 border-[#1A1A1A] bg-[#D1D1F7] flex items-center justify-center text-xl">
                      ✲
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[14px] truncate">
                        Keyword graph · {msg.graphSource}
                      </div>
                      <div className="text-[12px] opacity-60">
                        {graphs[msg.graphSource!]
                          ? `${graphs[msg.graphSource!]!.nodes.length} terms · ${graphs[msg.graphSource!]!.edges.length} links · `
                          : ""}
                        co-occurrence, not semantic, no AI/LLM
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md border border-[#1A1A1A] px-2.5 py-1 text-[12px] font-semibold">
                      Open ↗
                    </span>
                  </button>
                ) : (
                  <div
                    key={msg.id}
                    className="rounded-xl border-2 border-[#1A1A1A] bg-white p-4 sm:p-5 shadow-[4px_4px_0_0_#D1D1F7]"
                  >
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full ${msg.error ? "bg-[#B4442C]" : msg.isStreaming ? "bg-[#E0B341] animate-pulse" : "bg-[#92B57A]"}`}
                        />
                        <span className="font-semibold text-[14px]">
                          Ragatouille
                        </span>
                        {msg.model && (
                          <span className="font-mono text-[10px] opacity-50 truncate">
                            {shortModel(msg.model)}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] opacity-50 shrink-0">
                        {time(msg.createdAt)}
                      </span>
                    </div>
                    {msg.stepOrder && (
                      <div className="mb-4">
                        <PipelineSteps
                          title="Retrieval pipeline"
                          order={msg.stepOrder}
                          steps={msg.steps ?? {}}
                          running={!!msg.isStreaming && !msg.content}
                        />
                      </div>
                    )}
                    {msg.content ? (
                      <MessageBody
                        content={msg.content}
                        citations={msg.citations}
                        onCite={(n) => openSources(msg.id, n)}
                      />
                    ) : (
                      msg.isStreaming && (
                        <div className="text-sm opacity-50 animate-pulse">
                          Working…
                        </div>
                      )
                    )}
                    {msg.limitOnChat && !msg.isStreaming && (
                      <div className="mt-3">
                        {isGuest ? (
                          <Link
                            href="/signup"
                            className="inline-block rounded-md border-2 border-[#1A1A1A] bg-[#D1D1F7] px-3 py-1.5 text-[13px] font-semibold"
                          >
                            Sign up to use your own OpenRouter key →
                          </Link>
                        ) : (
                          <button
                            onClick={openKeyModal}
                            className="rounded-md border-2 border-[#1A1A1A] bg-[#D1D1F7] px-3 py-1.5 text-[13px] font-semibold"
                          >
                            Add your OpenRouter key →
                          </button>
                        )}
                      </div>
                    )}
                    {!msg.isStreaming && msg.content && !msg.error && (
                      <div className="mt-4 pt-3 border-t border-[#1A1A1A]/10 flex flex-wrap items-center gap-2">
                        {!!msg.citations?.length && (
                          <button
                            onClick={() => openSources(msg.id, null)}
                            className="rounded-md border border-[#1A1A1A]/30 px-2.5 py-1 text-[12px] font-medium hover:border-[#1A1A1A]"
                          >
                            ▤ {msg.citations.length} sources
                          </button>
                        )}
                        <button
                          onClick={() =>
                            navigator.clipboard.writeText(msg.content)
                          }
                          className="rounded-md border border-[#1A1A1A]/30 px-2.5 py-1 text-[12px] font-medium hover:border-[#1A1A1A]"
                        >
                          Copy answer
                        </button>
                        {!!msg.citations?.length && msg.id === lastCitedId && (
                          <span className="font-mono text-[10px] opacity-50">
                            Click a citation to inspect its passage
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ),
              )
            )}
          </div>
        </div>

        <div className="shrink-0 border-t-2 border-[#1A1A1A] bg-white px-4 sm:px-6 pt-3 pb-4">
          <div className="max-w-3xl mx-auto">
            <div className="flex flex-wrap items-center gap-1.5 mb-2 min-h-[26px]">
              <span className="font-mono text-[10px] uppercase tracking-wider opacity-50 mr-1">
                Scope:
              </span>
              {scope.length === 0 ? (
                <span className="text-[12px] opacity-50">
                  all your documents
                </span>
              ) : (
                scope.map((s) => (
                  <span
                    key={s}
                    className="flex items-center gap-1 rounded border border-[#1A1A1A]/40 bg-[#F9F8F3] pl-2 pr-1 py-0.5 font-mono text-[11px]"
                  >
                    {s}
                    <button
                      onClick={() => setScope(scope.filter((x) => x !== s))}
                      className="px-1 opacity-60 hover:opacity-100"
                      title="Remove from scope"
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
            <form onSubmit={handleSubmit} className="flex items-stretch gap-2">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept=".pdf,.doc,.docx,.txt,.md"
                className="hidden"
              />
              <button
                type="button"
                onClick={() => {
                  if (requireSignIn()) return;
                  fileInputRef.current?.click();
                }}
                disabled={isUploading || isStreaming}
                className={`shrink-0 w-12 rounded-md border-2 border-[#1A1A1A] flex items-center justify-center shadow-[2px_2px_0_0_#1A1A1A] ${isUploading ? "bg-[#D1D1F7] animate-pulse" : "bg-white hover:bg-[#F9F8F3]"}`}
                title="Add document"
              >
                📎
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={isStreaming || !signedIn}
                className="flex-1 min-w-0 rounded-md bg-[#F9F8F3] border-2 border-[#1A1A1A] px-4 py-3 text-[15px] focus:outline-none focus:bg-white disabled:opacity-50"
                placeholder={
                  !signedIn
                    ? "Sign in to ask questions"
                    : isStreaming
                      ? "Working on it…"
                      : scope.length
                        ? `Ask about ${scope.length === 1 ? scope[0] : `${scope.length} documents`}…`
                        : "Ask anything about your documents…"
                }
              />
              <button
                type="submit"
                disabled={isStreaming || !input.trim()}
                className="shrink-0 rounded-md bg-[#8B2E1F] border-2 border-[#1A1A1A] px-4 sm:px-5 font-semibold text-white shadow-[2px_2px_0_0_#1A1A1A] disabled:opacity-40 hover:bg-[#a33724]"
              >
                Ask →
              </button>
            </form>
            <div className="mt-2 text-center font-mono text-[10px] uppercase tracking-wider opacity-40">
              model: {shortModel(lastModel ?? engine.chatModels[0])} · embed:{" "}
              {shortModel(engine.embeddingModel)}
            </div>
          </div>
        </div>
      </main>

      {panelOpen && (
        <SidePanel
          tab={panelTab}
          setTab={setPanelTab}
          citations={panelCitations}
          highlighted={sourcesMessage?.id === sourcesFor ? highlighted : null}
          graph={graphSource ? (graphs[graphSource] ?? null) : null}
          graphLoading={!!graphLoading && graphLoading === graphSource}
          maximized={maximized}
          setMaximized={setMaximized}
          onClose={() => {
            setPanelOpen(false);
            setMaximized(false);
          }}
        />
      )}

      {showAuthModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            onClick={() => setShowAuthModal(false)}
            className="absolute inset-0 bg-black/50"
          />
          <div className="relative w-full max-w-md rounded-xl border-2 border-[#1A1A1A] bg-white p-8 shadow-[8px_8px_0_0_#1A1A1A] text-center space-y-5">
            <button
              onClick={() => setShowAuthModal(false)}
              className="absolute top-3 right-4 text-2xl"
            >
              ×
            </button>
            <h3 className="font-display font-black text-2xl uppercase">
              Sign in to continue
            </h3>
            <p className="text-sm opacity-70">
              Your chats and documents are private to your account. Sign in, or
              continue as a guest with your own temporary ID.
            </p>
            <Link
              href="/login"
              className="block rounded-md bg-[#1A1A1A] text-white font-semibold py-3 hover:bg-[#92B57A]"
            >
              Go to login
            </Link>
            <button
              onClick={async () => {
                const error = await startGuestSession();
                if (error) alert(error);
              }}
              className="text-sm font-semibold opacity-60 hover:opacity-100"
            >
              Continue as guest
            </button>
          </div>
        </div>
      )}

      {showApiKeyModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            onClick={() => setShowApiKeyModal(false)}
            className="absolute inset-0 bg-black/50"
          />
          <div className="relative w-full max-w-md rounded-xl border-2 border-[#1A1A1A] bg-white p-8 shadow-[8px_8px_0_0_#1A1A1A] space-y-4">
            <button
              onClick={() => setShowApiKeyModal(false)}
              className="absolute top-3 right-4 text-2xl"
            >
              ×
            </button>
            <h3 className="font-display font-black text-2xl uppercase">
              Your OpenRouter key
            </h3>
            <p className="text-sm opacity-70">
              Ragatouille chats through OpenRouter&apos;s free models on a
              shared quota. Add your own OpenRouter key and your chats use your
              quota instead, so the shared free limit no longer affects you.
              Only OpenRouter keys (<span className="font-mono">sk-or-…</span>)
              are accepted. Get one at{" "}
              <a
                href="https://openrouter.ai/settings/keys"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                openrouter.ai/settings/keys
              </a>
              . Leave it empty and save to remove it.
            </p>
            <input
              type="password"
              placeholder="sk-or-v1-..."
              value={tempApiKey}
              onChange={(e) => {
                setTempApiKey(e.target.value);
                setKeyError(null);
              }}
              className="w-full rounded-md bg-[#F9F8F3] border-2 border-[#1A1A1A] px-4 py-3 font-mono text-sm focus:outline-none"
            />
            {keyError && (
              <div className="rounded-md border border-[#B4442C]/40 bg-[#B4442C]/5 px-3 py-2 text-[13px]">
                {keyError}
              </div>
            )}
            <button
              onClick={saveApiKey}
              disabled={savingKey}
              className="w-full rounded-md bg-[#1A1A1A] text-white font-semibold py-3 hover:bg-[#92B57A] disabled:opacity-50"
            >
              {savingKey ? "Checking key with OpenRouter…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
