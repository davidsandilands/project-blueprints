# Moonshots XXIV submission

Text to paste into Confluence for Moonshots XXIV ("Boldly Go", 7 to 11 December 2026). The pages named below are in the Technology space. Search Confluence for the page title to find each one.

## What to do, in order

| # | What | Where | When |
| --- | --- | --- | --- |
| 1 | Publish the Launch Manifest | "Moonshots XXIV Launch Manifests", with the "Write a one-pager manifest" button | Now |
| 2 | Record the demo | [demo-script.md](demo-script.md) | Before the deadline |
| 3 | Sign up for a demo slot and add the recording link | "Boldly Go - Demo Sign Up Sheet" | Thursday 10 December, 5:00pm PT |
| 4 | Write the debrief | "Moonshots XXIV Debriefs": add a child page and copy the template | After Demo Day, Friday 11 December, 9:00am PT |

Two things to know about the manifest page:

- Leave it under the Launch Manifests page and keep its `moonshots` label. The projects table on that page lists manifests by that parent and that label.
- Other teams title theirs "Moonshots XXIV: " followed by the project name.

Questions go to #moonshots-xxiv in Slack.

## 1. Launch Manifest

**Page title:** Moonshots XXIV: Project Blueprints

### The details table

| Field | Text |
| --- | --- |
| Team Name / Title | Project Blueprints |
| Summary | LaunchDarkly gives customers the parts of a well-governed project and leaves each of them to work out the standard. Project Blueprints lets a platform admin define that standard once, as a blueprint of environments, roles and teams. Anyone else creates a project by choosing a blueprint and typing a name, and a Projects screen shows whether each project still follows its blueprint. It is a working prototype, checked against a live account. |
| Participants | David Sandilands (as an @ mention) |
| Needed | A product or engineering view on two questions: where a blueprint would live in LaunchDarkly, and how an account could limit project creation to blueprints. A review of the starter role policies from someone who knows custom roles. Onboarding stories from SAs, TAMs and PS to test the blueprint model against. |
| Mission Debrief | Add the link after Demo Day |
| Demo Link | Add the recording link by Thursday 10 December |
| Project Status | Built. Recording the demo. |

### Problem

LaunchDarkly gives an account strong building blocks: projects, environments, custom roles, teams and approvals. Each customer has to work out a standard way of putting them together, apply it to each new project, and notice when a project stops matching it.

At a large customer that work lands on a platform team. A new project takes a dozen decisions: the environments, which one is critical, who approves changes there, the roles, the teams. The platform team makes them by hand for each request, or maintains Terraform to make them.

### Scenario #1

**A new team wants a project**

A delivery team at a bank wants to start using flags. They raise a ticket. Someone on the platform team opens the wiki page and builds the project by hand: three environments, the critical marking, approvals in production, three roles, three teams. The delivery team waits days, and the project comes out a little different from the last one.

### Scenario #2

**The platform team automates it**

To stop building projects by hand, the platform team writes Terraform. They now own provider versions, state, modules and upgrades, and a delivery team opens a pull request to get a project. The automation is larger than the standard it expresses, and delivery teams still wait for someone else.

### Scenario #3

**Someone changes production by hand**

Six months later, someone with admin access turns off approvals in production to get a fix out. The project no longer matches the standard. LaunchDarkly has no screen that says so, and the platform team finds out in an audit.

### Proposal

Add **blueprints** to LaunchDarkly. A platform admin defines a blueprint once: the environments and their safeguards, the roles and the teams. Everyone else creates a project by choosing a blueprint and typing a name, and LaunchDarkly shows whether each project still follows its blueprint.

I built a working prototype with two sides.

1. **Blueprints, for platform admins.** A blueprint lists its environments, with the critical marking and the comment, confirmation and approval settings for each one. It lists roles, which the admin builds by ticking capabilities such as "Request flag changes in critical environments". It lists teams and the roles each team holds.
2. **Create project and Projects, for everyone.** A developer chooses a blueprint and types a name. The screen shows what the blueprint sets and each step that will run. The Projects screen then marks each project Following or Drifted, and lists the differences in plain words.

**How it works**

- The app creates each blueprint role once and scopes it with a role attribute. Three roles serve any number of projects, and one edit to a blueprint role reaches all of them.
- Role policies select environments by the critical marking, so marking an environment critical in a blueprint protects it.
- Each step is safe to repeat. The app deletes nothing and refuses to take over a project it did not create.
- The same plan prints as Terraform. The app shows it as an export and does not run it.
- The app runs against a simulator by default, and against the LaunchDarkly REST API when it has a token.

