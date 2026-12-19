/** 연락처록·현황표(설계 09 §7). 서버: routes/trackers.ts */
export const CONTACT_KINDS = [
  "platform", "it_community", "curation", "everytime", "student_council", "university_office", "sns", "network", "other",
] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];
export const CONTACT_KIND_LABEL: Record<ContactKind, string> = {
  platform: "대외활동 플랫폼",
  it_community: "IT 커뮤니티",
  curation: "동아리 큐레이션",
  everytime: "에브리타임",
  student_council: "학생회",
  university_office: "대학 유관 기관",
  sns: "SNS",
  network: "인적 네트워크",
  other: "기타",
};
export const PRIORITIES = ["P0", "P1", "P2"] as const;
export type Priority = (typeof PRIORITIES)[number];
/** 저장값은 홍보 계획서의 P0~P2 그대로 두고, 화면에는 뜻으로 보인다(2026-12-19 사용자 피드백). */
export const PRIORITY_LABEL: Record<Priority, string> = { P0: "필수", P1: "권장", P2: "선택" };
export const PRIORITY_NONE_LABEL = "정하지 않음";
export const priorityLabel = (p: string | null | undefined) =>
  p && p in PRIORITY_LABEL ? PRIORITY_LABEL[p as Priority] : PRIORITY_NONE_LABEL;

export type Contact = {
  id: number;
  kind: ContactKind;
  name: string;
  university: string | null;
  campus: string | null;
  department: string | null;
  priority: Priority | null;
  contactMethod: string | null;
  contactValue: string | null;
  url: string | null;
  notes: string;
  isActive: boolean;
  uses?: number;
  lastStatus?: string | null;
  lastProject?: string | null;
};

export type TrackerItem = {
  id: number;
  trackerId: number;
  contactId: number | null;
  label: string;
  priority: Priority | null;
  assigneeId: number | null;
  assigneeName: string | null;
  status: string;
  checks: string[];
  date: string | null;
  linkUrl: string | null;
  note: string;
  contact: Pick<Contact, "id" | "kind" | "name" | "university" | "campus" | "department" | "contactMethod" | "contactValue" | "url"> | null;
};

export type Tracker = {
  id: number;
  projectId: number;
  title: string;
  description: string;
  statuses: string[];
  doneStatuses: string[];
  checkpoints: string[];
  contactKind: ContactKind | null;
  counts: { total: number; done: number; byStatus: Record<string, number>; byCheckpoint: Record<string, number> };
  items: TrackerItem[];
};

/** 대상 아래에 작게 붙일 한 줄: 대학·캠퍼스·학과 · 연락 수단. */
export function contactLine(c: TrackerItem["contact"]): string {
  if (!c) return "";
  const where = [c.university, c.campus, c.department].filter(Boolean).filter((v) => !c.name.includes(v as string)).join(" · ");
  const how = [c.contactMethod, c.contactValue].filter(Boolean).join(" ");
  return [where, how].filter(Boolean).join(" · ");
}
