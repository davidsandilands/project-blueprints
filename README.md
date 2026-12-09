# Project Blueprints

A working prototype of a simpler way to set up LaunchDarkly projects, built for Moonshots XXIV, LaunchDarkly's hackathon, in December 2026.

**This is a hackathon prototype, not a supported LaunchDarkly product. It is example code and is not meant for production use.**

A platform admin defines a small number of **blueprints**: standard project types, each with its environments, roles and teams. Everyone else creates projects by choosing a blueprint and typing a name. The blueprint decides everything else.

The idea is inspired by release plans: define the standard once, apply it at the moment someone acts, and show whether things still follow it.

## Why

LaunchDarkly gives an account the parts of a well-governed project: environments, custom roles, teams and approvals. Each customer has to work out a standard way of putting them together and apply it to each new project. At a large customer, a platform team does that by hand from a ticket, or maintains Terraform to do it, and delivery teams wait either way. Once a project exists, LaunchDarkly has no screen that says whether it still matches the standard.

This prototype shows a shorter path. It uses the public REST API, and it has been checked against a live account.

## What it looks like

**A platform admin defines the standard.** Each blueprint sets the environments, teams and roles that its projects get.

![The Blueprints screen, with three blueprints: Customer-facing service, Internal tool and Mobile app](docs/blueprints.png)

**Anyone creates a project from it.** They choose a blueprint and type a name. The panel on the right shows what the blueprint sets.

![The create project screen: choose a blueprint, name the project, and see what the blueprint sets up](docs/create-project.jpg)

**The Projects screen shows whether each project still follows its blueprint.** These two are real projects in a LaunchDarkly account.

![The Projects screen, connected to LaunchDarkly, with two projects that follow their blueprints](docs/projects.png)

## More to read

- [What this prototype achieves](docs/what-this-achieves.md): the problem, what the prototype shows, where it stops, and what a product version would need.
- [Demo script](docs/demo-script.md): a script for a recorded demo of under three minutes, with a way to rehearse it.
- [Moonshots XXIV submission](docs/moonshot-submission.md): the launch manifest, the demo sign-up row and a draft debrief.

## Run it

You need Node 22.12 or later.

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5273.

The app starts against a **simulator**, a stand-in account kept in a local file, so nothing you click touches LaunchDarkly. It opens with three starter blueprints and three example projects, one of which has drifted from its blueprint.

## A five-minute tour

1. **Projects.** Three projects, each showing the blueprint it came from and whether it still matches. Payments API is marked Drifted. Expand its row to see the two differences.
2. **Become a developer.** In the sidebar, switch "Viewing as" to Developer. Blueprints disappears from the navigation.
3. **Create a project.** Select Create project, choose a blueprint and type a name. The key fills in from the name. The panel on the right shows everything the blueprint sets, and the list under the form shows each step that will run. For a blueprint that already has projects, the roles say "Already in place", because every project from a blueprint shares them.
4. **Watch it run.** Select Create project under the form. Each step is ticked off as it completes. Afterwards, View as Terraform shows the same project as Terraform.
5. **Cause some drift.** Back on Projects, open the menu at the end of a row and choose Simulate a manual change. The project becomes Drifted and lists what differs.
6. **Change a blueprint.** Switch back to Platform admin, open Blueprints and edit one.
   - Tick another capability on a role and save. The change reaches every project from that blueprint at once, and none of them drifts as a result.
   - Change an environment setting and save. Existing projects now show Drifted, because the app does not alter environments that already exist.

Reset simulator, in the sidebar, puts the example projects back. It keeps your blueprints. To get the starter blueprints back as well, stop the app, delete the `data` folder and start it again.

## How it works

```
 Admin screens ──────┐
                     ├─> Blueprint ─> Planner ─> Engine ─> Backend
 Developer screens ──┘                   │                    │
                                         │                    ├─> Simulator (default)
                                         │                    └─> LaunchDarkly REST API
                                         └─> Terraform export (shown, never run)
```

- **A blueprint is one document.** It lists environments (with their critical, comment, confirmation and approval settings), roles (as plain-language capabilities), teams (and which roles each one holds), tags and a flag key convention.
- **The planner turns a blueprint and a project name into an ordered list of steps.** It is a pure function with no network access: [src/shared/planner.ts](src/shared/planner.ts). Everything else reads this one plan. The engine applies it, the drift check compares live state against it, and the Terraform export prints it.
- **The engine applies the steps through a backend interface.** The interface has ten small methods: [src/server/backend.ts](src/server/backend.ts). The simulator and the LaunchDarkly REST API both implement it. All of the judgement sits above the interface, so the two cannot disagree about what creating a project means.
- **The API token stays on the server.** The browser only ever talks to this app.
- **Terraform is an export.** The app never runs it. It is there to show that a blueprint is a single source of truth that can be expressed either way.

### What a project from a blueprint is made of

| Created | Key | Belongs to | Notes |
| --- | --- | --- | --- |
| Custom role | `bp-<blueprint>-<role>` | The blueprint | One per blueprint role, shared by every project from that blueprint. Grants nothing beyond its policy. |
| Project and its environments | The key the person chose | | Tagged `project-blueprints` and `blueprint-<blueprint>`, plus the blueprint's own tags. |
| Approval settings | | Each environment that requires approvals | Applied after the project exists, because the API does not accept them at creation. |
| Team | `<project>-<team>` | The project | Holds the blueprint's roles, limited to this one project. If the person creating the project gives their email, they join one team, chosen in the blueprint. |

### Decisions worth knowing about

