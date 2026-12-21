# UI plan: a dashboard that works like Vercel's

## Goal

Levi's dashboard gets the structure, calm look and speed of Vercel's current one, for the things Levi really does.

Vercel replaced its row of tabs with a sidebar in early 2026. The same links are used for the whole team and for one
project, and phones get a bar at the bottom. This plan follows that version.

## What we take over, and what not

| Take over | Keep Levi's own | Leave out |
|---|---|---|
| Sidebar, project switcher, search with Ctrl+K | Name, logo, copper dot | Vercel's logo, name and icons |
| Black, white and grey with thin borders | The wording, which is already plain | Its component package: its terms are not verified |
| Geist font (Open Font License, so free to use) | Colours for states, checked for contrast | Menu items for things Levi does not have, such as Firewall or Analytics |
| Project cards, production card, quiet tables | All addresses that exist today | A screenshot of each site: it needs a browser on the server, which costs several hundred MB |

## Where we start

The dashboard is about 2,400 lines in 40 files. Colours are already tokens with a light and a dark value, so a new look
does not mean rewriting every page. What is missing:

- There is no shared navigation, so going from one project's logs to another's takes three clicks over the start page.
- A project's page is a list of deployments. It does not say at a glance whether the app is fine.
- Actions are always visible buttons. In a long list, "Roll back" and "Redeploy" repeat on every line.
- Variables are inside Settings, and there is no search anywhere except in logs.

## Structure

| All projects | One project | Shows |
|---|---|---|
| `/` | `/projects/[slug]` | Projects, or the overview of one |
| `/deployments` (new) | `/projects/[slug]/deployments` (new) | Every deployment, with filters |
| `/logs` (new) | `/projects/[slug]/logs` | App logs |
| | `/projects/[slug]/metrics` | Graphs |
| | `/projects/[slug]/variables` (new) | Environment variables |
| `/settings` (new) | `/projects/[slug]/settings` | Settings. `/github` moves here and keeps working |

`/projects/[slug]/deployments/[id]` stays as it is, because GitHub links to it.

## Look

- **Colour:** white or black page, thin grey borders, hardly any shadows. The main button is black on white, or white on
  black. Blue is only for links and focus. Green, amber and red only mean a state, always next to a word.
- **Type:** Geist Sans, and Geist Mono for commits and logs. Served by Levi itself, as one variable file each.
- **Size:** 14 px text, 32 px controls, 6 to 8 px corners. Tables have thin lines and no stripes.
- **Theme:** system, light or dark, chosen in the account menu.
- **Motion:** short fades only, and none for people who turned motion off.

## Build order

Each step can go live on its own.

**1. Base.** New tokens, Geist, theme choice, and a small set of parts: button, badge, menu, dialog, tooltip, table, tabs,
empty state, loading state, message. Menus and dialogs use the browser's own `popover` and `<dialog>`, so there is no new
library.
*Done when:* every page has the new look without any page being rebuilt.

**2. Frame.** Sidebar that can be collapsed, project switcher, page path at the top, account menu, bar at the bottom on
phones.
*Done when:* every page is at most two clicks away, also with the keyboard only.

**3. Projects.** Cards with state, address, last commit and time. Search, sorting, and a list view.
*Done when:* a project in a list of 30 is found in a few seconds.

**4. Project overview and deployments.** The production card, four figures from Metrics, and the last five deployments. The
full list moves to its own page, with filters for branch, state, and production or preview. Actions go into a menu on each
line.
*Done when:* one look answers "is it fine, and what changed last?".

**5. One deployment.** Steps with their times: fetched, installed, built, started, live. The build log gets search, copy,
download and marked errors, and opens at the first error of a failed build.
*Done when:* the reason for a failed build is visible without scrolling.

**6. Logs and metrics.** A bar chart of lines over time above the logs, where dragging selects a time. Metrics keep their
graphs in the new look.
*Done when:* an error from yesterday is found without typing a date.

**7. Variables and settings.** Variables get their own page, with search and a dialog to add or replace. Settings get
sections: General, Build, Git, Delete.

**8. New project.** Repositories as a list with an Import button and search, then one page with what Levi recognised.

**9. Search with Ctrl+K.** Go to any project or page, deploy, or open an app.

## What changes in the backend

Little: one query for deployments of all projects with filters, the same for logs, and a count of log lines over time. The
steps of a deployment need their times stored, which is one small migration. The worker, the proxy and your apps are not
touched.

## Checks

- The 59 end-to-end tests keep passing. Buttons and headings keep their names, so most tests stay as they are; those that
  look for the deployment list on the project page change in step 4.
- New tests: keyboard only, phone width, both themes, and an automatic accessibility check of every page.
- Limits: a page sends at most 150 KB of script, and the dashboard stays below 100 MB of memory on the server.
- Each step is tried on this PC, then shown to you in screenshots, before it goes to the server.

## Risks

| Risk | Answer |
|---|---|
| It looks like Vercel's own product | Levi keeps its name, mark and wording |
| Too much at once | Every step is useful alone; you can stop after any of them |
| Rarely used buttons get lost in menus | Roll back stays a visible button on the overview |

## Suggested first round

**Built.** Steps 1, 2 and 4. They bring most of the change you will see every day. The others can follow in any order.
