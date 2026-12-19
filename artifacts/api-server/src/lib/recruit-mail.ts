import { eq } from "drizzle-orm";
import { db, mailTemplatesTable } from "@workspace/db";
import { sendMailSafely } from "./mail";

/**
 * 모집·가입 결과 안내 메일(설계 10 §6 · 11 §4). 받는 사람은 본인뿐이다.
 *
 * 문구는 틀(변수 {{이름}} 등)로 두고, 운영진이 「설정·기록 → 메일 문구」에서 고친 것(mail_templates)이
 * 있으면 그것을, 없으면 아래 기본 문구를 쓴다. 값이 비는 변수가 든 줄은 통째로 뺀다
 * (예: 거절 사유를 안 적었으면 '사유:' 줄이 사라진다).
 */
const SITE = (process.env.SEEDS_PUBLIC_URL || "https://seedsgrow.org").replace(/\/$/, "");
export const PURGE_DAYS = Math.max(1, Number(process.env.SEEDS_APPLICANT_PURGE_DAYS || 7));

export type MailKey =
  | "application_received"
  | "document_pass"
  | "document_fail"
  | "interview_booked"
  | "final_accept"
  | "final_reject"
  | "account_approved"
  | "account_rejected";

const SIGN = "\n\n— Seeds 시즈 운영진\n{{사이트}}";

export const MAIL_DEFAULTS: Record<MailKey, { label: string; when: string; vars: string[]; subject: string; body: string }> = {
  application_received: {
    label: "지원 접수",
    when: "지원서를 내면 바로",
    vars: ["이름", "모집", "내지원주소", "삭제기한"],
    subject: "[Seeds] {{모집}} 지원서가 접수되었습니다",
    body:
      "{{이름}}님, Seeds에 지원해 주셔서 감사합니다.\n\n" +
      "「{{모집}}」 지원서가 접수되었습니다.\n" +
      "진행 상황은 아래에서 지원할 때 정한 이메일·비밀번호로 로그인해 언제든 확인할 수 있습니다.\n{{내지원주소}}\n\n" +
      "서류 결과가 나오면 이 메일로도 알려 드립니다.\n" +
      "불합격하거나 지원을 철회하면 결과 안내 {{삭제기한}}일 뒤 계정과 지원서 개인정보가 삭제됩니다." +
      SIGN,
  },
  document_pass: {
    label: "서류 합격",
    when: "운영진이 「서류 합격」을 누르면",
    vars: ["이름", "내지원주소"],
    subject: "[Seeds] 서류 전형 결과 — 면접 시간을 골라 주세요",
    body:
      "{{이름}}님, 서류 전형에 합격하셨습니다. 축하드립니다!\n\n" +
      "로그인해서 면접 시간을 골라 주세요. 선착순이라 먼저 고른 분이 그 시간을 갖습니다.\n{{내지원주소}}" +
      SIGN,
  },
  document_fail: {
    label: "서류 불합격",
    when: "운영진이 「서류 불합격」을 누르면",
    vars: ["이름", "삭제일"],
    subject: "[Seeds] 서류 전형 결과 안내",
    body:
      "{{이름}}님, Seeds에 관심을 가지고 지원해 주셔서 진심으로 감사합니다.\n\n" +
      "아쉽게도 이번 서류 전형에서는 함께하지 못하게 되었습니다.\n" +
      "다음 모집에서 다시 만나기를 바랍니다.\n\n" +
      "계정과 지원서 개인정보는 {{삭제일}} 삭제됩니다." +
      SIGN,
  },
  interview_booked: {
    label: "면접 확정",
    when: "지원자가 면접 시간을 고르거나 바꾸면",
    vars: ["이름", "면접시간", "면접길이", "장소", "내지원주소"],
    subject: "[Seeds] 면접 시간이 확정되었습니다 — {{면접시간}}",
    body:
      "{{이름}}님, 면접 시간이 확정되었습니다.\n\n" +
      "시간: {{면접시간}} ({{면접길이}}분)\n" +
      "장소·링크: {{장소}}\n" +
      "\n시간을 바꾸거나 취소하려면 아래에서 할 수 있습니다(면접 직전에는 바꿀 수 없습니다).\n{{내지원주소}}" +
      SIGN,
  },
  final_accept: {
    label: "최종 합격",
    when: "최종 결정을 '합격'으로 바꾸면",
    vars: ["이름", "내지원주소"],
    subject: "[Seeds] 최종 합격을 축하드립니다!",
    body:
      "{{이름}}님, Seeds 최종 합격을 축하드립니다!\n\n" +
      "활동 안내는 운영진이 곧 따로 드립니다. 지원할 때 만든 계정은 활동 시작 때 학생 계정으로 바뀌어 그대로 쓰시면 됩니다.\n{{내지원주소}}" +
      SIGN,
  },
  final_reject: {
    label: "최종 불합격",
    when: "최종 결정을 '불합격'으로 바꾸면",
    vars: ["이름", "삭제일"],
    subject: "[Seeds] 최종 결과 안내",
    body:
      "{{이름}}님, Seeds 면접까지 함께해 주셔서 감사합니다.\n\n" +
      "아쉽게도 이번에는 함께하지 못하게 되었습니다. 다음 모집에서 다시 만나기를 바랍니다.\n\n" +
      "계정과 지원서 개인정보는 {{삭제일}} 삭제됩니다." +
      SIGN,
  },
  account_approved: {
    label: "운영진·멘토 가입 수락",
    when: "총괄이 가입 신청을 수락하면",
    vars: ["이름", "역할", "로그인주소"],
    subject: "[Seeds] {{역할}} 가입이 수락되었습니다",
    body:
      "{{이름}}님, Seeds {{역할}} 가입이 수락되었습니다.\n\n" +
      "신청할 때 정한 이메일·비밀번호로 로그인하세요.\n{{로그인주소}}\n\n" +
      "소개는 로그인 뒤 '내 프로필'에서 언제든 고칠 수 있습니다." +
      SIGN,
  },
  account_rejected: {
    label: "운영진·멘토 가입 거절",
    when: "총괄이 가입 신청을 거절하면",
    vars: ["이름", "역할", "사유"],
    subject: "[Seeds] {{역할}} 가입 신청 결과",
    body:
      "{{이름}}님, Seeds {{역할}} 가입 신청을 이번에는 수락하지 못했습니다.\n\n" +
      "사유: {{사유}}\n\n" +
      "궁금한 점은 운영진에게 문의해 주세요." +
      SIGN,
  },
};

