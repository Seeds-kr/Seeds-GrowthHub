import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/**
 * 화면 조각을 끝내 못 받았을 때 빈 화면 대신 안내를 띄운다.
 *
 * 경로별 분할(lib/lazy-page.ts) 뒤로 생긴 실패 모양이다. 조각 하나가 받아지지 않으면
 * lazy-page 가 한 번 새로고침하고, 그래도 안 되면 오류를 던진다. 이 경계가 없으면
 * React 가 앱 전체를 내려 하얀 화면만 남는다(2026-12-05 실측). 화면 코드의 다른
 * 렌더 오류도 같은 이유로 여기서 잡힌다 — 그래서 문구가 "불러오지" 가 아니라 "표시하지" 다.
 *
 * `resetKey`(현재 경로)가 바뀌면 오류 상태를 푼다. 다른 화면으로 옮기면 다시 시도하게
 * 하려는 것이다 — 경로로 key 를 주면 같은 화면 안 매개변수 이동에서도 통째로 다시
 * 마운트되므로 그렇게 하지 않는다.
 */
export class PageLoadBoundary extends Component<{ resetKey: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: { resetKey: string }) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center" role="alert">
        <p className="font-medium">화면을 표시하지 못했습니다.</p>
        <p className="text-sm text-muted-foreground">네트워크가 잠시 끊겼거나 새 버전이 배포되는 중일 수 있습니다.</p>
        <Button variant="outline" onClick={() => window.location.reload()}>새로고침</Button>
      </div>
    );
  }
}
