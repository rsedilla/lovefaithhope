# AAC screening requests: research before the options (`SKILL.md` §13.14)

Public pages only, read 2026-12-18. Patterns only: no text, images or colours were copied (§13.13). No screenshots were saved.

## 1. How real services handle "send a request, the provider decides, then an appointment"

| Source | What the person sends | What happens after | How the appointment is made | What we take |
|---|---|---|---|---|
| NHS App, request a GP appointment ([nhs.uk](https://www.nhs.uk/nhs-app/help/appointments/request-gp-appointment/)) | A short online form; may be sent for a child or someone they care for | The surgery reviews it and replies | The surgery replies with an appointment or other help | Sending "for someone I care for" from one account; urgent problems are pointed elsewhere before the form (our safety lines) |
| NHS App, e-Referral ([nhs.uk](https://www.nhs.uk/nhs-services/online-services/nhs-app/nhs-app-help-and-support/using-the-e-referral-service-in-the-nhs-app/)) | Nothing: the referral is made for them | The referral shows in the app | The patient picks a clinic and a time, checks and books; moving or cancelling is a request | "Invited to book": the provider opens booking, the person picks the time (option C) |
| Hospital and other appointments in the NHS App ([nhs.uk](https://www.nhs.uk/nhs-app/help/appointments/hospital-and-other-appointments/)) | – | – | States shown as booked, pending, rescheduled, cancelled | One plain state per item, in words |
| AAC clinic referral forms (for example [SJSU child form](https://www.sjsu.edu/cds/docs/AAC%20Assessment%20Clinic%20child%20referral%20form.pdf), [Northeastern pediatric application](https://bouve.northeastern.edu/wp-content/uploads/2024/05/Augmentative-and-Alternative-Communication-Pediatric-Application.pdf), [CHOP questionnaire](https://www.chop.edu/sites/default/files/2024-06/aac-questionnaire.doc), [NAU AAC](https://in.nau.edu/institute-human-development/aac/)) | Long packets: referral reason, diagnoses, past therapy, reports, physician order, releases | The clinic schedules after reviewing the packet | Staff schedule | What **not** to do on a first request: our form stays at BR §5's short list; history goes to the intake after booking (BR §5, §14.12) |
| GOV.UK confirmation pages ([design-system.service.gov.uk](https://design-system.service.gov.uk/patterns/confirmation-pages/)) | – | Say what happens next and when; give contact details; no buttons inside the panel | – | The "Sent" message: what happens next, no promised time (clinic Q68), Messenger and call |
| GOV.UK / NHS task-list status ("Cannot start yet" with a reason) ([GOV.UK design notes](https://designnotes.blog.gov.uk/2023/12/15/working-as-a-community-to-iterate-the-task-list-pattern/), [NHS task list](https://service-manual.nhs.uk/design-system/components/task-list)) | – | A status in words, with why the person can't act yet | – | Each request state has a word, an icon and one line saying what happens next |
| Expressable (our reference, `research/Expressable - what to apply.md` row 37) | A short screener in the portal | – | – | "Screener = AAC screening request" in the portal, not on a public page |

## 2. What most of them do
1. The request form is short; detail comes later from the provider.
2. Urgent problems are pointed elsewhere **before** the form.
3. After sending, the person sees what happens next, and how to reach the provider.
4. The appointment is made in one of three ways: **the provider books it** (GP reply), **the provider offers times** (some clinic systems), or **the provider opens booking and the person picks** (e-Referral).
5. Status is one plain word, not a colour.

## 3. Where our flow differs, and why
- **No promised reply time.** The clinic has not said how soon it answers (clinic Q68), so no option promises one.
- **No reference number.** The request is tied to the child on My children; the parent finds it there.
- **Adults** are routed to the clinic rather than a portal form until §16.45 is decided.

## 4. Which option uses which finding
| Finding | A: clinic books | B: clinic offers times | C: clinic opens booking |
|---|---|---|---|
| Short form, history later | yes | yes | yes |
| Safety lines before the form | yes | yes | yes |
| "What happens next" after sending | yes | yes | yes |
| Provider books | **yes** | – | as a fallback |
| Provider offers times | – | **yes** | – |
| Person picks from open booking | – | – | **yes** |
| One word + icon per state | yes | yes | yes |

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-18 | First version | UI/UX & Content Designer |
