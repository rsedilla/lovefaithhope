# Joining an online session: how others do it

Researched 2026-12-17, for the parent's Join button (`SKILL.md` §13.14).

**How it was done.** Public pages only: no sign-up, trial, login, form or download. We saw help text, not the products' real screens, and took no screenshots of them. "Read" means the page was opened and read. "Search summary" means only a search result was seen, so treat it as weaker. The UXKIN tool was not connected.

## Products

| Product | Before the window | During | After, late or failed | Source |
|---|---|---|---|---|
| Jane App | "Begin" shows next to today's appointment, up to 1 hour before. The page doesn't say what stands there earlier. | Camera and microphone test, then "Enter Waiting Room". The practitioner lets them in. | "Re-Join" | [Read](https://jane.app/guide/how-to-join-your-online-appointment-for-patients) |
| Cliniko | The link works from 10 minutes before. Earlier, a page says "The appointment hasn't yet started". | "Connect to the call", then "Waiting for [practitioner] to join the call" | "Reconnect". Later, "Link is expired". | [Read](https://help.cliniko.com/en/articles/3843932-telehealth-a-guide-for-patients) |
| SimplePractice | Clients open the link about 10 minutes before. Too early gives a "not started yet" screen. | Waiting room | Link ends 30 minutes after the session | Search summary (the pages refused us, 403): [1](https://support.simplepractice.com/hc/en-us/articles/42022903873677-Telehealth-waiting-room), [2](https://support.simplepractice.com/hc/en-us/articles/360002997731-Telehealth-FAQs) |
| MyChart, Cleveland Clinic (uses Zoom) | "Join Now" is grey until 15 minutes before. If it stays grey, the patient must press "Refresh Page". | The button turns green | Up to 20 minutes late, then the visit is cancelled. If disconnected, "Join Now" again. Long pop-up settings for each browser. | [Read](https://my.clevelandclinic.org/resources/mychart-virtual-visit-troubleshooting) |
| MyChart, OHSU | 15 minutes before. "If the button to join your video visit is not available, you may need to refresh your browser." | Hardware test, virtual waiting room | Pop-up settings for each browser | [Read](https://ohsu.edu/healthcare-now/prepare-your-video-visit-using-android) |
| MyChart, Cambridge University Hospitals (UK) | On the "Visit details" page. Greyed out until 15 minutes before. | Virtual waiting room, "your doctor will join when ready" | If the clinician is late, stay on the call. If the call fails, the clinician phones. | [Read](https://www.cuh.nhs.uk/our-services/outpatients/video-appointments/) |
| Google Calendar | No limit found | One clear "Join video call" button on the event, also for Zoom links, so people don't dig in the description | Nothing found | [Read](https://workspaceupdates.googleblog.com/2026/08/improving-google-calendars-interoperability-with-third-party-video-conferencing-solutions.html) |
| Zoom | Nothing official found | Users say joining in a phone's browser is limited and the app is the sure way. Some say "Launch Meeting" did nothing on Android. | Nothing official found | Forum posts only, search summary: [1](https://community.zoom.com/meetings-2/joining-a-zoom-meeting-via-a-phone-web-browser-35153), [2](https://devforum.zoom.us/t/opening-a-unique-join-url-from-a-web-browser-on-mobile-doesnt-launch-zoom-app/70837) |

## Guidance

| Topic | What it says | Source |
|---|---|---|
| Opening a new tab | It needs a direct tap. The browser may block it and return nothing. A tab can be opened empty first and sent to the address after. | [MDN, read](https://developer.mozilla.org/en-US/docs/Web/API/Window/open) |
| Waiting before opening | Permission from a tap lasts only a short, unstated time. On slow data the wait can outlast it. | [WebKit, read](https://webkit.org/blog/13862/the-user-activation-api/) |
| Buttons that are off | Say why, close to the button. Keep it reachable by keyboard (`aria-disabled`). Offer a way out, such as support. | [Smashing Magazine, read](https://smashingmagazine.com/2021/08/frustrating-design-patterns-disabled-buttons/) |
| Countdowns | Screen readers don't announce a timer's changes by default. Announce one useful moment only. | [MDN, read](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/timer_role) |

## What we take

1. **Join sits on the appointment**, not in a separate menu (all of them). Jane puts it in the upcoming list: that is option B.
2. **The same button brings people back** after a drop (Jane, Cliniko, Cleveland Clinic).
3. **A waiting-room line**, so a parent alone in Zoom doesn't think it failed (Cambridge, Cliniko).
4. **The name of the thing that opens.** Google says "Join video call". Ours can say "Zoom", the app parents know.

## What we leave

1. **A grey button that needs a refresh.** Two hospital pages have to explain it. Ours changes by itself.
2. **Teaching people to change pop-up settings.** Ours offers a second button that opens Zoom on the same page.
3. **"Link is expired" and other blunt endings.** We say the session has ended and offer help.
4. **Camera test and consent at the door.** Zoom has its own test, and consent is given at booking (§5.20).
5. **A cut-off for being late.** Our rule is already set: Join works until the end (§7.4).

## How the options compare

| Finding | Today | A: appointment page | B: first page too | C: session page |
|---|---|---|---|---|
| Join is where people land | No Join | One page away | Yes | One page away |
| Says when it opens | "15 minutes before" | "15 minutes before" | The clock time | The clock time |
| Avoids a button that is off | Yes | Yes | Yes | No, but it says why |
| Changes by itself | No | Yes | Yes | Yes |
| Same-page way in if blocked | No | Yes | Yes | Yes |
| Help with getting ready | No | No | No | Yes |
