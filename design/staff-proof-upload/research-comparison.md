# Staff upload of a family's payment screenshot: how real products do it

Research done 2026-12-13 by the UI/UX & Content Designer. This is the `SKILL.md` §13.14 step for ADR 0046 Decision 3: a coordinator or admin attaches, to one family's seat, the GCash or bank-transfer screenshot the family sent by Messenger or email.

- **Method:** web search, then the products' own public help pages and published guidance, read as text. No sign-ups, trials, log-ins, forms or downloads.
- **Screenshots:** none taken. The upload screens of these products sit behind log-ins and their help pages are text. `design/staff-proof-upload/research/` stays empty.
- **Patterns only (§13.13).** No text, images, colours or logos are copied.
- Help pages can lag behind the live product. Rows read only through a search summary say so.
- Earlier research that still applies and is not repeated here: `design/staff-dashboard/research-comparison.md` (queues and counts on the staff home) and the parent upload work in `design/payment-proof/notes.md` (Option A, one form, chosen 2026-12-05).

## 1. Comparison: products where staff attach a document on someone's behalf

| # | Product | Where staff start | How the right person or record is fixed | Check before saving | Upload vs approval | Source |
|---|---|---|---|---|---|---|
| P1 | **Cliniko** (clinic software) | Open the patient, then **Files**, then **Add file**; drag and drop on desktop. On mobile, "+" then camera, photo library or files. | The record is chosen **first**: the upload happens inside the patient's page, so the file can only go there. | None on desktop; the file shows as "uploading", then as attached. On mobile, a camera photo has a "Use Photo" step. | No review step. Only the uploader, a senior receptionist or an admin can archive it. | [Attach a file to a patient](https://help.cliniko.com/en/articles/1132946-attach-a-file-to-a-patient) |
| P2 | **Jane App** (clinic software) | The patient's chart: "New Chart Entry", then File/Image; or the patient's Files area, drag and drop. | Record first, as Cliniko. | Not described. | **Separate review.** For files a practitioner must review (labs, x-rays), front-desk staff upload them as a draft chart entry, assign it to the practitioner, and the practitioner signs it off later from a "Drafts" filter. | [Files area in chart](https://jane.app/guide/files-area-in-chart) · [Uploads for review](https://jane.app/guide/uploads-for-review-labs-x-rays-and-other-reporting) |
| P3 | **Fresha** (booking software) | Client list, open the client, then Files, then **Add**. | Record first. | A "Preview file" action after upload, from the file's menu. | No review step. Files are private to the team. | [Add files to client profiles](https://www.fresha.com/help-center/knowledge-base/clients/596-add-files-to-client-profiles) |
| P4 | **SimplePractice** (therapy practices) | The client's profile: an Upload button; on the mobile app, "+" then "Take photo" or "Pick a file". | Record first. | Not described. | Not described. | [Help centre search summary](https://support.simplepractice.com/hc/en-us/articles/42031597061517) (search summary; steps for the Files tab not confirmed) |
| P5 | **QuickBooks Online** (accounting) | **Inbox first:** a Receipts area; upload from the computer, Google Drive or by email. Each file goes to a **For review** list. | Matched **after** the upload: QuickBooks suggests possible transactions ("See suggested matches"), the person picks one and presses Match, or searches manually. | The match is the check: the person compares the suggested record before Match. | Upload lands in "For review"; it is only filed after a separate Match / Save step. Community threads report wrong or missing matches that people undo and redo. | [Upload receipts and bills](https://quickbooks.intuit.com/learn-support/en-us/help-article/import-transactions/upload-receipts-bills-quickbooks-online/L862MmZHn_US_en_US) · [Community: wrong matches](https://quickbooks.intuit.com/community/banking-4/why-don-t-my-matched-receipts-show-up-on-the-individual-transaction-in-quickbooks-online-and-where-can-i-confirm-the-match-went-through-30920) |
| P6 | **Xero** (accounting) | A Files inbox, or attach from inside a transaction. | Users report a file in the inbox **can't** be attached to an existing bank transaction from the inbox; it is attached from inside the transaction. New invoices ask for the contact before a file can be attached. | Not described. | Not described. | [Ideas forum: attach to an existing transaction](https://productideas.xero.com/forums/967130-contacts-documents/suggestions/50311365-files-inbox-attach-to-an-existing-transaction) · [Ideas forum: contact first](https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/48477905-invoicing-documents-ability-to-attach-files-be) (user reports, not official help) |
| P7 | **Ramp** (company cards) | Automatic matching first; when it fails, a **"Missing items"** list of transactions that still need a receipt, or open the transaction and upload there. | Record first in the manual path: the upload sits on that transaction. | Not described. | Reviewers (admin, manager, accountant) flag a wrong receipt as a separate step; both the wrong and the corrected receipt stay with timestamps for audit. | [Submitting receipts](https://support.ramp.com/hc/en-us/articles/360042588454-Submitting-receipts-memos-and-accounting-for-your-Ramp-transactions) · [Wrong receipt uploaded](https://ramp.com/answers/receipt-compliance/employee-uploads-the-wrong-receipt) |
| P8 | **Expensify** (expenses) | Scan the receipt first; it merges with a card transaction automatically. | Automatic match only when amount, date and currency agree; otherwise it waits, or the person acts by hand. | The merge rules are the check. | Not described. | [Prevent duplicate expenses](https://help.expensify.com/articles/expensify-classic/expenses/How-to-prevent-duplicate-expenses) (search summary) |
| P9 | **Square Invoices** (payments outside the app) | Open the invoice, then "Mark as paid" or "Record payment", with a method (cash, cheque, other) and an optional note. | Record first: you are inside the invoice. | Not described. | **None:** recording the payment marks the invoice paid in one step. This is the "staff tick paid" path ADR 0011 rejected. | [Accept payment for an invoice](https://squareup.com/help/us/en/article/8508-accept-payment-for-an-invoice) (search summary) |

## 2. Published guidance

| # | Source | What it says that matters here | Link |
|---|---|---|---|
| G1 | **GOV.UK Design System**, file upload | A visible label; specific error messages per case: "The selected file must be a [types]", "must be smaller than [size]", "is empty", "could not be uploaded – try again". Be careful showing previews on shared devices. | [File upload](https://design-system.service.gov.uk/components/file-upload/) |
| G2 | **Ministry of Justice**, upload files pattern | After choosing, **show a preview so people can confirm they picked the right file** ("Is this file correct?"), with a way to choose a different one. | [Upload files](https://design-patterns.service.justice.gov.uk/patterns/upload-files/) |
| G3 | **Joint Commission**, NPSG.01.01.01 | Use **at least two person-specific identifiers** (for example name and date of birth) before care; a room number or location does not count. Written for hospital care, used here only as the principle behind "two identifiers before you attach". | [Two patient identifiers FAQ](https://jointcommission.org/standards/standard-faqs/home-care/national-patient-safety-goals-npsg/000001545) (page blocks automated reading; read through a search summary) |
| G4 | **WCAG 2.2**, 3.3.4 Error Prevention (Legal, Financial, Data) | A submission with financial meaning must be reversible, checked, or confirmed: the person can review and correct before it is final. | [Understanding 3.3.4](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html) |
| G5 | **Nielsen Norman Group**, confirmation dialogs | Keep confirmations for serious, irreversible actions; don't use them for routine ones, or people click through. Name the item and the effect; use action-specific button labels, no default "Yes". | [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/) |
| G6 | **Nielsen Norman Group**, slips | Slips (doing a similar but wrong action) are prevented with constraints and good defaults that keep people on the right path. | [Slips](https://www.nngroup.com/articles/slips/) (search summary) |
| G7 | **Maker-checker / four-eyes** | A transaction needs one person to make it and another to check it; the system should not let someone approve their own entry. | [Maker-checker](https://en.wikipedia.org/wiki/Maker-checker) |
| G8 | **OWASP**, file upload | Allow-list the types a feature needs, check signatures but not only signatures, never trust or keep the original file name (store under a generated ID). | [File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) (read through a search summary) |

## 3. What most of them do

1. **Record first.** Every clinic and booking tool (P1–P4, P9) has staff open the person's record and upload there. The file can only land on that record. Accounting tools that start from the file (P5, P8) need a matching step, and their help pages and forums are full of wrong or missing matches (P5, P6).
2. **A list of what's missing.** When many records wait for a document, the product lists them (Ramp's "Missing items", P7; QuickBooks' "For review", P5) so staff don't hunt for each record.
3. **Upload and review are separate where money or clinical sign-off is involved** (P2, P5, P7). Where they are one step (P9), the product is recording a payment, not checking proof of one.
4. **Little or no preview in clinic tools.** Cliniko and Fresha attach first and preview later. Public-sector guidance (G2) asks for a preview before the file is used, because picking the wrong file is a common slip.
5. **A history that keeps who did what** (P7 keeps the wrong and the right receipt, with timestamps).

## 4. Patterns we take (cited by the options)

| # | Pattern | From | Used by |
|---|---|---|---|
| R1 | Start from the seat, so the screenshot can only go to that seat. | P1, P2, P3, P4, P9 | A, B |
| R2 | A list of seats still waiting for a screenshot, soonest first, one tap to add. | P7 (Missing items), P5 (For review) | B |
| R3 | Show the picture before it is sent, with a way to pick a different one. | G2, G1 | A, B, C |
| R4 | Two identifiers on the screen and on the button: the child's full name and the parent's name, plus the session date and time. | G3 | A, B, C |
| R5 | The upload lands in "To review"; approving stays a separate, named step on another screen. | P2, P5, P7, G7 | A, B, C |
| R6 | One specific error message per case, next to the field. | G1 | A, B, C |
| R7 | No "Are you sure?" dialog: the preview and the named button are the check (the upload is routine and can still be rejected at review). | G4 (checked / confirmed), G5 | A, B, C |
| R8 | Pick the file first, then match it to a record. | P5, P8 | C only |
| R9 | The review screen says who added the screenshot, so the approving step knows it came from staff, not the family. | P7, G7 | A, B, C |
| R10 | No file name shown or kept. | G8, `SKILL.md` §5.27 | A, B, C |

## 5. Avoid

| # | What | Why |
|---|---|---|
| X1 | One "Upload and approve" or "Mark as paid" action (P9). | ADR 0011 rejected staff ticking "paid"; ADR 0046 Decision 3 and cases 15 and 16 require that an upload never confirms a seat. |
| X2 | An inbox of unmatched screenshots stored on the site (P5, P6). | It stores a family's image before anyone knows whose it is, and needs a new table and access rules. Option C keeps the picture in the browser's memory only until it is matched, then sends it once. |
| X3 | Automatic matching by amount or date (P8). | The site stores no amount (§5.24), and a wrong automatic match is the very error we are preventing. |
| X4 | A confirmation dialog on every upload. | G5: routine confirmations are clicked through. The preview and the named button do the job. |
| X5 | Showing the original file name (P1 keeps names it can't change). | §5.27 and G8. We show the picture, its type and size. |
| X6 | Attaching at the appointment level. | Payment belongs to the seat (§5.23). In a shared session (later, §5.30) the appointment has two families. |
