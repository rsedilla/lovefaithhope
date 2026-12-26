'use client';

import { useEffect } from 'react';

// The old staff home address, /staff. "Today" is not built (ADR 0056 Decision 1), so an old bookmark or link is sent
// on to My calendar. The site is a static export (SKILL.md §2.3): there is no server to redirect, so the page does it
// in the browser, replacing itself in the history so Back doesn't bounce. It asks the API nothing and shows nothing
// private: My calendar's own guard sends a signed-out visitor to sign-in (§9.7).
const CALENDAR = '/staff/calendar';

export function StaffHome() {
  useEffect(() => {
    window.location.replace(CALENDAR);
  }, []);
  return (
    <main id="main" className="auth">
      <div className="auth-body">
        <p className="sub" role="status">
          Opening your calendar…
        </p>
        <p>
          <a className="link-btn" href={CALENDAR}>
            Open my calendar
          </a>
        </p>
      </div>
    </main>
  );
}
