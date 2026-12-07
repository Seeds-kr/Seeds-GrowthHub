import { useEffect } from "react";
import seoPages from "./seo-pages.json";

/**
 * 브라우저 탭 제목을 페이지에 맞춘다.
 *
 * 전에는 모든 화면이 `index.html` 의 `Seeds` 그대로였다. 탭을 여럿 열면 전부
 * 같은 이름이라 구분이 안 되고, 방문 기록·북마크도 마찬가지다. 운영진은 지원서와
 * 회의록과 재정을 나란히 열어 두고 오가는 사람들이라 이게 매일 걸린다.
 *
 * **네비 라벨을 그대로 쓴다.** 제목을 따로 적어 두면 메뉴 이름을 바꿀 때 한쪽만
 * 바뀌어 갈린다 — 이 레포에서 사이드바만 고치고 화면 제목을 안 고쳐 `재정` 과
 * `재정(Finance)` 가 갈린 적이 있다(2026-08-25).
 *
 * 순서는 **구체적인 것이 앞**이다. `지원서 관리 · Seeds` 는 탭이 좁아져도 앞부분이
 * 남지만, `Seeds · 지원서 관리` 는 잘리면 전부 `Seeds…` 가 된다.
 */
const SUFFIX = "Seeds";

export function useDocumentTitle(label: string | null | undefined): void {
  useEffect(() => {
    const next = label ? `${label} · ${SUFFIX}` : SUFFIX;
    if (document.title !== next) document.title = next;
    // 되돌리지 않는다. 다음 화면이 자기 제목을 정하므로, 여기서 원복하면
    // 화면 전환마다 "Seeds" 가 한 번 깜빡인다.
  }, [label]);
}

/**
 * 공개 페이지의 탭 제목. 검색 로봇은 라우터가 첫 HTML 에 넣은 제목(seo-pages.json)과
 * 화면이 그린 뒤의 `document.title` 을 둘 다 본다 — 둘이 다르면 구글은 뒤의 것을 쓴다.
 * 그래서 공개 페이지는 네비 라벨이 아니라 같은 파일의 제목을 그대로 쓴다.
 *
 * `null` 이면 손대지 않는다 — 사람 상세처럼 페이지가 데이터를 받은 뒤 스스로 정하는 곳.
 */
type SeoPages = { defaultTitle: string; pages: Record<string, { title: string }>; aliases?: Record<string, string> };
const SEO = seoPages as SeoPages;

export function publicPageTitle(path: string): string {
  const key = SEO.aliases?.[path] ?? path;
  return SEO.pages[key]?.title ?? SEO.defaultTitle;
}

export function useExactDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (title && document.title !== title) document.title = title;
  }, [title]);
}
