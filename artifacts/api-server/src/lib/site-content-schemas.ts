import { z } from "zod";
import type { SiteContentKey } from "./site-content-defaults";

const homeSchema = z.object({
  hero: z.object({
    eyebrow: z.string(),
    title: z.string(),
    body: z.string(),
    primaryCtaLabel: z.string(),
    primaryCtaHref: z.string(),
    secondaryCtaLabel: z.string(),
    secondaryCtaHref: z.string(),
  }),
  stats: z.object({
    eyebrow: z.string(),
    title: z.string(),
    since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD"),
    baseProjects: z.number().int().min(0),
    baseMembers: z.number().int().min(0),
  }),
  about: z.object({
    eyebrow: z.string(),
    title: z.string(),
    body: z.string(),
    ctaLabel: z.string(),
    ctaHref: z.string(),
  }),
  projects: z.object({
    eyebrow: z.string(),
    title: z.string(),
    body: z.string(),
    items: z.array(z.object({ title: z.string(), summary: z.string(), status: z.string() })),
  }),
  activities: z.object({
    eyebrow: z.string(),
    title: z.string(),
    items: z.array(z.object({ date: z.string(), title: z.string(), summary: z.string() })),
  }),
  recruitBanner: z.object({
    eyebrow: z.string(),
    title: z.string(),
    body: z.string(),
    ctaLabel: z.string(),
    ctaHref: z.string(),
  }),
});

const recruitSchema = z.object({
  hero: z.object({
    eyebrow: z.string(),
    headlineLine1: z.string(),
    headlineLine2: z.string(),
    body: z.string(),
    ctaLabel: z.string(),
  }),
  intro: z.object({
    eyebrow: z.string(),
    title: z.string(),
    body: z.string(),
    features: z.array(z.object({ title: z.string(), desc: z.string() })),
  }),
  applicants: z.object({
    eyebrow: z.string(),
    title: z.string(),
    items: z.array(z.string()),
  }),
  flow: z.object({
    eyebrow: z.string(),
    title: z.string(),
    steps: z.array(z.object({ month: z.string(), title: z.string(), desc: z.string() })),
  }),
  schedule: z.object({
    eyebrow: z.string(),
    title: z.string(),
    steps: z.array(z.object({ phase: z.string(), date: z.string(), desc: z.string() })),
  }),
  faqTeaser: z.object({
    eyebrow: z.string(),
    title: z.string(),
    items: z.array(z.object({ q: z.string(), a: z.string() })),
    ctaLabel: z.string(),
  }),
  cta: z.object({ title: z.string(), body: z.string(), ctaLabel: z.string() }),
});

const aboutSchema = z.object({
  title: z.string(),
  intro: z.string(),
  sections: z.array(z.object({ heading: z.string(), body: z.string() })),
  values: z.array(z.object({ label: z.string(), desc: z.string() })),
});

const programSchema = z.object({
  title: z.string(),
  curriculum: z.object({
    heading: z.string(),
    items: z.array(z.object({ title: z.string(), desc: z.string() })),
  }),
  benefits: z.object({
    heading: z.string(),
    items: z.array(z.string()),
  }),
});

const faqSchema = z.object({
  title: z.string(),
  items: z.array(z.object({ q: z.string(), a: z.string() })),
});

export const SITE_CONTENT_SCHEMAS: Record<SiteContentKey, z.ZodTypeAny> = {
  "page.home": homeSchema,
  "page.recruit": recruitSchema,
  "page.about": aboutSchema,
  "page.program": programSchema,
  "page.faq": faqSchema,
};
