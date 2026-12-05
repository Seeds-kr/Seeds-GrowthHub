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
 * 실패한다). 그때 한 번만 새로고침해 새 index.html 을 받게 한다. 새로고침 뒤에도
 * 실패하면 진짜 오류이므로 그대로 던진다 — 무한 새로고침을 막는 표시가 sessionStorage
 * 에 남는다.
 */
const RELOAD_FLAG = "seeds:chunk-reload";

export function page<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().then(
      (mod) => {
        try { sessionStorage.removeItem(RELOAD_FLAG); } catch { /* 저장소가 막혀도 동작은 같다 */ }
        return mod;
      },
      (err) => {
        let reloaded = false;
        try { reloaded = sessionStorage.getItem(RELOAD_FLAG) === "1"; } catch { reloaded = true; }
        if (!reloaded) {
          try { sessionStorage.setItem(RELOAD_FLAG, "1"); } catch { /* 위에서 막혔으면 여기 안 온다 */ }
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
        throw err;
      },
    ),
  );
}
