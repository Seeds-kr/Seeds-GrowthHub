import { useState } from "react";
import { AnnouncementsSection } from "@/pages/admin/announcements";
import { AssignmentsSection } from "@/pages/admin/assignments";

/**
 * 「기수 → 공지·과제」(설계 12, A안). 학생에게 내보내는 두 가지를 한 탭에서 본다.
 * 데이터와 학생 화면(공지사항 · 과제 메뉴)은 그대로다. 과제를 잘 안 쓰면 「공지」만 골라 둔다.
 */
type View = "all" | "notice" | "task";
const VIEWS: { key: View; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "notice", label: "공지" },
  { key: "task", label: "과제" },
];
const KEY = "seeds-admin-notices-view";

export default function AdminNotices() {
  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem(KEY) as View | null;
      return v && VIEWS.some((x) => x.key === v) ? v : "all";
    } catch {
      return "all";
    }
  });
  const pick = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* 무시 */
    }
  };
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-serif font-bold">공지·과제</h1>
        <div className="inline-flex rounded-full border bg-muted/40 p-0.5 text-sm" role="tablist" aria-label="보기">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={view === v.key}
              onClick={() => pick(v.key)}
              className={`rounded-full px-4 py-1.5 transition-colors ${view === v.key ? "bg-background font-semibold text-primary shadow-sm" : "text-muted-foreground"}`}
              data-testid={`notices-view-${v.key}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-10">
        {view !== "task" ? <AnnouncementsSection embedded /> : null}
        {view !== "notice" ? <AssignmentsSection embedded /> : null}
      </div>
    </>
  );
}
