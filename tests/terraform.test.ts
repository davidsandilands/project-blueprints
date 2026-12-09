import { describe, expect, it } from 'vitest';

import { buildPlan } from '../src/shared/planner';
import { toTerraform } from '../src/shared/terraform';
import { starter } from './helpers';

describe('toTerraform', () => {
  const blueprint = starter('customer-facing-service');
  const hcl = toTerraform(
    buildPlan(blueprint, { blueprintKey: blueprint.key, name: 'Checkout', key: 'checkout', requesterEmail: 'sam@example.com' }),
  );

  it('escapes role attribute placeholders so Terraform does not try to interpolate them', () => {
    expect(hcl).toContain('"proj/$${roleAttribute/projectKey}"');
    expect(hcl).not.toMatch(/[^$]\$\{roleAttribute/);
  });

  it('defines each role once, with no access beyond its policy', () => {
    expect(hcl.match(/resource "launchdarkly_custom_role"/g)).toHaveLength(3);
    expect(hcl).toContain('resource "launchdarkly_custom_role" "bp_customer_facing_service_dev" {');
    expect(hcl).toContain('base_permissions = "no_access"');
  });

  it('declares the project with environments as a map keyed by environment key', () => {
    expect(hcl).toContain('resource "launchdarkly_project" "checkout" {');
    expect(hcl).toMatch(/environments = \{\n {4}production = \{/);
    expect(hcl).toMatch(/critical\s+= true/);
    expect(hcl).toContain('tags = ["blueprint-customer-facing-service", "customer-facing", "project-blueprints"]');
  });

  it('puts approval settings only on the environments that require them', () => {
    expect(hcl.match(/approval_settings = \{/g)).toHaveLength(1);
    expect(hcl).toMatch(/min_num_approvals\s+= 1/);
    expect(hcl).toMatch(/can_review_own_request = false/);
  });

  it('links teams to the shared roles and to the project by reference', () => {
    expect(hcl).toContain('resource "launchdarkly_team" "checkout_dev" {');
    expect(hcl).toContain('custom_role_keys = [launchdarkly_custom_role.bp_customer_facing_service_dev.key]');
    expect(hcl).toContain('projectKey = [launchdarkly_project.checkout.key]');
  });

  it('looks up the project creator by email', () => {
    expect(hcl).toContain('data "launchdarkly_team_member" "sam_example_com" {');
    expect(hcl).toContain('member_ids       = [data.launchdarkly_team_member.sam_example_com.id]');
  });

  it('says what the provider cannot express', () => {
    expect(hcl).toContain('flag key convention (kebabCase)');
  });
});