- **Roles are shared and teams are per project.** Each role's policy refers to a role attribute, `projectKey`, in place of a project key, and each team fills in its own project. A blueprint with three roles and fifty projects therefore needs three roles, not one hundred and fifty, and editing a role in the blueprint reaches all fifty projects in one update.
- **Roles follow the critical marking, not environment names.** Policies select environments with `env/*;{critical:true}`, so an environment that a blueprint marks as critical is protected without anyone naming it in a policy.
- **No role can bypass required approvals unless the blueprint says so.** Every role gets an explicit deny unless "Bypass required approvals" is ticked.
- **The link from a project to its blueprint is a tag on the project.** There is no side database of projects. The only state the app keeps for itself is the list of blueprints.
- **Every step is safe to repeat.** A step creates what is missing and leaves alone what is already right. If a run stops halfway, creating the project again carries on from where it stopped.
- **The app never deletes and never takes over.** If the project key is already used by a project that did not come from the same blueprint, or a team key is taken by a team that is set up differently, the app stops and says so.
- **Drift is reported, not corrected.** The Projects screen compares each project with its blueprint and lists the differences. Nothing is changed back. Creating a project again with the same key and blueprint fills in what is missing, such as a deleted team or approvals that were switched off, and leaves every other difference alone.

## Connect it to a real account

Use a sandbox account. In this mode the app creates real projects, custom roles and teams.

1. Copy the example settings.

   ```bash
   cp .env.example .env
   ```

2. In `.env`, set `BLUEPRINTS_BACKEND=launchdarkly` and set `LD_API_TOKEN` to an API access token from the sandbox account. `.env` is ignored by Git.
3. Start the app again. The sidebar shows LaunchDarkly, with the name of the token, under "Connected to".

To go back to the simulator without editing `.env`, start the app with `npm run dev:sim`.

To keep the token in 1Password, put a secret reference in `.env` in place of the token, in quotes, for example `LD_API_TOKEN="op://Vault/Item/Field"`. Then start the app with `npm run dev:op`. 1Password fills the token in when the app starts, so it is never written to a file. This needs the 1Password command-line tool, `op`. If you use more than one 1Password account, also set `OP_ACCOUNT` in `.env` to the sign-in address of the one that holds the item.

The token needs to create projects and teams, create and update custom roles, change approval settings on environments, and look up members by email. The account needs teams, custom roles with role attributes, and approvals. A blueprint that requires approvals cannot finish in an account without them.

In this mode the app:

- creates projects, roles and teams, and switches on approvals in the environments of projects made from a blueprint
- updates the policy of the roles it manages, whose keys start with `bp-`, when a blueprint is saved or a project is created
- lists only projects tagged `project-blueprints`, so existing projects are neither shown nor touched
- never deletes anything

To clean up a sandbox afterwards, delete the projects tagged `project-blueprints`, the teams whose keys start with those project keys, and the roles whose keys start with `bp-`.

**What has been checked against a live account** (once, on app.launchdarkly.com, in December 2026):

- creating a project from the Internal tool blueprint and from the Customer-facing service blueprint, which has a critical environment with approvals
- reading the projects, roles and teams back from LaunchDarkly and comparing them with the blueprint
- creating each project a second time, which changed nothing
- saving a change to a blueprint role, which updated the shared role in LaunchDarkly
- changing an environment setting directly in LaunchDarkly, which the Projects screen reported as drift until it was changed back

Not yet checked there: adding the person who creates a project to a team, and whether each role lets people do exactly what its capabilities say. The role policies in [src/shared/capabilities.ts](src/shared/capabilities.ts) are a starting point and need review before anyone relies on them. The automated tests use a fake API that follows the documented request and response shapes ([tests/launchdarkly.test.ts](tests/launchdarkly.test.ts)).

## What the prototype does not do

- **It does not enforce who can do what.** "Viewing as" is a switch for demos. The app has no sign-in, and anyone who can open it can use every screen. By default it listens only on this machine and turns away requests that arrive through other websites.
- **It does not lock anything in LaunchDarkly.** The blueprint decides everything at creation time, but nothing stops a person with enough access from creating a project the usual way or changing one afterwards. In a product, LaunchDarkly would enforce that. Here, drift reporting stands in for it.
- **It does not bring existing projects in line.** Editing a blueprint updates the shared roles. Changes to environments, teams or tags show up as drift on existing projects.
- **It does not delete.** Deleting a blueprint leaves its projects, roles and teams in place. The projects then show "No blueprint".
- **It keeps blueprints in a file.** They live in `data/blueprints.json`. In a product they would be a LaunchDarkly resource.

## What is in the box

```
src/shared/     The model: blueprint types, planner, capabilities, drift check, Terraform export
src/server/     Express server, the engine, the backend interface, the simulator, the REST API backend
src/client/     React screens, built with LaunchPad (LaunchDarkly's design system)
tests/          Tests for the planner, the engine, the Terraform export, the REST API backend, the settings and the request checks
scripts/        The launcher that lets 1Password fill in the API token
docs/           Notes on what this achieves, the demo script, the Moonshots submission and screenshots
data/           Created at run time: saved blueprints and the simulator's account. Ignored by Git.
```

The starter blueprints are in [src/shared/seed.ts](src/shared/seed.ts).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app with hot reload at http://localhost:5273 |
| `npm run dev:sim` | The same, against the simulator whatever `.env` says |
| `npm run dev:op` | The same, with 1Password filling in the token named in `.env` |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks types |
| `npm run build` | Builds the screens for production into `dist/client` |
| `npm start` | Serves the production build. Run `npm run build` first. |

Settings are read from the environment or from `.env`. [.env.example](.env.example) lists them all.

## License

Apache 2.0. See [LICENSE](LICENSE).
