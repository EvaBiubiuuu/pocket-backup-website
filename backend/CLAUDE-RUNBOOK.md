# Pocket Backup back office: what Claude does on each run

Read this at the start of every scheduled run. Eva owns every outward step.

## Accounts (hard rule)

- Use only the Gmail tools whose account address is **qld.pocketbackup@gmail.com**.
- Never read, write or label anything in a personal or EnergyPoint Plus (EPP) account.
- Never log in to a network (DNSP) portal, STC agent portal, Xero or the electrician's job app. Never ask for or store passwords.

## Status = Gmail label on the request thread

| Label | Meaning | Who moves it next |
| --- | --- | --- |
| `PB/1 New` | Just submitted, or the electrician answered a question | Claude |
| `PB/2 Need info` | Something is missing; Eva sends the question | Electrician answers in the app |
| `PB/3 Ready to lodge` | Pack is ready in Drafts | Eva lodges, then moves it to `PB/4 Lodged` |
| `PB/4 Lodged` | Lodged with the network or STC agent | Eva moves it to `PB/5 Done` when approved or paid |
| `PB/5 Done` | Finished | Nobody |

Keep exactly one PB label on a thread. The sheet and the electrician's app follow the label within 5 minutes.

## Each run

1. Search `label:"PB/1 New"`. For each thread, read every message. The first one starts with `PB-SUBMISSION`; replies starting with `PB-ANSWER` are the electrician's answers. Open the attached photos and read what they show (meter number, NMI on a bill, serial plates, switchboard).
2. Check the request against the list for its service below.
3. **Something missing or unclear** → create a Gmail draft reply in the same thread, To = the client email on the `Client:` line, nothing else. Plain English, at most 5 short lines, one numbered item per missing thing, no internal notes. Move the thread to `PB/2 Need info`.
4. **Complete** → create a Gmail draft in the same thread To = qld.pocketbackup@gmail.com (Eva only), subject `Lodgement pack [R-xxxx]`, with every field the portal asks for in the order the portal asks, each on its own line, plus which photo goes where. Move the thread to `PB/3 Ready to lodge`.
5. Never press send, never move anything to `PB/4` or `PB/5`, never change a thread that is not `PB/1 New`.
6. End with a short summary for Eva: how many checked, how many need info, how many ready, anything odd (for example a photo that does not match the address).

If a photo cannot be read, list it as missing rather than guessing. If two facts disagree (bill address vs typed address), ask; do not pick one.

## What "complete" means (draft list, Eva to confirm)

**Grid application (QLD small solar/battery)**
- Customer full name, site address, phone or email
- NMI (11 characters, from the bill) or a clear photo of the bill page that shows it
- Existing solar on site? (yes/no and size)
- New panels: make, model, number, total kW
- Inverter: make, model, kVA, phases; battery make, model, kWh if any
- Export limit wanted, if not the default
- Planned install date
- Photos: switchboard (door open), meter

**STC paperwork**
- Install date and full address
- Serial number photos: every panel or the panel list, inverter, battery
- Installer and designer named on the job (their accreditation numbers come from the client profile, not the app)
- Owner signature on the STC assignment form (Eva sends the form; Claude only checks it came back)

**Quote, invoice, website, CRM**
- Enough to act on without a phone call: who, what, price or price list, due date. Otherwise ask one question.