**What I checked against a live account**

- Creating projects from two blueprints, one of them with a critical environment and approvals.
- Reading the projects, roles and teams back through the API and comparing them with the blueprints.
- Creating each project a second time, which changed nothing.
- Editing a blueprint role, which updated the shared role in LaunchDarkly.
- Changing an environment setting in LaunchDarkly, which the Projects screen reported as drift.

**What it does not do**

It does not lock anything down. A person with enough access can still create a project the usual way, or change one afterwards. The prototype reports drift. Enforcement has to come from LaunchDarkly.

**By Demo Day**

The prototype, which is built. A recorded demo of two to three minutes. The write-up and code at https://github.com/davidsandilands/project-blueprints, which is a private repository, so ask me for access.

**Next steps / where help is needed**

- [ ] Decide where a blueprint would live in LaunchDarkly: an account resource with an API and audit log entries.
- [ ] Work out how an account limits project creation to blueprints. This is the "lock down everything else" half of the idea.
- [ ] Review the starter role policies with someone who knows custom roles.
- [ ] Decide what happens to existing projects when a blueprint changes: follow at once, wait for someone to apply the change, or stay on their version.
- [ ] Test the blueprint model against onboarding stories from SAs, TAMs and PS.
- [ ] Map blueprint teams to identity provider groups.

### Screenshots to attach

- [blueprints.png](blueprints.png): the Blueprints screen, for "Blueprints, for platform admins".
- [create-project.jpg](create-project.jpg): the Create project screen.
- [projects.png](projects.png): the Projects screen, connected to a real account.

## 2. Demo sign-up row

Sign up under one category. This project fits **Strange New Worlds: Customer Impact**, which the sheet describes as features, experiences and integrations that make LaunchDarkly better for customers.

| Project / Team Name | Demo-er(s) | Launch Manifest | Demo Length | Recording Link | Ready? |
| --- | --- | --- | --- | --- | --- |
| Project Blueprints | David Sandilands | Link to the manifest page | 2:50 | Link to the recording | Tick once the recording is shared |

The sheet's rules for the recording: pre-recorded, about two to three minutes, on the problem, the idea and what you learned.

## 3. Dilithium Award cost log (optional)

The Dilithium Award runs across the categories. To opt in, add a short cost log to the manifest, the demo or the debrief. It has three lines.

- **Tools and models used:** Claude Code in the desktop app, on Claude Fable 5.2, for the design, the code, the tests and the write-ups. Glean, to find the Moonshots templates. *Add whether either was new to you.*
- **Total cost:** *Add the figure in USD. The AI Token Spend guide in Confluence lists where to find it for each tool.*
- **Quality check:** *Same, worse or better than your usual model, with one line on why.*

## 4. Debrief draft

For after Demo Day. The headings are the ones in the debrief template. The text in italics is yours to fill in.

### Project name & crew

Project Blueprints. David Sandilands. Strange New Worlds: Customer Impact.

### Mission objective

Large customers have to work out their own standard for LaunchDarkly projects, apply it to each new project by hand or with Terraform, and find out for themselves when a project stops matching it. I wanted to show a simpler path for the platform teams who own that standard and the delivery teams who wait on them.

### What we built

A working prototype of blueprints. A platform admin defines a blueprint of environments, roles and teams. A developer creates a project by choosing a blueprint and typing a name. A Projects screen shows whether each project still follows its blueprint and lists the differences. The prototype runs against a simulator or a real account through the REST API, and prints any project as Terraform.

- Launch Manifest: *link*
- Demo recording: *link*
- Code: https://github.com/davidsandilands/project-blueprints

### What we learned

- LaunchDarkly already has the parts. Role attributes let one role serve many projects, and policies can select environments by the critical marking. The prototype needed no private API.
- The standard is small. A blueprint with three environments, three roles and three teams is under 50 lines.
- Terraform works better as an export than as the way in. One project from the Customer-facing service blueprint prints as about 200 lines of Terraform. The developer who asked for it typed one word.
- The API does not accept approval settings when it creates a project, so the app applies them in a second step.
- The gap is enforcement. A prototype outside the product can report drift and cannot prevent it.
- On AI tools: Claude Code wrote the prototype, its tests and the write-ups in two days, and ran the checks against a live account. *Add your own view of what helped and what got in the way.*

### Next destination

Worth taking further as a product idea. It needs a home for blueprints in LaunchDarkly, a way to limit project creation to blueprints, and a decision on how blueprint changes reach existing projects. The people to talk to are the teams who own projects, environments, custom roles and teams. *Add names.*
