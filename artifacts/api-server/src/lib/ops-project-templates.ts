import type { DueAnchor, ContactKind, Priority } from "@workspace/db";

/**
 * 운영 프로젝트 템플릿(설계 09). 템플릿을 고르면 할 일이 기준일 기준 날짜로 만들어진다.
 * 코드에 둔다 — 템플릿 편집 화면은 아직 필요 없다(바꿀 일이 생기면 PR 로).
 */
export type TemplateTask = { title: string; anchor: DueAnchor; offset: number; priority?: "low" | "medium" | "high" | "urgent" };
/** 현황표 행. contact 가 있으면 연락처록에 (없으면) 넣고 그 대상을 가리킨다. */
export type TemplateTrackerItem = {
  label: string;
  priority?: Priority;
  contact?: { kind: ContactKind; name: string; university?: string; campus?: string; url?: string };
};
export type TemplateTracker = {
  title: string;
  description?: string;
  statuses: string[];
  doneStatuses: string[];
  checkpoints?: string[];
  contactKind?: ContactKind;
  items: TemplateTrackerItem[];
};
export type OpsProjectTemplate = {
  key: string;
  label: string;
  description: string;
  startLabel: string;
  endLabel: string;
  tasks: TemplateTask[];
  trackers?: TemplateTracker[];
};

