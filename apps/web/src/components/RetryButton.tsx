'use client';

/** "Try again" on the offline page: reloads the page the visitor wanted. */
export function RetryButton() {
  return (
    <button className="btn btn-primary" type="button" onClick={() => window.location.reload()}>
      Try again
    </button>
  );
}
