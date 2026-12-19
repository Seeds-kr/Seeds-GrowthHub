import { Router, type IRouter } from "express";
import { CreateApplicationBody } from "@workspace/api-zod";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, applicationsTable, recruitmentsTable, usersTable, isAccepting } from "@workspace/db";
import { hashPassword, setSessionCookie } from "../lib/auth";
import { createRateLimit } from "../lib/rate-limit";
import { mailApplicationReceived } from "../lib/recruit-mail";

const router: IRouter = Router();

// 지원하며 계정을 만든다(설계 10 §2). 비밀번호는 생성된 zod(CreateApplicationBody)에 없어
// 따로 읽는다 — 그쪽은 모르는 키를 조용히 버린다.
const Password = z.string().min(8).max(200);

// 지원 = 계정 생성이라, 한 곳에서 계정을 마구 찍어 내지 못하게 IP 당 시간당 20건.
const applyRateLimit = createRateLimit({
  windowMs: 60 * 60_000,
  max: 20,
  message: "지원 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.",
});

router.post("/applications", applyRateLimit, async (req, res) => {
  const parsed = CreateApplicationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid application data" });
    return;
  }
  const pw = Password.safeParse((req.body as { password?: unknown })?.password);
  if (!pw.success) {
    res.status(400).json({ error: "비밀번호를 8자 이상으로 정해 주세요.", code: "password_required" });
    return;
  }
  const data = parsed.data;
  // 지원은 지금 받는 모집 공고에만 낸다(설계 08). 공고를 안 골랐으면, 받는 공고가
  // 하나뿐일 때만 그것으로 본다 — 둘 이상이면 어디에 낸 건지 알 수 없으니 묻는다.
  const open = (
    await db
      .select()
      .from(recruitmentsTable)
      .where(eq(recruitmentsTable.status, "open"))
      .orderBy(asc(recruitmentsTable.id))
  ).filter((r) => isAccepting(r));
  let recruitmentId: number;
  if (data.recruitmentId !== undefined) {
    if (!open.some((r) => r.id === data.recruitmentId)) {
      res.status(409).json({ error: "지금은 이 모집에 지원할 수 없습니다.", code: "recruitment_closed" });
      return;
    }
    recruitmentId = data.recruitmentId;
  } else if (open.length === 1) {
    recruitmentId = open[0].id;
  } else {
    res.status(409).json({
      error: open.length === 0 ? "지금은 모집 기간이 아닙니다." : "지원할 모집을 골라 주세요.",
      code: open.length === 0 ? "no_open_recruitment" : "recruitment_required",
    });
    return;
  }
  const email = data.email.trim().toLowerCase();
  const [taken] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.email, email)).limit(1);
  if (taken) {
    res.status(409).json({
      error: "이미 가입된 이메일입니다. 로그인해서 지원 상태를 확인해 주세요.",
      code: "email_taken",
    });
    return;
  }
  const passwordHash = await hashPassword(pw.data);
  try {
    const { appId, user } = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(usersTable)
        .values({ name: data.name.trim(), email, passwordHash, role: "applicant", isActive: true })
        .returning();
      const [row] = await tx
      .insert(applicationsTable)
      .values({
        userId: user.id,
        name: data.name.trim(),
        email,
        phone: data.phone.trim(),
        school: data.school.trim(),
        grade: data.grade.trim(),
        birthYear: data.birthYear,
        interestArea: data.interestArea.trim(),
        motivation: data.motivation.trim(),
        experience: data.experience.trim(),
        problemAwareness: data.problemAwareness.trim(),
        expectation: data.expectation.trim(),
        privacyConsent: data.privacyConsent,
        recruitmentId,
        referralSource: data.referralSource ?? null,
        referralDetail: data.referralDetail?.trim() || null,
        // 처음 접한 곳도 "접한 곳 전부" 에 들어 있게 한다 — 복수 응답을 따로 세도 빠지지 않게.
        referralSources: [
          ...new Set([...(data.referralSource ? [data.referralSource] : []), ...(data.referralSources ?? [])]),
        ],
      })
      .returning({ id: applicationsTable.id });
      return { appId: row.id, user };
    });
    // 제출하면 바로 로그인된 상태 — 내 지원 화면으로 간다.
    setSessionCookie(res, { userId: user.id, role: "applicant", roles: ["applicant"] });
    const rec = open.find((r) => r.id === recruitmentId);
    void mailApplicationReceived(
      { email, name: user.name, applicationId: appId, userId: user.id },
      rec?.title ?? "Seeds 모집",
    );
    res.status(201).json({ id: appId });
  } catch (err) {
    // 같은 이메일로 거의 동시에 두 번 낸 경우 — users_email_unique 에 걸린다.
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "이미 가입된 이메일입니다. 로그인해서 지원 상태를 확인해 주세요.", code: "email_taken" });
      return;
    }
    req.log.error({ err }, "failed to create application");
    res.status(500).json({ error: "Failed to submit application" });
  }
});

export default router;