const plat = (kind: ContactKind, name: string, priority: Priority, url?: string): TemplateTrackerItem => ({
  label: name, priority, contact: { kind, name, url },
});
// 홍보 계획 8-3·8-4. 같은 대학의 캠퍼스 게시판이 따로면 캠퍼스를 이름에 붙여 따로 센다.
const UNIVERSITIES = [
  "서울대학교", "연세대학교", "고려대학교", "서강대학교", "성균관대학교", "한양대학교", "중앙대학교", "경희대학교",
  "한국외국어대학교", "서울시립대학교", "건국대학교", "동국대학교", "홍익대학교", "국민대학교", "숭실대학교", "세종대학교",
  "광운대학교", "서울과학기술대학교", "이화여자대학교", "숙명여자대학교", "성신여자대학교", "서울여자대학교", "덕성여자대학교",
  "동덕여자대학교", "상명대학교", "명지대학교", "한성대학교", "삼육대학교", "성공회대학교", "서경대학교", "한국성서대학교",
  "가천대학교", "아주대학교", "인하대학교", "인천대학교", "단국대학교 죽전캠퍼스", "경기대학교 수원캠퍼스", "가톨릭대학교",
  "한국항공대학교", "한국공학대학교", "한양대학교 ERICA", "성균관대학교 자연과학캠퍼스", "경희대학교 국제캠퍼스",
  "한국외국어대학교 글로벌캠퍼스", "명지대학교 자연캠퍼스", "중앙대학교 다빈치캠퍼스", "한경국립대학교", "수원대학교",
  "안양대학교", "용인대학교", "강남대학교", "한신대학교", "대진대학교", "을지대학교",
];
const CONTACT_STATUSES = ["미조사", "미컨택", "회신 대기", "재연락 완료", "협조 확정", "홍보 완료", "협조 거절", "연락 불가"];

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
    trackers: [
      {
        title: "홍보 콘텐츠 제작",
        description: "홍보 계획 4장",
        statuses: ["미진행", "진행 중", "검토 중", "완료"],
        doneStatuses: ["완료"],
        items: [
          ...["모집 메인 포스터", "모집 카드뉴스", "통합 모집 공고문", "모집 상세 페이지", "지원서 및 지원 링크", "에브리타임 홍보 문구",
            "대학생 대외활동 플랫폼 홍보 문구", "IT 커뮤니티 홍보 문구", "학생회 홍보 협조 요청 문구", "모집 FAQ"].map((label) => ({ label, priority: "P0" as const })),
          ...["대학 유관 기관 홍보 협조 요청 문구", "큐레이션 플랫폼 등록 요청 문구", "직무별 모집 홍보 콘텐츠", "인스타그램 스토리 홍보 이미지",
            "기존 회원 홍보용 공유 이미지", "마감 임박 홍보 콘텐츠"].map((label) => ({ label, priority: "P1" as const })),
          { label: "활동 후기 및 인터뷰 콘텐츠", priority: "P2" },
        ],
      },
      {
        title: "대학생 대외활동 플랫폼",
        description: "홍보 계획 5장",
        statuses: ["미진행", "등록 준비", "등록 요청", "승인 대기", "게시 완료", "등록 불가"],
        doneStatuses: ["게시 완료"],
        contactKind: "platform",
        items: [
          plat("platform", "캠퍼스픽", "P0", "https://www.campuspick.com/"),
          plat("platform", "링커리어", "P0", "https://linkareer.com/"),
          plat("platform", "위비티", "P0", "https://www.wevity.com/"),
          plat("platform", "올콘", "P1", "https://www.all-con.co.kr/"),
          plat("platform", "씽굿", "P1", "https://thinkcontest.com/"),
          plat("platform", "슥삭", "P1", "https://www.ssgsag.kr/"),
          plat("platform", "씽유", "P2", "https://thinkyou.co.kr/"),
          plat("platform", "콘테스트코리아", "P2", "https://www.contestkorea.co.kr/"),
          plat("platform", "스펙업", "P2", "https://cafe.naver.com/specup"),
          plat("platform", "독취사", "P2", "https://cafe.naver.com/dokchi"),
        ],
      },
      {
        title: "IT 특화 커뮤니티",
        description: "홍보 계획 6장",
        statuses: ["미진행", "게시 예정", "게시 완료", "게시 불가"],
        doneStatuses: ["게시 완료"],
        contactKind: "it_community",
        items: [
          plat("it_community", "인프런", "P0", "https://www.inflearn.com/community/projects"),
          plat("it_community", "OKKY", "P1", "https://okky.kr/"),
          plat("it_community", "홀라", "P1", "https://hola.study/"),
          plat("it_community", "같이해", "P2", "https://gachihae.kr/"),
          plat("it_community", "렛플", "P2", "https://letspl.me/"),
          plat("it_community", "디스콰이엇", "P2", "https://disquiet.io/"),
          plat("it_community", "벨로그", "P2", "https://velog.io/"),
          plat("it_community", "디자인 스펙트럼", "P2", "https://designspectrum.org/"),
        ],
      },
      {
        title: "IT 동아리 큐레이션",
        description: "홍보 계획 7장",
        statuses: ["미진행", "컨택 완료", "회신 대기", "등록 확정", "등록 완료", "등록 불가"],
        doneStatuses: ["등록 완료"],
        contactKind: "curation",
        items: [
          plat("curation", "Get It Club", "P1", "https://www.getitclub.dev/"),
          plat("curation", "TECA", "P1", "https://page.teca-official.co.kr/"),
          plat("curation", "Dev Club Schedule", "P2", "https://github.com/itsChrisJang/dev-club-schedule"),
          plat("curation", "Dev Event", "P2", "https://github.com/brave-people/Dev-Event"),
          plat("curation", "퍼플즈", "P2", "https://perplz.com/"),
        ],
      },
      {
        title: "에브리타임 대학별 홍보",
        description: "홍보 계획 8장 — 상태는 게시 가능 인원, 체크는 회차별 홍보",
        statuses: ["미확보", "확보"],
        doneStatuses: ["확보"],
        checkpoints: ["1차", "2차", "마감"],
        contactKind: "everytime",
        items: UNIVERSITIES.map((u) => ({ label: u, contact: { kind: "everytime" as const, name: `${u} 에브리타임`, university: u } })),
      },
      {
        title: "단과대·학과 학생회",
        description: "홍보 계획 9장 — 연락처를 찾는 대로 행을 더한다(연락처록에 남아 다음 기수에 다시 쓴다)",
        statuses: CONTACT_STATUSES,
        doneStatuses: ["홍보 완료"],
        contactKind: "student_council",
        items: [],
      },
      {
        title: "대학 유관 기관",
        description: "홍보 계획 10장 — SW중심대학사업단·학과 사무실·취업지원센터 …",
        statuses: CONTACT_STATUSES,
        doneStatuses: ["홍보 완료"],
        contactKind: "university_office",
        items: [],
      },
      {
        title: "SNS·인적 네트워크",
        description: "홍보 계획 11장",
        statuses: ["미진행", "진행 중", "완료"],
        doneStatuses: ["완료"],
        contactKind: "sns",
        items: [
          plat("sns", "인스타그램 공식 계정", "P0"),
          { label: "기존 동아리 회원", priority: "P0", contact: { kind: "network", name: "기존 동아리 회원" } },
          plat("sns", "링크드인", "P1"),
          plat("sns", "카카오톡 오픈채팅", "P1"),
          plat("sns", "디스코드", "P2"),
          { label: "타 IT 연합동아리", priority: "P2", contact: { kind: "network", name: "타 IT 연합동아리" } },
          { label: "교내 IT 동아리", priority: "P2", contact: { kind: "network", name: "교내 IT 동아리" } },
        ],
      },
    ],
  },
];

export const BLANK_LABELS = { startLabel: "시작일", endLabel: "종료일" };

export function findTemplate(key: string | null | undefined) {
  return OPS_PROJECT_TEMPLATES.find((t) => t.key === key) ?? null;
}
