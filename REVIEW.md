# Product and behavior review

Reviewed December 6, 2026. This is a fresh look at the Production Run Calculator as a product: what it is for, how each flow works today, where similar plant tools do the job differently, and which behaviors look surprising enough to ask about.

No feature code was changed. Build and CI failures were left alone.

## How this review was done

The app was read from the screens a person actually opens: sign-in, the six bottom tabs, the More menu, Settings, quality, inventory, and the messages those screens show when something fails. Each behavior question below was checked against the current source, not against an old note.

The app was not clicked through in a browser on this machine. This environment has Node 22 and no database, and the project asks for Node 24 plus PostgreSQL. A live plant was not signed into. Anything that depends on a running server, a real workbook, or two phones at once is called out in [What could not be checked](#what-could-not-be-checked).

Comparable products were checked from public pages (shop-floor systems, bakery planners, food-safety tools, and shared-tablet sign-in). Links are in [Sources](#sources).

## What this app is

Production Run Calculator is a floor tool for one pizza plant. It turns a day’s runs — brand, flavor, and case count — into what each station needs while the line is moving: dough batches, sauce, cheese and pepperoni, packaging, and what the warehouse should pull and stage. It also keeps recipes, inventory, a future schedule, quality notes, downtime, and a shared picture so more than one phone or tablet can follow the same day.

The welcome line says it plainly: plan, run, and track the pizza line from dough and sauce through packaging and warehouse.

It is a single web app, including on a phone, with a bottom bar sized for thumbs and a More menu for everything else. It can be installed like an app, cast onto a wall screen, and switched into a large-number Floor Mode. People can keep editing when the network blips; the header then says whether those edits have reached the server.

It is not a full plant system. It does not scan supplier lots into a genealogy record, it does not talk to fillers or sealers, and it does not hold finished cases out of shipping. Those jobs show up below as larger bets, not as missing buttons.

## Who it is for

Access is a set of permissions, not a fixed job title. Managers can create more roles. Seven roles ship with the app:

| Role | What they can do out of the box |
| --- | --- |
| Manager | Everything, including staff, schedule, recipes, inventory, quality, and settings. |
| Operator | The floor screens. No extra permissions. Needs a supervisor PIN to change line setup. |
| Supervisor | Review reported issues, edit production rules, and approve password resets. Treated as a supervisor without entering a PIN. |
| QC operator | Record quality checks and use the model-backed tools. |
| QC manager | Record and manage quality, allergen mappings, reported issues, and the model-backed tools. |
| Inventory | Change inventory records. |
| Warehouse | Same permissions as Operator. The name does not add any powers. |

Anyone signed in sees Run, Dough, Sauce, Front, Pack, and Warehouse. Everything else is in the top-right More menu, and some of those items appear only when the person has the matching permission.

There is a second, separate idea of “supervisor.” On a shared tablet, an operator can tap Operator in the header and type a facility PIN. That unlocks setup editing on that device until they tap it again. A manager never needs the PIN. If the facility PIN is cleared, every signed-in person is treated as a supervisor. The code says that matches the phone app.

A sandbox sign-in copies live factory data into a practice copy. Live data is not changed by sandbox edits. Staff changes and password-reset approvals stay on the live side only.

## Feature inventory

### Getting in

Signed-out visitors see a short welcome and two buttons: Sign in, and Create staff account. They are not pushed straight into the form.

Sign-in is a username and password. A session cookie keeps them in. If the plant day rolls over, they are signed out and the sign-in screen explains that the production day ended. If the app cannot confirm the session, it shows a retry instead of a blank page.

Create account asks for a username, a password of at least 6 characters, and a facility access code. New people land as operators unless a manager invites them into a role.

Invitation is a one-time code a manager copies to the person. They pick a username and password on an accept-invitation page. The button stays off until the code is at least 20 characters long.

Forgot password does not email a link. The person asks for a reset, a manager approves it and reads them a one-time code, and they set a new password. The request step does not reveal whether the username exists.

The sign-in screen also has “Log in as test user (sandbox),” which signs in as the username `test` with the password `test`.

The first time someone signs in, a Get Started overview lists the tabs and the menu. They can take a guided tour that flips through Run, Dough, Sauce, Front, Pack, and Warehouse, then tells them what lives in More.

### The live day: Run

Run is the home screen. The person picks the run (brand and flavor), types the target cases, and presses START RUN. Starting is blocked if pizzas-per-case is missing, and a strict production rule can block the button until its checklist is done. Starting a run that is not the next one in the day’s order asks for a confirmation.

While a run is going they see pace, percent complete, an estimated finish, and drift. They can pause, resume, log a stoppage, and end the stop. Pause and stop show “requested” until the server has accepted them. A line map and a phase strip (filling, draining, paused) appear when the line is set up for them. A glance view puts the same numbers up large.

Line Setup, on the same screen, chooses dough versus crust, die, allergen, and the rule checklist. Those fields stay locked until the person is a supervisor. Allergen changes between runs show a warning. The warning itself does not stop the start button unless a production rule is set to strict.

After a run ends, the screen can show freezer drain and a way to move to the next run.

### Dough, sauce, front, and pack

Dough shows how many batches or crust trays the run needs and when the next batch should start. Before any run starts, a shift-prep timer can count mixing. People can add a batch by hand. If automatic tracking is on, a banner says so and offers a way back to it. A “run to time” control plans the shift against the minutes left.

Sauce shows batches and barrels for the run, stock on hand (up to two barrels), and batches already made. Carryover from an earlier prep can seed the count. If another device is editing the same section, this one locks.

Front shows cheese and applicator batches and a pepperoni supply panel. People correct the count on the line in batch units. When the front of the line has drained, the app can move on to the next run.

Pack shows circles, shippers, cartons, and skids, plus a nudge when packaging speed looks off. It can keep draining the previous run’s freezer tunnel while the next run is already active. Resuming packaging says plainly whether the failure was offline, a conflict, or a permission.

### Warehouse

The Warehouse tab is a prep list, not a finished-goods scoreboard. The heading says “Prepare materials and packaging for production.” Attention items come first: a banner when the live run is in its last couple of skids, freezer surplus to allocate onto upcoming runs, a “pull out of the freezer” list for scheduled runs, and cycle counts that are due. Then it totals ingredient and packaging needs, and a per-run checklist people tick as they stage materials. Staging is a checklist on the day’s record. It does not, by itself, prove the pallet was physically moved.

A read-only production schedule sits at the bottom. People who can manage factory settings get a Manage button. A wall display (`?screen=warehouse`) shows the need totals only, not the checklist, the pulls, or the counts.

### Stoppages and summary

Stoppages, in More, is the whole day’s downtime, across every run, not only the one on screen. Totals call out stops that still need a reason. People can log a stop, end it, or add one that already happened.

Summary is the shift picture: a timeline with a projected finish and breaks, shift notes, totals, and benchmarks. From here someone can print or export CSV, Excel, or a QuickBooks file, including a past day. For a manager, a second menu item, “Manager action queue,” opens this same Summary screen.

### Schedule

People who can manage factory settings open Schedule from More or from Warehouse’s Manage button. They can plan future days, import a spreadsheet, move or swap runs, and set breaks. A warning appears when a scheduled product still needs a recipe. The server refuses to delete today or any past day.

### Alerts, Floor Mode, and wall screens

Alerts & Floor Mode is per person: batch due, 15 minutes left, run complete, warehouse staging, and freezer empty. Web push is per device. Floor Mode is a full-screen board of cases, skids, the next batch, estimated finish, and downtime. If it is turned on, it can open itself after a few quiet minutes and keep the screen awake. A header button can also cast simpler views (including a warehouse totals screen) onto a shared display.

### Inventory

Inventory, in More, lists stock, locations, what is low, expired, or expiring soon, and what should be transferred to the line. Anyone signed in can look. Anyone can record a substitution for the day (“use this instead”) and can use Add stock to receive quantity, lot, and expiration. Changing a count by hand, transferring between locations, adding an item, and editing locations require the inventory permission. Photo counting and a production-sheet photo require the separate “use AI tools” permission.

### Mix plan

Mix Plan picks a make-day and shows how many batches and pounds to pull for each mix, including a waste and startup buffer. “Already made” can be typed in by someone who manages inventory. If no mixes are defined, the empty state tells a manager how to add them and tells everyone else to ask. The plan advises. It does not move stock.

### Setup, recipes, and imports

Setup is the per-run recipe and packaging sheet. Editing it requires the profiles permission. Managers also see Run Insights: pattern suggestions they can accept or dismiss.

Settings holds the master lists: brands, flavors, dies, applicators, weights, allergen mappings, shift times, production rules, freezer-pull rules, cycle-count schedules, cheese recipes, and mix recipes. Inside Settings, each section checks permission even though the Settings menu item itself is visible to everyone.

Imports bring in pizza spec workbooks (and photos), premix sheets, cheese sheets, shipping and recipe guides, and an Excel production schedule. The person reviews the file before it is applied. A history list can reopen a saved review or, when the app still allows it, undo an import. Reopening a premix review jumps to Mix Plan, a spec review jumps to Operations Insights, and other types jump to Summary.

If a re-imported schedule changes the case count of a run that is already going, a dialog asks, run by run, whether to accept the new count or keep the old one. Progress on the run is kept either way.

### Operations Insights

The menu item is available to everyone. Three of its tools do not call a model. They recompute on the server from numbers the app already has:

- a production recap of the day or week
- an anomaly check against recent history
- a suggested run order, which is applied only if someone taps Apply

The screen says the anomaly check and the schedule suggestion are rule-based. The recap does not say that in the same way.

Tools that do call a model — matching names in a spreadsheet, reading a spec photo, identifying an inventory photo — require the “use AI tools” permission, and the photo flows say that a picture is sent. Managers can review and delete saved corrections under Settings → AI Memory.

### Quality

People who can record or manage quality open QC workflows & history. On the current run they can verify labels and date codes, check components, record lots, weights, and brix, review the allergen footprint and what warehouse has staged, record cleaning and a second-person check, and (for a quality manager) sign the run off. Quality managers can also correct or redact history, review shared recipes, and review imports after they were applied.

The screen says recipe changes are saved first and stay available for production. A quality decision does not undo the recipe. Import review says the same about imports: reject does not undo or replay the file. A separate undo, when it still exists, lives in import history.

A daily allergen report and an upcoming-production view sit on this tab. The copy says these notes are advisory and do not change the run’s allergen setting, and that staged items are the warehouse checklist, not a physical confirmation. Photo quality history on this tab is shown only to people who can manage inventory.

### Reported issues and downtime

Anyone can Report an issue. The report includes the screen they were on, the app version, and the browser’s identity string. It is not supposed to include production numbers. Crashes can file themselves, with a shortened stack trace, except on a cast screen.

People who can review incidents see the queue, can assign and filter, and can look at grouped patterns. The heading still says the queue is for managers. Downtime trends, a 14-day chart, are a separate menu item and only appear for people who can manage staff.

### Staff, password, and the sandbox

People who manage staff see the roster, can invite, can change roles, and can set a password directly. People who only approve resets see the approval queue and the one-time code to read aloud. A manager can rotate the facility signup code. The new code is shown once.

Sandbox mode shows a persistent banner. Reset sandbox asks for confirmation, then re-copies live data into the practice copy and reloads. If the copy of live data is stale, the app can refresh it on its own.

There is also an app-update entry, a password change, Get Started, the tour, and Sign out.

## Improvement ideas by feature

Ideas are split into quick wins (copy, empty states, labels, a missing error) and bigger bets (a different way of working). Reasoning sits under each one.

### Live run, stations, and downtime

**Quick wins**

- Ask for a stop reason in the same tap that logs the stop, with a short list (jam, film, ingredient, changeover, break, other). Today a stop can be saved with no reason and cleaned up later on the Stoppages screen. Plants that treat downtime as a floor habit capture the reason while the line is still down, because a 40-second stop never gets written up after the fact ([Redzone on minor stops](https://www.rzsoftware.com/blog/best-production-monitoring-software-for-cpg-manufacturers)).
- Show “why we are late” next to the estimated finish: changeover, stoppage minutes, and pace, in one line. The numbers exist on Run and Summary. Putting them together is what a line screen is for ([Redzone’s line screen](https://www.rzsoftware.com/blog/best-production-monitoring-software-for-cpg-manufacturers), [Tulip’s line performance](https://tulip.co/industries/food-beverage/)).
- When allergen warnings fire, say the recommended order in the same place as the warning (fewest allergens first, same-allergen runs together). FDA guidance treats that sequence as a control, not only a label ([FDA allergen appendix](https://www.fda.gov/media/129670/download)). The app already warns and can block on a strict rule. The gap is making the recommended order obvious before someone taps Start.

**Bigger bets**

- Guide the changeover, not only the math. A short checklist — last labels off, allergen clean, date code matches this run — recorded with who and when, is how frontline systems keep a new flavor from starting dirty ([Tulip changeovers](https://tulip.co/industries/food-beverage/), [SafetyChain pre-op before the first case](https://safetychain.com/blog/11-food-safety-forms-every-food-plant-must-have)). This app has production-rule checklists and a QC cleaning record, but they are separate from the Start button’s story.
- Connect pace to giveaway. Packaging and sauce already track counts. Best-in-class CPG tools put fill or weight drift on the same screen as output so the operator can correct it during the run ([Redzone on giveaway](https://www.rzsoftware.com/blog/best-production-monitoring-software-for-cpg-manufacturers)). A first step is a single “over target” tile, not a new sensor project.

### Dough, sauce, and mix planning

**Quick wins**

- Say, on the dough card, how the batch count was chosen: mixer size, pieces per tray, and the waste allowance. FlexiBake’s baker’s sheet does this so a mixer operator can see why the report asked for another mix ([FlexiBake baker’s sheet](https://support.flexibake.com/knowledge-base/set-up-the-schedule-production-bakers-sheet)). This app already applies a waste and startup buffer on Mix Plan. Naming it on the station card would stop people from “correcting” a number that was already padded.
- If pizzas-per-case is missing, the start button already explains that. Do the same on Mix Plan’s amber warning: one tap that opens the product’s setup, the way Run already does.

**Bigger bets**

- One make sheet for the day. Wholesale bakery tools turn orders into mix quantities and a prep sheet before the shift ([Cybake production](https://cybake.com/bakery-software/production/)). Here the dough tab, Mix Plan, and warehouse pulls are three screens. A single “what to make before the line starts” sheet, still driven by the same math, would match how a prep crew actually works.
- Lock the formula the line is allowed to run. Snack and bakery systems keep a signed recipe version, and a work order cannot start on a version that was replaced ([MiseCentral formula review](https://misecentral.com/industries/snack-bakery-manufacturers)). See the quality section for how this app does the opposite today.

### Warehouse and inventory

**Quick wins**

- Rewrite the empty schedule line so it does not say “Tap Manage” unless Manage is on screen. Tell everyone else “No upcoming days yet. A manager plans these in Schedule.”
- Give the Warehouse role a real job. Today it matches Operator. Either grant it staging, cycle counts, and pulls as an explicit set of permissions, or stop offering the role until it differs. Shared-warehouse apps decide by role which actions exist, instead of showing every control and disabling some of them ([WarePulse on role-scoped screens](https://www.warepulse.ca/mobile-app), [Floormode roles](https://docs.floormode.app/features/settings/team/)).
- On a failed Add stock, say what happened and leave the quantity on screen. The button is available to every signed-in person, which is a reasonable receiving flow, but a failure currently produces no message.

**Bigger bets**

- Cycle counts with a second look. A useful pattern is: anyone can count, and a variance past a threshold waits for a supervisor before stock changes ([Kassly stock counts](https://kasslypos.com/docs/stock-counts)). This app lets operators mark a section counted. That may be right for a checklist. It is a weak control if “mark counted” is treated as the inventory number.
- Stage by lot, first-expiring first, and block a lot that is already promised to another run. Food warehouse tools keep batch, location, and expiry on the pick ([Supply'd bakery warehouse](https://supplyd.co/industries/bakeries/), [MiseCentral staging](https://misecentral.com/industries/snack-bakery-manufacturers)). This app has lots and expiration on receive, and a staging checkbox per run. It does not yet stop two runs from being staged from the same lot or prefer the lot that expires first.
- Let warehouse work offline on purpose. Counts and picks in food distribution apps keep going when the signal drops and sync when it returns ([APFoodz warehouse app](https://apfoodz.com/features/warehouse-app/)). This app already queues many edits. Warehouse’s own actions (cycle count, surplus, schedule refresh) should say the same thing the Run screen says: saved here, not on the server yet.

### Schedule and imports

**Quick wins**

- If deleting a future day is refused, put the day back and say why. Today the list drops the day even when the server answers with an error. The server also refuses to delete today or the past, and the screen does not check that answer.
- If Schedule cannot load, show “Could not load the plan” instead of an empty list. An empty list already means “nothing is scheduled.”
- Hide the Excel schedule import from people who are not allowed to save a schedule, or tell them before they review the file. Review-then-403 is a long way to a no.
- After “case counts changed,” treat the X as “Keep all current,” and if they close it any other way, leave a reminder on Summary until someone chooses. A closed dialog that never comes back is how the floor and the spreadsheet drift apart.
- When someone reopens a saved import review, land them on that review, not on whichever tab happens to host that importer.

**Bigger bets**

- A week board, not a list of dates. Bakery schedulers drag products onto days and can see capacity before the week is locked ([FlexiBake schedule](https://support.flexibake.com/knowledge-base/schedule-production)). This app’s schedule dialog is powerful and dense. A week view with allergen icons and changeover gaps would make the FDA-style sequence visible before the day starts ([FDA scheduling notes](https://www.fda.gov/media/129670/download)).
- Imports should preview “what the floor will see tomorrow” in station language (batches, barrels, cases), not only in spreadsheet rows. The review steps are already careful. The missing translation is the one the operator uses.

### Quality, allergens, and “reject”

**Quick wins**

- Rename the actions so they match the effect. If a quality decision does not change the recipe or undo the file, the button should say “Record a concern” or “Accept for the record,” and the next line should point at the real undo in import history. The explanation exists, in smaller type, after the fact.
- Let quality managers open photo history with their quality permission. Today that block is tied to inventory permission, so a quality manager without inventory access never sees it.
- Show downtime trends to people who review issues, not only to people who manage staff. A supervisor who can read the incident queue cannot open the downtime chart.

**Bigger bets**

- Hold the formula, or hold the cases, until quality releases them. A product hold means the lot does not move on until someone records release, rework, or destroy ([SafetyChain on product hold](https://safetychain.com/glossary/product-hold)). Recipe systems with the same idea refuse to start a run on a formula that is not the signed version ([MiseCentral](https://misecentral.com/industries/snack-bakery-manufacturers)). This app applies the recipe and the import first so production is not blocked, and quality comments afterward. That is a real policy choice — the line never waits — and it is the opposite of a hold. Donald should pick one and have the buttons speak it.
- Make allergen changeover a recorded sequence: what came off, what clean was required, who checked, and whether the next run was allowed to start. Industry checklists treat a verbal clean as an audit gap ([allergen changeover checklist](https://inspectionix.com/industries/food-manufacturing/allergen-changeover-cleaning-verification-checklist-food)). The app already has cleaning records and allergen warnings. They are not one flow tied to Start.

### Sign-in, roles, and the shared tablet

**Quick wins**

- Call a manager “Manager” in the header. The tooltip already says “Manager — full access.” The visible word is “Supervisor,” which is also what an operator sees after a PIN.
- In Get Started and the tour, list the menu the way it really is: separate Stoppages and Summary, separate Setup and Settings, Schedule only if this person can open it, and a sentence on Mix Plan, Alerts, and Floor Mode. Describe Warehouse as prep and staging, which is what the tab does.
- Remove or hide “Log in as test user (sandbox)” on any server that is not a demo. The password is the word `test`, and the button is on the normal sign-in screen.

**Bigger bets**

- One PIN per person, on a shared tablet, and the tablet records who did the count or the start. Kitchen and warehouse tools do this so a shared device does not share a single supervisor password ([Rinvy kiosk](https://rinvy.app/docs/users/kiosk-mode), [Floormode floor devices](https://docs.floormode.app/features/settings/team/), [APFoodz PIN sign-in](https://apfoodz.com/features/warehouse-app/)). This app has personal accounts plus one facility PIN that unlocks setup for whoever is holding the tablet. The personal account is the audit trail only if people sign in as themselves. On a shared floor device they often will not.
- Shape the first screen by job. An operator lands on Run. Warehouse lands on pulls and counts. Quality lands on the open checks. Floormode’s floor role never even sees the desk pages ([Floormode](https://docs.floormode.app/features/settings/team/)). This app gives every job the same six tabs and a long More menu. The menu is where Mix Plan, quality, and the schedule go to hide.

### Sync, failure messages, and Operations Insights

**Quick wins**

- Do not offer Dismiss on a banner that means “other devices cannot see this yet,” or make Dismiss say “Hide this note — the edits are still only on this phone.”
- Keep the wake-up warning on screen until the person taps it, if the warning is that unsaved edits might not have been confirmed. Six seconds is easy to miss when someone is picking the tablet back up.
- On Operations Insights, label the recap the same way as the other two cards: “Calculated from today’s numbers. Nothing is sent to an AI model.” Reserve the AI name for the photo and spreadsheet tools that actually call one.

**Bigger bets**

- Lot genealogy is the traceability step this app does not take. The useful version is small: scan or type the ingredient lot when it is staged or poured, and keep it on the run. That is the record a recall asks for, and it is the first thing frontline food systems add once the math is trusted ([Tulip traceability](https://tulip.co/blog/what-is-food-traceability/), [how a food plant stack records lots as the line runs](https://foodindustryexecutive.com/2025/11/making-sense-of-the-food-manufacturing-technology-stack/)). Receiving already has a lot field. The line does not have to inherit it yet.

## Behavior questions

These are written for Donald. Some may be on purpose. Each one says what a person sees, then where the code does it.

### Saves that look finished when they are not

1. **Is it supposed to remove a scheduled day from the list even when the server refuses to delete it?**
   Confirming a delete drops that day on this device immediately. The request’s answer is never checked. A network failure is ignored. The server also refuses to delete today or any past day, so those can vanish on this screen and still exist for everyone else.
   `artifacts/run-calculator/src/pages/home.tsx` around the `deleteScheduledDay` function, and `artifacts/api-server/src/routes/sync.ts` on `DELETE /sync/:date`.

2. **Is it supposed to open Schedule with a blank list when the plan failed to load?**
   A failed fetch is ignored, so “nothing scheduled” and “could not load” look the same. The same swallow happens when Warehouse taps Manage.
   `home.tsx`, the Schedule menu item and `refreshScheduledDays`.

3. **Is it supposed to say nothing when Reset sandbox fails after the person confirms?**
   The confirm dialog is serious (“this discards all sandbox changes”). If the request fails, the page does not reload and no message appears. The same pattern is on the banner button and in the More menu.
   `home.tsx`, sandbox reset handlers.

4. **Is it supposed to add stock with no message when Add stock fails?**
   Restock is available to everyone, which matches the note under transfers (“you can still record received stock”). The helper that runs the save swallows the error. The comment says the parent screen will show it. The parent does not get the error.
   `artifacts/run-calculator/src/components/InventoryTab.tsx`, `RestockForm` and the `run` helper on the item card.

5. **Is it supposed to look saved when an ingredient rename never reaches the shared catalog?**
   The name changes on this device. The server save failure is ignored. Other devices can keep the old name, which then disagrees with recipes that point at the catalog.
   `home.tsx`, `saveCatalogEntry`.

6. **Is it supposed to bring a merged-away ingredient back on this device if the server still has it deleted?**
   The local list updates immediately, and a failed server delete is ignored. After the next sync the name can disappear again with no explanation.
   `home.tsx`, `clearMergedAwayBoth`.

### Who is allowed to do what

7. **Is it supposed to make every signed-in person a supervisor when the facility PIN is turned off?**
   Clearing the PIN is documented in the code as “no gate,” matching the phone app. On a shared tablet that also means an operator or a warehouse person can edit line setup with no extra step. The header still offers an Operator / Supervisor switch, but the switch is already on.
   `home.tsx`, the `noFacilityPin` / `isSupervisor` block.

8. **Is it supposed to treat the job title “supervisor” as a permanent unlock, separate from the PIN?**
   Someone whose role is named supervisor never types the PIN. Someone else, even with similar duties, must type it (and must be online to do so). A wrong or offline PIN says the server is unavailable. There is no offline unlock.
   `home.tsx` (`isSupervisor`) and `artifacts/run-calculator/src/supervisorPinApi.ts`.

9. **Is the Warehouse role supposed to be identical to Operator?**
   The seeded warehouse role has no permissions of its own. Warehouse staff can open the Warehouse tab, mark cycle counts, receive stock, and record substitutions, because those actions are not limited to the inventory permission. They cannot transfer, adjust, or manage freezer rules unless someone adds those permissions by hand.
   `artifacts/api-server/src/lib/roles.ts` role seeds, and the inventory tab’s substitution and restock sections.

10. **Is the header supposed to label a manager as “Supervisor”?**
    Managers skip the PIN and the tooltip says “Manager — full access,” but the word on the button is “Supervisor,” the same word an operator sees after unlocking.
    `home.tsx`, the role button in the header.

11. **Is someone with only “edit production rules” supposed to be locked out of recipe setup?**
    That permission opens Production Rules inside Settings. The setup editors stay locked unless the person is also in supervisor mode (manager, supervisor role, PIN, or no PIN at all).
    `home.tsx` (`canEditRules`) and `artifacts/run-calculator/src/components/SetupRecipesRoleGate.tsx`.

12. **Is Gold Lab retention supposed to depend on the role being named exactly “manager” or “qc-manager”?**
    A custom role with the same permissions but a different name does not qualify. Most other gates in the app use permissions, not the name.
    `artifacts/run-calculator/src/roleSurfaceAccess.ts`, `canReviewGoldRetention`.

13. **Is the test-user button supposed to be on the normal sign-in screen?**
    “Log in as test user (sandbox)” always shows, and it submits the username `test` with the password `test`. The code calls this a non-production demo shortcut.
    `artifacts/run-calculator/src/pages/auth.tsx` and `AuthContext.tsx` (`signInAsTest`).

### Words that describe a different screen

14. **Is Get Started supposed to describe Warehouse as finished pizzas, cases, and pallets?**
    The Warehouse tab’s own heading says it is where people prepare materials and packaging. Pulls, counts, and staging are the content. Finished-goods totals are not the page.
    `artifacts/run-calculator/src/components/GetStartedDialog.tsx` and `WarehouseTabContent.tsx`.

15. **Is the tour supposed to tell every person to open Schedule, Stoppages & Summary, and Setup & Settings?**
    Schedule appears only for people who manage factory settings. Stoppages and Summary are two menu items. Setup and Settings are two menu items. The tour also leaves out Mix Plan, quality, alerts, and Floor Mode. Get Started adds “Reported issues” only for managers, while the menu shows it to anyone who can review incidents.
    `GuidedTour.tsx`, `GetStartedDialog.tsx`, and the More menu in `home.tsx`.

16. **Is an empty warehouse schedule supposed to say “Tap Manage” when that button is hidden?**
    People who cannot edit the schedule see the sentence and no Manage button.
    `WarehouseTabContent.tsx`, the production schedule card.

17. **Are “Summary” and “Manager action queue” supposed to open the same screen?**
    Both menu items switch to the Summary tab. A manager can reasonably think the queue is a separate list.
    `home.tsx`, the More menu.

18. **Is the incidents page supposed to say it is for managers only?**
    The gate is “can review incidents,” which the seeded supervisor role has. A supervisor is not a manager under the staff permission.
    `artifacts/run-calculator/src/components/IncidentsTab.tsx`, and the downtime menu item in `home.tsx`, which does require the staff permission.

19. **Is Operations Insights supposed to sound like AI for tools that never call a model?**
    The recap, the anomaly check, and the suggested run order are fixed calculations, and they do not require the AI permission. Photo and spreadsheet matching do call a model and do require it. Only some of the cards say “deterministic.”
    `artifacts/run-calculator/src/components/OperationsInsights.tsx` and the operations-insights routes in `artifacts/api-server/src/routes/ai.ts`.

### Quality decisions that do not change the line

20. **Is quality “reject” supposed to leave the new recipe in production?**
    Shared recipe changes are saved first. The review screen says a decision does not undo a recipe. A toast after apply says a rejection does not undo the changes. The line can run the rejected formula until someone edits it back by hand.
    `artifacts/run-calculator/src/components/QcRecipeReview.tsx` and the recipe-review toast in `artifacts/run-calculator/src/App.tsx`.

21. **Is quality “reject” supposed to leave an applied import in place?**
    The import review says quality review never undoes or replays an import. The real undo, when one still exists, is a different control in import history. “Reject” reads like “take it back.”
    `artifacts/run-calculator/src/components/QcImportReview.tsx`.

22. **Is photo history on the quality tab supposed to require inventory permission rather than quality permission?**
    A person can record quality checks and still not see that history. Someone who manages inventory can.
    `home.tsx`, where the quality surface is given `canViewPhotos={canManageInventory}`.

### Easy-to-miss choices

23. **Is closing “Case counts changed” with the X supposed to throw the choice away?**
    Accept and Keep are per run, and Apply saves them. The X and the overlay close the dialog without applying and without keeping a reminder. The offer comes back only if a later import finds the same conflict. The prompt is also built for today, not for the other days in a multi-day file.
    `home.tsx`, the case-counts dialog, and `artifacts/run-calculator/src/pages/homeDeferredActions.tsx`.

24. **Is a workbook review supposed to live only in this browser tab’s memory?**
    The mixed import queue says files are dropped on reload or sign-out. That is honest, and it is also easy to lose a long review by refreshing.
    `artifacts/run-calculator/src/components/MixedImportReviewQueue.tsx`.

25. **Is reopening a saved import supposed to switch to Mix Plan, Operations Insights, or Summary depending on the file type?**
    The review the person asked for is not a tab they chose. Premix opens Mix Plan, spec opens Operations Insights, and the rest open Summary.
    `home.tsx`, import history `onReopen`.

26. **Is the red sync banner’s Dismiss supposed to hide the written error while “not on the server yet” can remain?**
    Dismiss clears the text error only. The banner can stay for the unsent edits, or the text can vanish while the failure is unchanged. There is a separate Retry.
    `home.tsx`, the sync failure banner.

27. **Is the message after waking the tablet supposed to disappear on its own after six seconds?**
    One outcome tells the person the latest snapshot arrived and that unsaved edits are not confirmed, then hides itself.
    `home.tsx` (the notice text) and `artifacts/run-calculator/src/hooks/useHomeSyncCoordination.ts` (the six-second timer).

### Numbers the warehouse can miss

28. **Is a bought-as-is sauce with no batch count supposed to be left off the warehouse pull list?**
    If the sauce has recipe rows, warehouse sees ingredient pounds. If it is a named sauce with batch math but no rows, warehouse sees batches. If it has no rows and no batch count, warehouse sees nothing, while other screens can still show sauce pounds.
    `home.tsx`, the warehouse branch of the sauce-need calculation.

29. **Is confirming freezer surplus on the Warehouse tab supposed to do nothing?**
    The panel’s confirm handler on that tab is empty. Allocating surplus onto a run and adjusting finished-case stock still call real saves. Packaging may not behave the same way. Worth confirming the warehouse button is meant to be a no-op.
    `WarehouseTabContent.tsx`, `FreezerSurplusPanel` `onConfirm`.

30. **Are substitutions and “mark counted” supposed to be available to every signed-in person, while transfers and adjustments are not?**
    The split is visible in the screen: substitutions have no permission check, cycle-count marking is allowed for operators, and transfer or adjustment controls say an inventory manager is required. It is consistent in code and easy to misunderstand on the floor.
    `InventoryTab.tsx` and `WarehouseTabContent.tsx`.

## Top 5 recommendations

1. **Make a save mean the server agreed.** Deleting a schedule day, receiving stock, renaming an ingredient, and resetting the sandbox can all look finished when the server said no or never answered. On a shared line, that is how two tablets disagree about what today is. Fix the silent failures before adding features. The schedule delete is the sharpest case, because the server already refuses to delete today or the past and the screen removes the day anyway.

2. **Make the job title match the powers, and stop sharing one supervisor PIN.** The Warehouse role adds nothing. “Supervisor” means three different things (a role, a PIN, and the word on a manager’s badge). Clearing the PIN makes everyone a supervisor. Shared-tablet tools in kitchens and warehouses give each person a PIN and record who did the work. Do the small labeling fixes now (manager says Manager, warehouse empty state does not point at a hidden button). Then decide whether the facility PIN stays as a break-glass switch or becomes per person.

3. **Rewrite the first-day explanation so it matches the product.** Get Started and the tour teach the wrong Warehouse, promise a Schedule button many people never see, and merge menu items that are actually separate. New floor staff will trust that tour once. It should list the six tabs in their real words and only mention menu items this person can open.

4. **Decide what Reject means, and say it on the button.** Quality can reject a recipe or an import without taking it off the line. The screens do disclose that, in secondary text. Food-safety tools treat a failed check as a hold: the lot or the formula does not move until someone releases it. If the plant wants production to keep the new formula no matter what quality says, rename the action so nobody thinks Reject put the old one back. If the plant wants a hold, that is the one larger quality bet worth scheduling.

5. **Put each job’s next action on one screen.** Operators, warehouse, and quality share one bottom bar and a long More menu, and two manager items open the same Summary. The math is already the valuable part (batches, barrels, pulls, allergen warnings, stoppages). The gain is arranging it the way the shift runs: a make sheet before start, a reason when the line stops, a warehouse list that includes every sauce the line will actually use, and an allergen order someone can see before they tap Start. Lot-at-the-line can wait until those four are trusted.

## What could not be checked

- **No live click-through.** Node on this machine is 22, the app requires Node 24, and PostgreSQL is not installed here. Screens were traced from the components and the server routes, not exercised as a signed-in user. Timing, focus, and phone layout were not rechecked in a browser for this review.
- **No second device.** Sync banners, “another device is editing this,” and daily rollover sign-out were read from the code. They were not watched between two browsers.
- **No real workbook.** Spec, cheese, premix, and schedule import behavior was read from the review dialogs and the commit path. Private customer workbooks are not in this archive and were not opened.
- **No production deployment.** Sandbox copy, the test-user account, push notifications, and the cast display depend on server configuration. The sign-in button for `test` / `test` is in the client regardless.
- **Build and CI were not touched**, including existing failures another person is already working on.
- **Web research is public marketing and docs**, not a hands-on trial of Tulip, Redzone, SafetyChain, FlexiBake, Cybake, or the shared-tablet products. Their pages support the comparisons above. They are not proof those products would fit this plant.

## Sources

- [Tulip for food and beverage](https://tulip.co/industries/food-beverage/) — guided batching, changeover checklists, downtime, in-process checks.
- [What is food traceability](https://tulip.co/blog/what-is-food-traceability/) — lot codes at receiving, processing, and shipping.
- [Making sense of the food manufacturing technology stack](https://foodindustryexecutive.com/2025/11/making-sense-of-the-food-manufacturing-technology-stack/) — plans down, lots and holds back up.
- [Best production monitoring software for CPG](https://www.rzsoftware.com/blog/best-production-monitoring-software-for-cpg-manufacturers) — stop reasons at the line, changeovers, giveaway.
- [FDA appendix on allergen cross-contact](https://www.fda.gov/media/129670/download) — fewest allergens first, cluster like runs, add allergens late.
- [SafetyChain: product hold](https://safetychain.com/glossary/product-hold) — quarantine until release, rework, or destroy.
- [SafetyChain: food safety forms](https://safetychain.com/blog/11-food-safety-forms-every-food-plant-must-have) — pre-op results visible before the first case.
- [Allergen changeover checklist](https://inspectionix.com/industries/food-manufacturing/allergen-changeover-cleaning-verification-checklist-food) — documented clean and a pass before release.
- [FlexiBake baker’s sheet](https://support.flexibake.com/knowledge-base/set-up-the-schedule-production-bakers-sheet) — mixer runs, trays, waste.
- [FlexiBake schedule production](https://support.flexibake.com/knowledge-base/schedule-production) — scheduling onto future days.
- [Cybake production](https://cybake.com/bakery-software/production/) — orders into mix quantities and prep sheets.
- [MiseCentral snack and bakery](https://misecentral.com/industries/snack-bakery-manufacturers) — signed formula before the run, lot staging.
- [Supply'd for bakeries](https://supplyd.co/industries/bakeries/) — batch, location, and expiry through the warehouse.
- [Rinvy kiosk mode](https://rinvy.app/docs/users/kiosk-mode) — a shared tablet, a PIN per person.
- [Floormode team, roles, and floor devices](https://docs.floormode.app/features/settings/team/) — role decides the pages, PIN on a shared scanner.
- [Kassly stock counts](https://kasslypos.com/docs/stock-counts) — count offline, manager PIN when the variance is large.
- [APFoodz warehouse app](https://apfoodz.com/features/warehouse-app/) — PIN sign-in and offline counts.
- [WarePulse mobile](https://www.warepulse.ca/mobile-app) — role-scoped warehouse actions. Their mobile app is described as not available yet. The roles point is the useful part.