/** 변수 바꾸기. 값이 빈 변수가 든 줄은 뺀다. */
export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  const all = { 사이트: SITE, ...vars };
  return tpl
    .split("\n")
    .filter((line) => {
      const names = [...line.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].map((m) => m[1]);
      return names.every((n) => (all as Record<string, string>)[n] !== "");
    })
    .join("\n")
    .replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (_m, n: string) => (all as Record<string, string>)[n] ?? `{{${n}}}`)
    .replace(/\n{3,}/g, "\n\n");
}

export async function templateFor(key: MailKey) {
  const [row] = await db.select().from(mailTemplatesTable).where(eq(mailTemplatesTable.key, key)).limit(1);
  const d = MAIL_DEFAULTS[key];
  return { subject: row?.subject ?? d.subject, body: row?.body ?? d.body, custom: !!row };
}

export async function renderMail(key: MailKey, vars: Record<string, string>) {
  const t = await templateFor(key);
  return { subject: renderTemplate(t.subject, vars).replace(/\n/g, " "), text: renderTemplate(t.body, vars) };
}

const kst = (d: Date) =>
  d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });
const kstDate = (d: Date) => d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });

type To = { email: string; name: string; applicationId: number; userId?: number | null };
const meta = (to: To, templateId: string) => ({
  to: to.email,
  templateId,
  recipientType: "applicant",
  recipientId: to.userId ?? undefined,
  relatedObjectType: "application",
  relatedObjectId: to.applicationId,
});
const MY = `${SITE}/my-application`;

async function send(key: MailKey, to: To, vars: Record<string, string>) {
  const m = await renderMail(key, { 이름: to.name, 내지원주소: MY, ...vars });
  return sendMailSafely({ ...meta(to, key), subject: m.subject, text: m.text });
}

export function mailApplicationReceived(to: To, recruitmentTitle: string) {
  return send("application_received", to, { 모집: recruitmentTitle, 삭제기한: String(PURGE_DAYS) });
}

export function mailDocumentResult(to: To, pass: boolean, purgeOn: Date | null) {
  return pass ? send("document_pass", to, {}) : send("document_fail", to, { 삭제일: purgeOn ? kstDate(purgeOn) : "" });
}

export function mailInterviewBooked(to: To, startsAt: Date, durationMin: number, place: string | null) {
  return send("interview_booked", to, {
    면접시간: kst(startsAt),
    면접길이: String(durationMin),
    장소: place ?? "운영진이 곧 알려 드립니다.",
  });
}

export function mailFinalResult(to: To, accepted: boolean, purgeOn: Date | null) {
  return accepted ? send("final_accept", to, {}) : send("final_reject", to, { 삭제일: purgeOn ? kstDate(purgeOn) : "" });
}

export async function mailAccountRequestResult(
  to: { email: string; name: string; requestId: number; userId?: number | null },
  kind: "admin" | "mentor",
  approved: boolean,
  reason?: string | null,
) {
  const key: MailKey = approved ? "account_approved" : "account_rejected";
  const m = await renderMail(key, {
    이름: to.name,
    역할: kind === "admin" ? "운영진" : "멘토",
    로그인주소: `${SITE}/login`,
    사유: reason ?? "",
  });
  return sendMailSafely({
    to: to.email,
    templateId: key,
    recipientType: kind,
    recipientId: to.userId ?? undefined,
    relatedObjectType: "account_request",
    relatedObjectId: to.requestId,
    subject: m.subject,
    text: m.text,
  });
}

/** 미리보기·시험 발송용 예시 값. */
export const SAMPLE_VARS: Record<string, string> = {
  이름: "홍길동",
  모집: "2027년 정기 모집",
  내지원주소: MY,
  삭제기한: String(PURGE_DAYS),
  삭제일: "1월 17일",
  면접시간: "1월 13일 (화) 오후 07:20",
  면접길이: "20",
  장소: "https://meet.google.com/abc-defg-hij",
  역할: "멘토",
  로그인주소: `${SITE}/login`,
  사유: "이번 기수 멘토 정원이 찼습니다.",
};
