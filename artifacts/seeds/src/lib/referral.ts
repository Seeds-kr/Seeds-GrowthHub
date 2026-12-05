/** 지원서 유입 경로(설계 08 §6). 서버 enum 은 lib/db REFERRAL_SOURCES 와 openapi ReferralSource. */
export const REFERRAL_OPTIONS = [
  ["campus_platform", "대학생 대외활동 플랫폼", "캠퍼스픽·링커리어·위비티 등"],
  ["it_community", "IT 특화 커뮤니티", "인프런·OKKY·홀라 등"],
  ["club_curation", "IT 동아리 정보 큐레이션", "Get It Club·TECA 등"],
  ["everytime", "에브리타임", ""],
  ["student_council", "단과대·학과 학생회 공지", ""],
  ["university_office", "대학 유관 기관 공지", "SW중심대학사업단·취업지원센터 등"],
  ["instagram", "인스타그램", ""],
  ["linkedin", "링크드인", ""],
  ["kakao_discord", "카카오톡 및 디스코드", ""],
  ["referral", "기존 회원 및 지인 추천", ""],
  ["other_club", "타 동아리", ""],
  ["other", "기타", ""],
] as const;

export type ReferralKey = (typeof REFERRAL_OPTIONS)[number][0];

export const REFERRAL_LABEL: Record<string, string> = {
  ...Object.fromEntries(REFERRAL_OPTIONS.map(([k, l]) => [k, l])),
  unknown: "응답 없음",
};
