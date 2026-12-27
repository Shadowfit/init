import { Component, type ReactNode } from 'react';

/**
 * 화면을 그리다 난 오류를 받아 안내로 바꾼다 — 없으면 React 가 전체를 내려 빈 화면만 남는다.
 * 버튼을 눌렀을 때나 서버 응답을 기다리다 난 오류는 여기로 오지 않는다(각 화면의 토스트·ErrorBox 가 맡는다).
 * 오류 원문은 React 가 콘솔에 남기므로 따로 적지 않는다.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown; failed: boolean }> {
  state = { error: null as unknown, failed: false };

  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { error } = this.state;
    return (
      <div className="card card-pad crash" role="alert">
        <h2>화면을 표시하지 못했어요</h2>
        <p>다시 시도해도 같으면 새로고침해주세요. 저장하지 않은 입력은 사라져요.</p>
        <p className="crash-detail">{error instanceof Error ? error.message : String(error)}</p>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => this.setState({ error: null, failed: false })}>다시 시도</button>
          {/* 배포 뒤 옛 파일을 못 받아 난 오류는 새로고침해야 풀린다(lazy 는 실패를 기억한다) */}
          <button className="btn btn-outline" onClick={() => window.location.reload()}>새로고침</button>
        </div>
      </div>
    );
  }
}
