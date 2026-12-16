# My children: research comparison

Read on 2026-12-17, from public help pages only. No account was made, no form was sent, and nothing about the clinic was typed into a search. We take patterns only, never text, pictures or colours (`SKILL.md` §13.13, §13.14).

**How far to trust this:** we did not see these screens signed in. Rows marked *summary only* blocked our reader, so we know them only from a search result's summary.

## What others do

| Product | What the page says | We take | We leave |
|---|---|---|---|
| [MyChart, UR Medicine](https://www.urmc.rochester.edu/news/publications/health-matters/how-to-add-your-child-to-mychart-a-step-by-step-guide-for-parents) | The parent has their own account first, then asks for access to a child. Staff reply, usually within a week. An approved child appears in the account. | Ask, clinic checks, then the child appears. Say plainly that a person checks it. | A long proxy form, and a waiting time the clinic has not given us. |
| MyChart, CentraCare (*summary only*, PDF blocked) | A waiting request is labelled on the card and can be cancelled there. | A status on the child's own card, and Withdraw in the same place. | |
| [NHS App, family and carer access](https://www.nhs.uk/nhs-app/help/profile/family-and-carer-access/) | Pick a person from a list, then act for them under a banner. The surgery can remove access. | Say whose booking it is: "Book for Mika". | Switching the whole app to another person. Too much for one or two children. |
| [NHS, parent access to a child's services](https://www.nhs.uk/nhs-services/gps/gp-services-for-someone-else-proxy-access/parent-and-guardian-proxy-access-for-children) | Proof may be asked for. Access changes as the child gets older. The page does not say how a "no" is told. | Proof stays a clinic matter, outside this form (§16.28). | Asking for documents in the form. |
| [Jane, family members](https://jane.app/guide/family-profiles-managing-family-members-for-patients) | A list of family members in the account, with Add and Remove. | One simple list with one Add button. | Adding with no clinic check. Our rule needs one. |
| [Jane, booking for family](https://jane.app/guide/how-do-family-members-book-appointments-online) | "Who is it for" is asked while booking. | We already ask this in booking. The button on the card can fill it in. | |
| SimplePractice (*summary only*, page blocked) | The practice adds a minor. | Keep "message us" as a way out on every screen. | Making every sibling a phone call. |
| ClassDojo (*summary only*, page blocked) | A parent adds a child by code or by asking the teacher, who approves. | Parents already know "ask, then someone approves" from school apps. | Codes for a brother or sister. |
| [VSee, dependents](https://help.vsee.com/kb/articles/adding-dependents) | A pop-up form for a new family member. | Few fields. | A pop-up. On a small phone with the keyboard open, a page is easier. |
| [SeriousMD baby book (Philippines)](https://seriousmd.com/baby-book/) | A child's record opens in the family's app once the doctor accepts or sends a link. | The clinic decides what links. | |
| [Maxicare FAQ (Philippines)](https://sites.google.com/maxicare.com.ph/maxihealthfaqsite/home) | Only dependents aged 18 and over can be added. The minors' route is not explained. | Say what to do when the form doesn't fit: "message us". | Leaving a parent without an answer. |
| [PhilHealth, dependents](https://www.philhealth.gov.ph/members/informal/dependent.php) | The member declares dependents on a member record. | Filipino parents know the idea of listing dependents. | Documents and long forms. |

KonsultaMD: we found nothing public about adding a child.

## Form and wording guidance

| Source | What we used |
|---|---|
| [GOV.UK date input](https://design-system.service.gov.uk/components/date-input/) | Separate boxes with a number keypad. Don't jump between boxes. Say exactly what is wrong, and mark only the wrong box. We use a month list, so nobody mixes up day and month. |
| [GOV.UK names](https://design-system.service.gov.uk/patterns/names/) | Given name and family name, all letters allowed, no spell check. |
| [NN/g empty states](https://www.nngroup.com/articles/empty-state-interface-design/) | Say what is empty, how it fills, and give the next step. |

## What this means for our page

1. Put the status on the child, not in a separate requests page.
2. Nobody we read explains well what happens after "no". We say it plainly and offer a way to reach the clinic.
3. The form can be very short, because we ask for four things and one optional one.
4. No source described telling a parent about a matching record. Ours must not either: every request gets the same answer (ADR 0023).

## Today's page

There is no "My children" page in the built portal, so there is no real "before" picture. The menu has only Appointments and Book a session. The nearest view is `design/app-shell/screens/01-parent-laptop-appointments.png`.
