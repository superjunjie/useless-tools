export function SkeletonList() {
  return (
    <div className="clip-list skeleton-list" aria-label="正在加载剪贴板历史" aria-busy="true">
      {Array.from({ length: 5 }, (_, index) => (
        <div className="clip-card skeleton-card" key={index}>
          <span className="skeleton skeleton-icon" />
          <div className="skeleton-copy">
            <div className="skeleton-row">
              <span className="skeleton skeleton-pill" />
              <span className="skeleton skeleton-time" />
            </div>
            <span className="skeleton skeleton-line skeleton-line--wide" />
            <span className="skeleton skeleton-line skeleton-line--short" />
          </div>
          <span className="skeleton skeleton-action" />
        </div>
      ))}
    </div>
  );
}
