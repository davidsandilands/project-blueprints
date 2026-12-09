// Starter blueprints, loaded the first time the app runs. Edit them in the UI or here.

import type { ApprovalRules, BlueprintInput } from './types';

const NO_APPROVALS: ApprovalRules = { required: false, minApprovals: 1, allowSelfReview: false };

const GREEN = '417505';
const ORANGE = 'FF9D29';
const BLUE = '405BFF';
const PURPLE = 'A34FDE';

export const DEFAULT_BLUEPRINT_KEY = 'customer-facing-service';

export const SEED_BLUEPRINTS: BlueprintInput[] = [
  {
    key: 'customer-facing-service',
    name: 'Customer-facing service',
    description: 'For services your customers depend on. Production is critical, and changes there need a second person.',
    projectTags: ['customer-facing'],
    flagKeyConvention: { case: 'kebabCase', prefix: '' },
    environments: [
      {
        key: 'production',
        name: 'Production',
        color: GREEN,
        critical: true,
        requireComments: true,
        confirmChanges: true,
        approvals: { required: true, minApprovals: 1, allowSelfReview: false },
      },
      { key: 'dev', name: 'Development', color: BLUE, critical: false, requireComments: false, confirmChanges: false, approvals: NO_APPROVALS },
      { key: 'uat', name: 'UAT', color: ORANGE, critical: false, requireComments: true, confirmChanges: false, approvals: NO_APPROVALS },
    ],
    roles: [
      {
        key: 'dev',
        name: 'Developer',
        description: 'Builds and tests flags, and asks for production changes.',
        capabilities: ['flags.manage.other', 'flags.request.critical', 'segments.manage'],
      },
      {
        key: 'product',
        name: 'Product',
        description: 'Runs experiments and asks for production changes.',
        capabilities: ['flags.request.critical', 'experiments.manage', 'metrics.manage'],
      },
      {
        key: 'lead',
        name: 'Lead',
        description: 'Owns production: reviews and applies changes.',
        capabilities: ['flags.manage.other', 'flags.manage.critical', 'approvals.review', 'segments.manage', 'experiments.manage', 'metrics.manage'],
      },
    ],
    teams: [
      { key: 'dev', name: 'Developers', description: 'Engineers building the service.', roles: ['dev'] },
      { key: 'product', name: 'Product', description: 'Product managers and analysts.', roles: ['product'] },
      { key: 'lead', name: 'Leads', description: 'People accountable for production.', roles: ['lead'] },
    ],
    creatorTeam: 'lead',
  },
  {
    key: 'internal-tool',
    name: 'Internal tool',
    description: 'For tools only your own staff use. Light controls, so teams can move quickly.',
    projectTags: ['internal'],
    flagKeyConvention: { case: null, prefix: '' },
    environments: [
      { key: 'production', name: 'Production', color: GREEN, critical: false, requireComments: true, confirmChanges: false, approvals: NO_APPROVALS },
      { key: 'test', name: 'Test', color: ORANGE, critical: false, requireComments: false, confirmChanges: false, approvals: NO_APPROVALS },
    ],
    roles: [
      {
        key: 'maintainer',
        name: 'Maintainer',
        description: 'Manages flags and segments in every environment.',
        capabilities: ['flags.manage.other', 'flags.manage.critical', 'segments.manage', 'metrics.manage'],
      },
      { key: 'viewer', name: 'Viewer', description: 'Can see the project and nothing more.', capabilities: [] },
    ],
    teams: [
      { key: 'maintainers', name: 'Maintainers', description: 'The team that runs the tool.', roles: ['maintainer'] },
      { key: 'stakeholders', name: 'Stakeholders', description: 'People who need to see what is switched on.', roles: ['viewer'] },
    ],
    creatorTeam: 'maintainers',
  },
  {
    key: 'mobile-app',
    name: 'Mobile app',
    description: 'For apps shipped through an app store, where a bad release cannot be pulled back quickly.',
    projectTags: ['mobile'],
    flagKeyConvention: { case: 'camelCase', prefix: '' },
    environments: [
      {
        key: 'production',
        name: 'Production',
        color: GREEN,
        critical: true,
        requireComments: true,
        confirmChanges: true,
        approvals: { required: true, minApprovals: 2, allowSelfReview: false },
      },
      { key: 'beta', name: 'Beta', color: PURPLE, critical: false, requireComments: true, confirmChanges: true, approvals: NO_APPROVALS },
      { key: 'staging', name: 'Staging', color: ORANGE, critical: false, requireComments: false, confirmChanges: false, approvals: NO_APPROVALS },
      { key: 'dev', name: 'Development', color: BLUE, critical: false, requireComments: false, confirmChanges: false, approvals: NO_APPROVALS },
    ],
    roles: [
      {
        key: 'dev',
        name: 'Developer',
        description: 'Builds and tests flags, and asks for production changes.',
        capabilities: ['flags.manage.other', 'flags.request.critical', 'segments.manage'],
      },
      { key: 'qa', name: 'QA', description: 'Tests flags outside production.', capabilities: ['flags.manage.other', 'segments.manage'] },
      {
        key: 'release',
        name: 'Release manager',
        description: 'Owns production releases: reviews and applies changes.',
        capabilities: ['flags.manage.other', 'flags.manage.critical', 'approvals.review', 'segments.manage'],
      },
    ],
    teams: [
      { key: 'dev', name: 'Developers', description: 'Engineers building the app.', roles: ['dev'] },
      { key: 'qa', name: 'QA', description: 'Testers.', roles: ['qa'] },
      { key: 'release', name: 'Release managers', description: 'People who decide what ships.', roles: ['release'] },
    ],
    creatorTeam: 'release',
  },
];
