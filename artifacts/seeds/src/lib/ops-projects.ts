import type { OpsTask } from "@/lib/meetings-api";

/** 운영 프로젝트(설계 09). 서버: routes/ops-projects.ts */
export type OpsProjectStatus = "planning" | "active" | "done" | "archived";
export const OPS_PROJECT_STATUS_LABEL: Record<OpsProjectStatus, string> = {
  planning: "준비 중",
  active: "진행 중",
  done: "끝남",
  archived: "보관",
};
export const OPS_PROJECT_STATUS_TONE: Record<OpsProjectStatus, string> = {
  planning: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  done: "bg-muted text-muted-foreground",
  archived: "bg-muted text-muted-foreground",
};

export type OpsProject = {
  id: number;
  title: string;
  description: string;
  status: OpsProjectStatus;
  ownerId: number | null;
  ownerName: string | null;
  startDate: string | null;
  endDate: string | null;
  recruitmentId: number | null;
  templateKey: string | null;
  startLabel: string;
  endLabel: string;
};
export type OpsProjectListItem = OpsProject & {
  counts: { total: number; done: number; overdue: number };
  nextDue: string | null;
};
export type OpsProjectDetail = OpsProject & {
  recruitmentTitle: string | null;
  tasks: OpsTask[];
  meetings: { id: number; title: string; meetingType: string; meetingDate: string }[];
  documents: { id: number; title: string; docType: string; updatedAt: string }[];
};
export type OpsProjectTemplate = { key: string; label: string; description: string; startLabel: string; endLabel: string; taskCount: number; trackerCount: number };

/** "모집 시작일 21일 전" 같은 기준 표시. 기준이 없으면 null. */
export function anchorLabel(p: Pick<OpsProject, "startLabel" | "endLabel">, t: Pick<OpsTask, "dueAnchor" | "dueOffsetDays">): string | null {
  if (!t.dueAnchor) return null;
  const base = t.dueAnchor === "start" ? p.startLabel : t.dueAnchor === "end" ? p.endLabel : "기간 중간";
  const n = t.dueOffsetDays ?? 0;
  return n === 0 ? `${base} 당일` : n < 0 ? `${base} ${-n}일 전` : `${base} ${n}일 뒤`;
}

/** 오늘(서울) 기준 D-day. */
export function dday(date: string | null): string | null {
  if (!date) return null;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
  const d = (Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))) / 86_400_000;
  return d === 0 ? "D-Day" : d > 0 ? `D-${d}` : `D+${-d}`;
}

export const fmtDay = (d: string | null) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "");
