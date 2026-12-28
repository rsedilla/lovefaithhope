# Love Faith Hope Website: Roadmap

Owner: Chief AI · Last updated: 2026-12-04 · Team: main chat + 6 agents (ADR 0008) · Status details: `STATUS.md`

No calendar dates yet: each phase starts when the one before it is done and the clinic inputs it needs have arrived.

## The big picture
Ship in **two launches** so the clinic shows up on Google early while the harder booking system is built:
- **Launch 1, Public website:** services, team, how it works, fees, FAQ, location, Messenger/Call/request form. No logins, no stored health data. **Installable as a PWA** (home-screen app, offline page).
- **Launch 2, Booking + parent portal + staff dashboard + teleconsult links + PWA push notifications.**

---

## Phase 0: Foundation ✅ DONE
- Project brief, Expressable research, 10 agents + skills, `CLAUDE.md`
- GitHub repo connected and pushed

## Phase 1: Plan and decisions ⏭️ NEXT (no Hostinger needed)
| Task | Agent |
|---|---|
| Release plan (PRD) for Launch 1 and Launch 2, with "done when" lists | Chief AI |
| Decision records: stack, login method, hosting layout, VPS region (Malaysia), email provider (Amazon SES since ADR 0064; no SMS), **PWA approach** (service worker, caching rules, push) ✅ | System Architect (now Chief AI) |
| Booking rules table per service (draft) | Speech Therapist Advisor |
| Data model draft (draft 2 done; re-check by Architecture Guardian next) | Database Engineer (now Full-Stack Developer) |
| `STATUS.md` + list of questions for the clinic | Chief AI |
**Needs from clinic:** fees, hours, cancellation policy, therapist details, logo/colors.

## Phase 2: Design
| Task | Agent |
|---|---|
| Site map + design tokens from the clinic's brand | Designer |
| App icon, splash/theme colors, "Add to Home Screen" guide, offline screen | Designer |
| Clickable phone mockups: Home, Services (5), Meet the Team, How It Works, Fees & FAQ, Contact, plus Vision and Mission, Our Story, Learning Center, Testimonials, Join our team (ADR 0010) | Designer |
| Mockups for booking, parent portal, staff dashboard, Join-session | Designer |
| Mockup check as parents | Parent Persona Tester |
| **Clinic reviews and approves the look** | 👤 Clinic |

## Phase 3: Content
| Task | Agent |
|---|---|
| Clinical drafts: first visit, "Is my child on track?", parent coaching, bilingual FAQ, telepractice, glossary | Speech Therapist Advisor |
| Final page copy, titles, Taglish keywords, structured data (incl. service areas: Masbate, Mindoro, Batangas, Catanduanes, Laguna) | UI/UX & Content Designer |
| Owner's story, vision and mission, starter Parent Coaching and AAC articles (from the clinic owner's input) | UI/UX & Content Designer + Speech Therapist Advisor |
| **Licensed SLP approves all clinical wording** | 👤 Clinic SLP |

## Phase 4: Server setup
**Needs from owner:** 🛒 buy Hostinger VPS (**Malaysia**, can't change later) + domain name.
| Task | Agent |
|---|---|
| Lock down server, Docker + Caddy + PostgreSQL, HTTPS | Chief AI (`lfh-deploy`) + 👤 Owner |
| GitHub Actions pipeline, staging site, automatic rollback | Chief AI (`lfh-deploy`) |
| Backups (restic → Backblaze B2) + restore test, uptime monitor | Chief AI (`lfh-deploy`) + 👤 Owner |

## Phase 5: Build and ship Launch 1 (public website) 🚀
| Task | Agent |
|---|---|
| Build public pages from the approved designs and copy | Full-Stack Developer |
| PWA basics: manifest, icons, service worker, offline page, install prompt | Full-Stack Developer |
| QA: accessibility, phone speed, wording, security headers | QA & Privacy Reviewer |
| Parent persona test | Parent Persona Tester |
| Google Business Profile, Facebook link-up | UI/UX & Content Designer + 👤 Clinic |
| **Clinic approves → go live** | 👤 Clinic → Chief AI (`lfh-deploy`) |

## Phase 6: Build Launch 2 (booking system)
| Task | Agent |
|---|---|
| Database: schema, no-double-booking rule, audit logs, roles | Full-Stack Developer |
| Parent sign-up/login, roles | Full-Stack Developer |
| Booking, reschedule, cancel; AAC screening (no Play Group, ADR 0019) | Full-Stack Developer |
| Parent portal + Join-session (Zoom link) | Full-Stack Developer |
| Staff dashboard: availability, time off, appointments, Zoom links | Full-Stack Developer |
| Email notifications (Amazon SES) | Full-Stack Developer |
| PWA push notifications (opt-in; email always sent too) | Full-Stack Developer |
| Review of every PR against `SKILL.md` | Architecture Guardian |

## Phase 7: Test and privacy readiness
| Task | Agent |
|---|---|
| Full QA release gate (functional, OWASP 2025, privacy, accessibility, speed) | QA & Privacy Reviewer |
| 8 parent personas × 8 tasks | Parent Persona Tester |
| **3–5 real parents test booking** | 👤 Clinic + owner |
| **Privacy checklist:** DPO named, NPC registration checked, Privacy Impact Assessment, 72-hour breach plan, privacy notice | 👤 Clinic owner |

## Phase 8: Launch 2 🚀
- Clinic approves → Chief AI publishes (`lfh-deploy`) → smoke checks → monitoring watch for the first week
- Announce on Facebook and the Google profile; train staff on the dashboard

## Phase 9: After launch
- Learning Center articles (1–2 per month), weekly Google posts, ethical review requests
- Monthly: backup restore test, security updates, QA spot check
- **Later releases (owner decides):** online payments (GCash/cards), clinical notes and progress reports (asked for by the clinic owner; `SKILL.md` §16.49), secure messaging, home-practice materials

---

## What's blocking what
| Blocker | Blocks |
|---|---|
| Clinic: fees, hours, policies, therapist details, logo | Phase 2–3 |
| Clinic SLP approval of wording | Launch 1 |
| 🛒 Hostinger VPS + domain | Phase 4 → everything after |
| Privacy checklist (DPO, NPC, PIA) | Launch 2 |
