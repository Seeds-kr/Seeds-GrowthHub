import { Router, type IRouter } from "express";
import { CreateApplicationBody } from "@workspace/api-zod";
import { asc, eq } from "drizzle-orm";
import { db, applicationsTable, recruitmentsTable, isAccepting } from "@workspace/db";

const router: IRouter = Router();

router.post("/applications", async (req, res) => {
  const parsed = CreateApplicationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid application data" });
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
  try {
    const [row] = await db
      .insert(applicationsTable)
      .values({
        name: data.name.trim(),
        email: data.email.trim().toLowerCase(),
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
    res.status(201).json({ id: row.id });
  } catch (err) {
    req.log.error({ err }, "failed to create application");
    res.status(500).json({ error: "Failed to submit application" });
  }
});

export default router;
