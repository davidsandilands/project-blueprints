# Demo script

A script for the Moonshots XXIV recording. The rules for the recording: pre-recorded, two to three minutes, about the problem, the idea and what you learned.

The narration below is about 360 words. Spoken at an even pace, with the clicks, it runs for about 2 minutes 50 seconds.

## The story in one sentence

A platform admin sets the standard once, a developer gets a governed project by typing a name, and the Projects screen shows when a project stops matching.

## Before you record

1. Start the app against the sandbox account and approve the 1Password prompt.

   ```bash
   npm run dev:op
   ```

   The sidebar reads "LaunchDarkly" under "Connected to".

2. Open two browser tabs: the app at http://localhost:5273, and LaunchDarkly signed in to the same account.
3. In the app, set "Viewing as" to Platform admin and open Projects.
4. Choose the project name you will type. This script uses "Loyalty". Check that its key is free: open Create project, type the name and look under Key. A red message there means the account already has a project with that key. Reload the page to clear the form.
5. Leave "Your email" empty. Nobody has checked that field against a live account yet.
6. Zoom the browser until the text reads well at video size. 125% works in a window 1440 wide. Hide the bookmarks bar.
7. Rehearse in the simulator first. See [Rehearse without touching anything](#rehearse-without-touching-anything).

The account holds two projects from earlier checks, BP test internal and BP test service. They appear on the Projects screen. Leave them there, or delete them in LaunchDarkly first for a shorter list.

## The script

### 1. The problem (0:00 to 0:25)

**Show:** LaunchDarkly. Open the dialog for creating a project and leave it empty.

> Setting up a LaunchDarkly project the right way takes a dozen decisions: the environments, which one is critical, who approves changes there, the roles, the teams. At a large customer, a platform team writes those decisions on a wiki page. Then they build each project by hand from a ticket, or they maintain Terraform to do it. Delivery teams wait either way.

### 2. An admin sets the standard (0:25 to 0:55)

**Show:** The app. Open Blueprints, then select Edit on Customer-facing service. Scroll past Environments, where Production has Critical and "Changes need approval" ticked. Stop at Roles and open "Show the policy this creates" on one of them.

> Project Blueprints puts that standard inside the product. As a platform admin I define a blueprint once. This one is for customer-facing services. It has three environments, and Production is critical, with changes there needing approval. I build roles by ticking what each one can do, and the app writes the policy for me. Then three teams, one for each role.

### 3. A developer creates a project (0:55 to 1:30)

**Show:** Select Cancel to leave the editor. In the sidebar, switch "Viewing as" to Developer. Blueprints leaves the menu. Open Projects and select Create project. Customer-facing service is already chosen. Type "Loyalty". Point at the "Set by the blueprint" panel, then at the list of steps, where the three roles say "Already in place". Select Create project and wait for "Loyalty is ready".

> Now I am a developer, and Blueprints has gone from my menu. I choose a blueprint and type a name. The panel on the right shows what the blueprint sets, and I cannot change any of it here. The roles are already in place, because projects from this blueprint share them. I select Create project. A few seconds later I have a project that meets the standard, and I raised no ticket.

### 4. It is real (1:30 to 2:00)

**Show:** Select Open in LaunchDarkly. In LaunchDarkly, open the project's environments: Production carries the Critical label. Then open Teams and select "Loyalty: Leads". It holds the role "Customer-facing service: Lead", with `projectKey` set to `loyalty`.

> This is a real project in a real account: three environments, with Production critical and approvals switched on. Here are its teams. Each team holds a role that the blueprint created once, limited to this project by a role attribute. Three roles cover this project and any other from the blueprint, and one edit to the blueprint updates them all.

### 5. Someone changes production by hand (2:00 to 2:25)

**Show:** Still in LaunchDarkly, open the settings for the Production environment. On the Overview tab, clear "Critical environment" and save. Go back to the app, open Projects and reload. Loyalty reads Drifted. Select "1 difference".

> Six months later, someone with admin access takes the critical marking off Production to get a fix out. Back in Project Blueprints, Loyalty shows as drifted, and the reason is in plain words: Production is not marked critical. The prototype reports the difference and changes nothing.

### 6. What I learned (2:25 to 2:50)

**Show:** On the Loyalty row, open the menu at the end and choose View as Terraform. Scroll through it while you talk.

> I learned three things. LaunchDarkly already has the parts: role attributes, critical environments, approvals and teams. It lacks a place for an admin to set the standard. Terraform makes a good export, two hundred lines for this one project, and a poor place for a developer to start. And a prototype can report drift but cannot prevent it. That has to come from LaunchDarkly.

## If you run long

Make these two cuts. Together they save about ten seconds.

- In part 2, drop the last sentence: "Then three teams, one for each role."
- In part 4, end the last sentence after "any other from the blueprint".

## Rehearse without touching anything

This runs the simulator on a second port with its own blueprints and projects. Nothing you click reaches LaunchDarkly, and the blueprints your live projects follow stay as they are.

```bash
PORT=5274 BLUEPRINTS_DATA_DIR=data/rehearsal npm run dev:sim
```

Then open http://localhost:5274.

Two things differ from the live account:

- Part 4 has no LaunchDarkly to open. After "Loyalty is ready", select View as Terraform in its place.
- For part 5, open the menu at the end of the Loyalty row and choose Simulate a manual change. The first change unmarks Production as critical, which gives the same message as the live account.

Blueprints are one shared file, `data/blueprints.json`. Plain `npm run dev:sim` uses it, so a blueprint you edit there changes what your live projects are compared with. The `BLUEPRINTS_DATA_DIR` setting above avoids that.

## If the live account misbehaves

Record the whole thing in the simulator with the two swaps above. For part 4, cut to [the Projects screenshot](projects.png), which shows two real projects in a real account, and keep the narration.

## After you record

1. In LaunchDarkly, mark Production as critical again. Loyalty goes back to Following. Or leave it as it is, to keep one drifted project on show.
2. Add the recording link to the Launch Manifest and to your row on the demo sign-up sheet, then mark the row Ready. [moonshot-submission.md](moonshot-submission.md) has the text for both.
3. To clear out the sandbox account, follow the clean-up note under "Connect it to a real account" in the [README](../README.md).

## Questions you may get

**Does it stop people creating projects the old way?** No. The prototype cannot lock down an account. It shows the standard path and reports drift. Enforcement has to come from LaunchDarkly.

**How do the roles work?** The app creates one custom role for each blueprint role. The policy uses a role attribute, `projectKey`, and each project's teams set it to their own project. Policies pick out critical environments with `env/*;{critical:true}`.

**How does the drift check work?** Each time the Projects screen loads, the app rebuilds the plan from the blueprint, reads the live project, teams and roles, and compares them. It changes nothing.

**Why show Terraform at all?** To show that a blueprint is one source of truth. The same plan can go through the API or print as Terraform. The app never runs Terraform.

**Is it safe to point at an account?** It creates projects, roles and teams, and it updates the roles it manages. It deletes nothing, and it lists only the projects it made. Use a sandbox account.
