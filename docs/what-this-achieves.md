# What this prototype achieves

These notes go with the code. They cover the problem, the idea, what the prototype shows, where it stops, and what a product version would need.

## The problem

LaunchDarkly gives an account strong building blocks: projects, environments, custom roles, teams and approvals. Each customer has to work out a standard way of putting them together, apply it to each new project, and notice when a project stops matching it.

In a large organisation that work lands on a platform team. They decide which environments a project has, which one is critical, who approves changes there, and which roles and teams go with it. They write the answer on a wiki page. Then they choose one of two ways to apply it.

- **By hand, from a ticket.** A delivery team waits days for a few minutes of work, and each project comes out a little different from the last.
- **With Terraform.** The platform team now owns provider versions, state, modules and upgrades, and a delivery team opens a pull request to get a project. The automation grows larger than the standard it expresses.

Neither way covers what happens next. Someone with enough access turns off approvals in production to get a fix out. The project no longer matches the standard, and LaunchDarkly has no screen that says so.

A large organisation wants fewer decisions to make again and again. It wants the platform team to set the standard once, and delivery teams to use it without learning how roles and policies work.

## The idea

A platform admin defines a small number of **blueprints**. A blueprint is one document: the environments and their safeguards, the roles, the teams, the tags and the flag key convention.

Everyone else creates a project by choosing a blueprint and typing a name.

The Projects screen shows, for each project, whether it still follows its blueprint.

The model comes from release plans: define the standard once, apply it at the moment someone acts, and show whether things still follow it.

## What the prototype shows

**A standard fits in one small document.** The three starter blueprints in [src/shared/seed.ts](../src/shared/seed.ts) are under 50 lines each. An admin builds a role by ticking capabilities such as "Request flag changes in critical environments", and the app writes the policy.

**Self-service can be one field.** A developer chooses a blueprint and types a name. The key follows the name. The screen lists what the blueprint sets and says that none of it can be changed there.

**LaunchDarkly already has the parts.** The prototype uses the public REST API: custom roles with role attributes, the critical marking on environments, approval settings, teams and tags. It needed no private API. The one thing it keeps outside LaunchDarkly is the list of blueprints. Against a live account it created projects from two blueprints, and reading the projects, roles and teams back through the API showed them as the blueprints describe.

**Roles do not multiply.** The app creates each blueprint role once. The role's policy names a role attribute, `projectKey`, where a project key would go, and each project's teams fill in their own project. A blueprint with three roles needs three roles in the account, whether two projects follow it or fifty. One edit to a blueprint role reaches all of them.

**Roles follow the critical marking.** Policies select environments with `env/*;{critical:true}`. An admin who marks an environment critical in a blueprint has protected it without naming it in a policy.

**Drift is visible.** Each time the Projects screen loads, the app rebuilds the plan for each project from its blueprint, reads the live project, teams and roles, and lists the differences in plain words, for example "Production is not marked critical."

**Terraform works as an output.** The app prints the plan for one Customer-facing service project as about 200 lines of Terraform. The developer who asked for that project typed one word.

**Applying a blueprint is safe to repeat.** Each step creates what is missing and leaves alone what is right. The app deletes nothing, and it refuses to take over a project or a team that it did not set up.

## Where it stops

**It does not lock anything down.** The original ask was to configure the available projects and lock down everything else. The prototype does the first half. The second half needs LaunchDarkly itself, because the app cannot stop a person with enough access from creating a project the usual way or changing one afterwards. "Viewing as" is a switch for demos, and drift reporting stands in for enforcement.

**It reports drift and leaves it there.** Saving a blueprint updates the shared roles. Changes to environments, teams or tags show as drift on existing projects, and the app offers no way to bring them back in line.

**The critical marking becomes a control.** Roles follow it, so a person who clears the marking on an environment widens what the Developer role can do there. The blueprint's own roles cannot clear it. An account admin can, and the prototype reports that after the fact.

**The role policies are a first draft.** Nobody has checked that each role allows what its capabilities say and nothing more.

**One path is unchecked against a live account:** adding the person who creates a project to a team.

**Blueprints live in a local file,** and a tag on the project is the link back to its blueprint.

## What a product version would need

1. **Blueprints as an account resource,** with an API, a place in the UI and entries in the audit log.
2. **A way to limit project creation to blueprints,** for example a permission to create a project from a named blueprint, separate from the permission to create any project. This is the "lock down everything else" half.
3. **The link stored on the project,** along with the blueprint version, in place of a tag.
4. **Drift in the product.** A project page that says "Follows Customer-facing service, version 3". A warning or an approval step when a change departs from the blueprint. An action that applies the current blueprint to an existing project.
5. **Team membership from the identity provider.** The prototype creates empty teams. A product version would map each blueprint team to an identity provider group.
6. **An optional request step,** for organisations where a platform admin or a change ticket has to approve each new project.

## Open questions

- Does a blueprint belong to the whole account, or can each part of an organisation publish its own?
- After an admin changes a blueprint, do existing projects follow at once, wait for someone to apply the change, or stay on the version they started with?
- How far may a project differ before it stops following its blueprint? An extra environment may be acceptable, and approvals turned off in production may not be.
- Should a blueprint also carry starter flags, segments or views?

## How it was built

Built over two days in December 2026 for Moonshots XXIV, LaunchDarkly's hackathon, with Claude Code. The stack is TypeScript, React, Vite and Express, with LaunchPad for the screens. The [README](../README.md) explains how the parts fit together and lists what has been checked against a live account.
