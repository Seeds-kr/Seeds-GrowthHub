import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/mvp3-api";

/**
 * 노션처럼 쓰는 화면의 자동 저장(2026-12-19).
 *
 *  - 고친 칸들을 모아 두었다가 잠깐 멈추면(delay) PATCH 한 번으로 보낸다.
 *  - 내가 마지막으로 본 updatedAt 을 같이 보낸다. 그새 다른 사람이 고쳤으면 서버가 409 conflict 와
 *    지금 내용을 돌려주고, 여기서는 덮지 않고 멈춘다 — 화면이 「그 내용 불러오기 / 내 것으로 덮기」를 묻는다.
 *  - 창을 닫거나 다른 화면으로 가면 남은 것을 keepalive 로 바로 보낸다.
 *
 * 저장 성공 때 조회 캐시를 다시 불러오지 않는다 — 쓰는 도중 옛 내용이 되돌아와 글자를 잃을 수 있다.
 */
export type AutosaveStatus =
  | { kind: "idle" }
  | { kind: "dirty" }
  | { kind: "saving" }
  | { kind: "saved"; at: Date }
  | { kind: "error"; message: string }
  | { kind: "conflict"; current: Record<string, unknown> };

const BASE = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/api`;

export function useAutosave(url: string, baseUpdatedAt: string | undefined, delay = 1200) {
  const base = useRef(baseUpdatedAt);
  const pending = useRef<Record<string, unknown> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const conflicted = useRef(false);
  const [status, setStatus] = useState<AutosaveStatus>({ kind: "idle" });

  // 처음 불러온(또는 다른 문서로 바뀐) 판을 기준으로 삼는다. 저장 중에는 건드리지 않는다.
  useEffect(() => {
    if (!pending.current && !inFlight.current) base.current = baseUpdatedAt;
  }, [baseUpdatedAt]);

  const flush = useCallback(
    async (force = false) => {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      if (!pending.current || inFlight.current) return;
      if (conflicted.current && !force) return;
      const patch = pending.current;
      pending.current = null;
      inFlight.current = true;
      setStatus({ kind: "saving" });
      try {
        const row = await api<{ updatedAt: string }>(url, {
          method: "PATCH",
          body: force ? patch : { ...patch, ...(base.current ? { baseUpdatedAt: base.current } : {}) },
        });
        base.current = row.updatedAt;
        conflicted.current = false;
        setStatus({ kind: "saved", at: new Date() });
      } catch (e) {
        // 못 보낸 것은 되돌려 두고, 그새 더 고친 것과 합친다.
        pending.current = { ...patch, ...(pending.current ?? {}) };
        const data = e instanceof ApiError ? (e.data as { code?: string; current?: Record<string, unknown>; error?: string }) : null;
        if (e instanceof ApiError && e.status === 409 && data?.code === "conflict" && data.current) {
          conflicted.current = true;
          setStatus({ kind: "conflict", current: data.current });
        } else {
          setStatus({ kind: "error", message: data?.error ?? "저장하지 못했습니다" });
        }
      } finally {
        inFlight.current = false;
        // 보내는 동안 더 고쳤으면 이어서 보낸다.
        if (pending.current && !conflicted.current && !timer.current) {
          timer.current = setTimeout(() => void flush(), delay);
        }
      }
    },
    [url, delay],
  );

  const change = useCallback(
    (patch: Record<string, unknown>) => {
      pending.current = { ...(pending.current ?? {}), ...patch };
      if (conflicted.current) return;
      setStatus({ kind: "dirty" });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), delay);
    },
    [flush, delay],
  );

  /** 충돌: 내 내용으로 덮는다. */
  const overwrite = useCallback(() => void flush(true), [flush]);
  /** 충돌: 다른 사람이 고친 내용을 받아들인다(내가 안 보낸 것은 버린다). */
  const acceptTheirs = useCallback((updatedAt: string) => {
    pending.current = null;
    conflicted.current = false;
    base.current = updatedAt;
    setStatus({ kind: "idle" });
  }, []);

  // 떠날 때 남은 것을 바로 보낸다(화면 전환 · 창 닫기).
  useEffect(() => {
    const send = () => {
      if (!pending.current || conflicted.current) return;
      const body = JSON.stringify({ ...pending.current, ...(base.current ? { baseUpdatedAt: base.current } : {}) });
      pending.current = null;
      void fetch(`${BASE}${url}`, { method: "PATCH", body, headers: { "content-type": "application/json" }, credentials: "include", keepalive: true });
    };
    window.addEventListener("beforeunload", send);
    return () => {
      window.removeEventListener("beforeunload", send);
      if (timer.current) clearTimeout(timer.current);
      send();
    };
  }, [url]);

  return { status, change, flush, overwrite, acceptTheirs };
}

export function autosaveLabel(s: AutosaveStatus): string {
  switch (s.kind) {
    case "dirty": return "고치는 중…";
    case "saving": return "저장 중…";
    case "saved": return `저장됨 ${s.at.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`;
    case "error": return `⚠️ ${s.message} — 잠시 뒤 다시 시도합니다`;
    case "conflict": return "⚠️ 다른 사람이 고친 내용이 있습니다";
    default: return "자동 저장";
  }
}
