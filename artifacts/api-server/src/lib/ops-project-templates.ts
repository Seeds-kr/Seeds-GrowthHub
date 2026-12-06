import type { DueAnchor } from "@workspace/db";

/**
 * 운영 프로젝트 템플릿(설계 09). 템플릿을 고르면 할 일이 기준일 기준 날짜로 만들어진다.
 * 코드에 둔다 — 템플릿 편집 화면은 아직 필요 없다(바꿀 일이 생기면 PR 로).
 */
export type TemplateTask = { title: string; anchor: DueAnchor; offset: number; priority?: "low" | "medium" | "high" | "urgent" };
export type OpsProjectTemplate = {
  key: string;
  label: string;
  description: string;
  startLabel: string;
  endLabel: string;
  tasks: TemplateTask[];
};

export const OPS_PROJECT_TEMPLATES: OpsProjectTemplate[] = [
  {
    key: "recruit_promo",
    label: "신규 기수 모집 홍보",
    description: "모집 홍보 계획 3장 '전체 홍보 일정' 15개. 모집 시작일·마감일 기준으로 날짜가 잡힌다.",
    startLabel: "모집 시작일",
    endLabel: "모집 마감일",
    tasks: [
      { title: "홍보 전략 및 대상 채널 확정", anchor: "start", offset: -21, priority: "high" },
      { title: "홍보 콘텐츠 기획 및 제작", anchor: "start", offset: -14, priority: "high" },
      { title: "홍보 대상 대학 리스트 구축", anchor: "start", offset: -14 },
      { title: "외부 플랫폼 공고 등록 방법 조사", anchor: "start", offset: -14 },
      { title: "에브리타임 게시 가능 인원 확보", anchor: "start", offset: -10 },
      { title: "학생회 및 대학 유관 기관 연락처 조사", anchor: "start", offset: -10 },
      { title: "학생회 및 유관 기관 사전 컨택", anchor: "start", offset: -7 },
      { title: "큐레이션 플랫폼 등록 문의", anchor: "start", offset: -7 },
      { title: "홍보 콘텐츠 최종 검수", anchor: "start", offset: -3, priority: "high" },
      { title: "사전 승인 필요 플랫폼 등록 요청", anchor: "start", offset: -3 },
      { title: "전체 채널 1차 홍보", anchor: "start", offset: 0, priority: "urgent" },
      { title: "2차 홍보 및 미회신 기관 후속 연락", anchor: "mid", offset: 0 },
      { title: "마감 임박 홍보", anchor: "end", offset: -3, priority: "high" },
      { title: "최종 지원 독려", anchor: "end", offset: 0, priority: "high" },
      { title: "홍보 성과 분석 및 회고", anchor: "end", offset: 3 },
    ],
  },
];

export const BLANK_LABELS = { startLabel: "시작일", endLabel: "종료일" };

export function findTemplate(key: string | null | undefined) {
  return OPS_PROJECT_TEMPLATES.find((t) => t.key === key) ?? null;
}
