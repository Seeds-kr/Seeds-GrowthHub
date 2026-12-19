import tls from "node:tls";
import { randomUUID } from "node:crypto";
import { db, communicationLogsTable } from "@workspace/db";
import { logger } from "./logger";

/**
 * 결과 안내 메일(설계 10 §6, ADR-007 갱신 2026-12-19).
 *
 * 받는 사람은 지원자·가입 신청자 **본인**뿐이다. 운영 알림은 여전히 Discord(notify.ts).
 * 보내는 계정은 Gmail(seedsgrow.org@gmail.com) + 앱 비밀번호 — 송도 `~/.secrets/seeds-preview.env`
 * 의 SEEDS_SMTP_USER / SEEDS_SMTP_PASS. 없으면 메일만 조용히 꺼진다.
 *
 * 라이브러리 없이 node:tls 로 SMTPS(465)를 직접 말한다. api-server 는 의존성을 번들하므로
 * 새 패키지는 송도에서 pnpm install 을 거쳐야 하는데, 그쪽은 빌드 스크립트 승인 문제로
 * 설치가 막힌 적이 있다(2026-12-19). 필요한 것은 로그인·보내기 한 통뿐이라 짧다.
 *
 * 보내기는 요청을 막지 않는다 — sendMailSafely 는 실패해도 던지지 않고 이력에 failed 로 남긴다.
 */

const HOST = process.env.SEEDS_SMTP_HOST || "smtp.gmail.com";
const PORT = Number(process.env.SEEDS_SMTP_PORT || 465);
const FROM_NAME = process.env.SEEDS_SMTP_FROM_NAME || "Seeds 시즈";

export function mailEnabled(): boolean {
  return !!(process.env.SEEDS_SMTP_USER && process.env.SEEDS_SMTP_PASS);
}

export type MailInput = {
  to: string;
  subject: string;
  /** 평문 본문. 줄바꿈 그대로 보인다. */
  text: string;
  templateId: string;
  recipientType?: string;
  recipientId?: number;
  relatedObjectType?: string;
  relatedObjectId?: number;
};

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const wrap76 = (s: string) => s.replace(/.{1,76}/g, "$&\r\n");
const cleanAddr = (s: string) => s.replace(/[\r\n<>]/g, "").trim();

function buildMessage(from: string, input: MailInput): string {
  const to = cleanAddr(input.to);
  const headers = [
    `From: ${encodeHeader(FROM_NAME)} <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeHeader(input.subject.replace(/[\r\n]+/g, " "))}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${randomUUID()}@seedsgrow.org>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  // base64 본문은 '.' 으로 시작하는 줄이 생기지 않아 dot-stuffing 이 필요 없다.
  return `${headers.join("\r\n")}\r\n\r\n${wrap76(b64(input.text.replace(/\r?\n/g, "\r\n")))}`;
}

/** SMTP 한 통. 응답 코드가 기대와 다르면 던진다. */
async function smtpSend(user: string, pass: string, input: MailInput): Promise<void> {
  const socket = tls.connect({ host: HOST, port: PORT, servername: HOST });
  socket.setEncoding("utf8");
  socket.setTimeout(20_000, () => socket.destroy(new Error("smtp timeout")));

  let buf = "";
  const waiters: ((line: string) => void)[] = [];
  const replies: string[] = [];
  socket.on("data", (chunk: string) => {
    buf += chunk;
    let i: number;
    // 여러 줄 응답은 "250-…" 로 이어지다 "250 …" 로 끝난다. 끝 줄 하나만 넘긴다.
    while ((i = buf.indexOf("\r\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
        const w = waiters.shift();
        if (w) w(line);
        else replies.push(line);
      }
    }
  });
  const closed = new Promise<never>((_, reject) => {
    socket.once("error", reject);
    socket.once("close", () => reject(new Error("smtp connection closed")));
  });
  const next = () =>
    Promise.race([
      new Promise<string>((resolve) => {
        const r = replies.shift();
        if (r) resolve(r);
        else waiters.push(resolve);
      }),
      closed,
    ]);
  const expect = async (code: string, what: string) => {
    const line = await next();
    if (!line.startsWith(code)) throw new Error(`smtp ${what}: ${line.slice(0, 120)}`);
  };
  const cmd = async (line: string, code: string, what: string) => {
    socket.write(`${line}\r\n`);
    await expect(code, what);
  };

  try {
    await expect("220", "greeting");
    await cmd("EHLO seedsgrow.org", "250", "ehlo");
    await cmd(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, "235", "auth");
    await cmd(`MAIL FROM:<${user}>`, "250", "mail from");
    await cmd(`RCPT TO:<${cleanAddr(input.to)}>`, "25", "rcpt to");
    await cmd("DATA", "354", "data");
    socket.write(buildMessage(user, input));
    await cmd(".", "250", "message");
    socket.write("QUIT\r\n");
  } finally {
    socket.end();
    closed.catch(() => {});
  }
}

/**
 * 보내고 이력을 남긴다. 절대 던지지 않는다. 메일이 꺼져 있으면 아무것도 안 한다.
 * 호출하는 쪽은 await 하지 않아도 된다(`void sendMailSafely(...)`).
 */
export async function sendMailSafely(input: MailInput): Promise<"sent" | "failed" | "disabled"> {
  const user = process.env.SEEDS_SMTP_USER;
  const pass = process.env.SEEDS_SMTP_PASS;
  if (!user || !pass) return "disabled";
  let status: "sent" | "failed" = "sent";
  let error: string | null = null;
  try {
    await smtpSend(user, pass, input);
  } catch (err) {
    status = "failed";
    error = err instanceof Error ? err.message : String(err);
    logger.warn({ templateId: input.templateId, err: error }, "mail send failed");
  }
  try {
    await db.insert(communicationLogsTable).values({
      channel: "email",
      templateId: input.templateId,
      subject: input.subject,
      recipientType: input.recipientType ?? null,
      recipientId: input.recipientId ?? null,
      recipientAddress: cleanAddr(input.to),
      relatedObjectType: input.relatedObjectType ?? null,
      relatedObjectId: input.relatedObjectId ?? null,
      status,
      failureReason: error,
      sentAt: status === "sent" ? new Date() : null,
    });
  } catch (err) {
    logger.warn({ err }, "mail log insert failed");
  }
  return status;
}
