import { lazy, type ComponentType } from "react";

/**
 * 화면(과 셸 레이아웃)을 그 경로에 처음 들어갈 때 받아 오게 한다(경로별 코드 분할).
 *
 * 분할하기 전에는 공개 사이트 방문자도 운영진·학생 화면 77개가 든 1.29MB 묶음을
 * 통째로 받았다.
 *
 * 배포 틈 처리: 배포하면 vite 가 dist 를 비우고 새 해시 이름으로 다시 만든다. 배포
 * 전에 열어 둔 탭이 아직 안 받은 화면으로 이동하면 옛 이름의 조각을 찾는데, 그
 * 파일은 이미 없다(router.mjs 는 없는 경로에 index.html 을 돌려주므로 모듈 로드가
 * 실패한다). 그때 새로고침해 새 index.html 을 받게 한다.
 *
 * 무한 새로고침 방지는 "마지막 자동 새로고침 시각" 으로 한다. 직전 자동 새로고침이
 * 10초 안이면 다시 새로고침하지 않고 오류를 던진다(PageLoadBoundary 가 안내를 띄운다).
 * 처음엔 "새로고침했음" 표시를 두고 아무 조각이나 받아지면 지웠는데, 그러면 새로고침
 * 뒤 셸 조각이 먼저 받아지며 표시가 지워져 실패하는 화면 조각이 새로고침을 무한히
 * 반복했다(2026-12-05 Playwright 로 재현). 시각은 성공해도 지우지 않는다.
 */
const RELOAD_AT = "seeds:chunk-reload-at";
const RELOAD_WINDOW_MS = 10_000;

function reloadedRecently(): boolean {
  try {
    const at = Number(sessionStorage.getItem(RELOAD_AT) ?? 0);
    return Date.now() - at < RELOAD_WINDOW_MS;
  } catch {
    return true; // 저장소가 막혀 있으면 기록을 남길 수 없으니 새로고침하지 않는다
  }
}

export function page<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch((err) => {
      if (reloadedRecently()) throw err;
      try { sessionStorage.setItem(RELOAD_AT, String(Date.now())); } catch { /* reloadedRecently 에서 걸러졌다 */ }
      window.location.reload();
      return new Promise<{ default: T }>(() => {});
    }),
  );
}
