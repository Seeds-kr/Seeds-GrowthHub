import { sendMailSafely } from "./mail";

/**
 * 모집·가입 결과 안내 메일 문구(설계 10 §6). 받는 사람은 본인뿐이다.
 * 문구는 회장 검토 뒤 바뀔 수 있다 — 여기 한 곳만 고친다.
 */
const SITE = (process.env.SEEDS_PUBLIC_URL || "https://seedsgrow.org").replace(/\/$/, "");
const MY = `${SITE}/my-application`;
const SIGN = "\n\n— Seeds 시즈 운영진\n" + SITE;
export const PURGE_DAYS = Math.max(1, Number(process.env.SEEDS_APPLICANT_PURGE_DAYS || 7));

const kst = (d: Date) =>
  d.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const kstDate = (d: Date) => d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });

type To = { email: string; name: string; applicationId: number; userId?: number | null };
const base = (to: To, templateId: string) => ({
  to: to.email,
  templateId,
  recipientType: "applicant",
  recipientId: to.userId ?? undefined,
  relatedObjectType: "application",
  relatedObjectId: to.applicationId,
});

export function mailApplicationReceived(to: To, recruitmentTitle: string) {
  return sendMailSafely({
    ...base(to, "application_received"),
    subject: `[Seeds] ${recruitmentTitle} 지원서가 접수되었습니다`,
    text:
      `${to.name}님, Seeds에 지원해 주셔서 감사합니다.\n\n` +
      `「${recruitmentTitle}」 지원서가 접수되었습니다.\n` +
      `진행 상황은 아래에서 지원할 때 정한 이메일·비밀번호로 로그인해 언제든 확인할 수 있습니다.\n${MY}\n\n` +
      `서류 결과가 나오면 이 메일로도 알려 드립니다.\n` +
      `불합격하거나 지원을 철회하면 결과 안내 ${PURGE_DAYS}일 뒤 계정과 지원서 개인정보가 삭제됩니다.` +
      SIGN,
  });
}

export function mailDocumentResult(to: To, pass: boolean, purgeOn: Date | null) {
  return sendMailSafely({
    ...base(to, pass ? "document_pass" : "document_fail"),
    subject: pass ? "[Seeds] 서류 전형 결과 — 면접 시간을 골라 주세요" : "[Seeds] 서류 전형 결과 안내",
    text: pass
      ? `${to.name}님, 서류 전형에 합격하셨습니다. 축하드립니다!\n\n` +
        `로그인해서 면접 시간을 골라 주세요. 선착순이라 먼저 고른 분이 그 시간을 갖습니다.\n${MY}` +
        SIGN
      : `${to.name}님, Seeds에 관심을 가지고 지원해 주셔서 진심으로 감사합니다.\n\n` +
        `아쉽게도 이번 서류 전형에서는 함께하지 못하게 되었습니다.\n` +
        `다음 모집에서 다시 만나기를 바랍니다.\n\n` +
        (purgeOn ? `계정과 지원서 개인정보는 ${kstDate(purgeOn)} 삭제됩니다.` : "") +
        SIGN,
  });
}

export function mailInterviewBooked(to: To, startsAt: Date, durationMin: number, place: string | null) {
  return sendMailSafely({
    ...base(to, "interview_booked"),
    subject: `[Seeds] 면접 시간이 확정되었습니다 — ${kst(startsAt)}`,
    text:
      `${to.name}님, 면접 시간이 확정되었습니다.\n\n` +
      `시간: ${kst(startsAt)} (${durationMin}분)\n` +
      (place ? `장소·링크: ${place}\n` : `장소·링크: 운영진이 곧 알려 드립니다.\n`) +
      `\n시간을 바꾸거나 취소하려면 아래에서 할 수 있습니다(면접 직전에는 바꿀 수 없습니다).\n${MY}` +
      SIGN,
  });
}

export function mailFinalResult(to: To, accepted: boolean, purgeOn: Date | null) {
  return sendMailSafely({
    ...base(to, accepted ? "final_accept" : "final_reject"),
    subject: accepted ? "[Seeds] 최종 합격을 축하드립니다!" : "[Seeds] 최종 결과 안내",
    text: accepted
      ? `${to.name}님, Seeds 최종 합격을 축하드립니다!\n\n` +
        `활동 안내는 운영진이 곧 따로 드립니다. 지원할 때 만든 계정은 활동 시작 때 학생 계정으로 바뀌어 그대로 쓰시면 됩니다.\n${MY}` +
        SIGN
      : `${to.name}님, Seeds 면접까지 함께해 주셔서 감사합니다.\n\n` +
        `아쉽게도 이번에는 함께하지 못하게 되었습니다. 다음 모집에서 다시 만나기를 바랍니다.\n\n` +
        (purgeOn ? `계정과 지원서 개인정보는 ${kstDate(purgeOn)} 삭제됩니다.` : "") +
        SIGN,
  });
}

export function mailAccountRequestResult(
  to: { email: string; name: string; requestId: number; userId?: number | null },
  kind: "admin" | "mentor",
  approved: boolean,
  reason?: string | null,
) {
  const who = kind === "admin" ? "운영진" : "멘토";
  return sendMailSafely({
    to: to.email,
    templateId: approved ? "account_request_approved" : "account_request_rejected",
    recipientType: kind,
    recipientId: to.userId ?? undefined,
    relatedObjectType: "account_request",
    relatedObjectId: to.requestId,
    subject: approved ? `[Seeds] ${who} 가입이 수락되었습니다` : `[Seeds] ${who} 가입 신청 결과`,
    text: approved
      ? `${to.name}님, Seeds ${who} 가입이 수락되었습니다.\n\n` +
        `신청할 때 정한 이메일·비밀번호로 로그인하세요.\n${SITE}/login\n\n` +
        (kind === "mentor" ? "멘토 소개는 로그인 뒤 '내 프로필'에서 언제든 고칠 수 있습니다." : "") +
        SIGN
      : `${to.name}님, Seeds ${who} 가입 신청을 이번에는 수락하지 못했습니다.` +
        (reason ? `\n\n사유: ${reason}` : "") +
        `\n\n궁금한 점은 운영진에게 문의해 주세요.` +
        SIGN,
  });
}
