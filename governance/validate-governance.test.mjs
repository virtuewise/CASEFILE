import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const policy = await readFile(new URL('./LEGAL_GOVERNANCE.md', import.meta.url), 'utf8');
const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');

const requiredSections = [
  '## 1. Governance and accountability',
  '## 2. South African legal-awareness baseline',
  '## 3. Collection and crawler controls',
  '## 4. Personal information and sensitive data',
  '## 5. Evidence handling and chain of custody',
  '## 6. Claims, allegations, and publication gates',
  '## 7. Vulnerability and incident handling',
  '## 8. Third-party rights and reuse',
  '## 9. Requests, complaints, and corrections',
  '## 10. Review checklist',
  '## 11. Ownership and review',
];

test('governance policy contains every required control domain', () => {
  for (const heading of requiredSections) {
    assert.ok(policy.includes(heading), `Missing required policy section: ${heading}`);
  }
});

test('collection policy prohibits bypassing access controls and technical restrictions', () => {
  assert.match(policy, /Do not bypass paywalls, login gates, CAPTCHAs, rate limits, IP blocks/i);
  assert.match(policy, /publicly accessible material or material for which CASEFILE has documented authorization/i);
  assert.match(policy, /SSRF/i);
});

test('privacy policy requires minimization, retention, and protection of sensitive information', () => {
  assert.match(policy, /Apply data minimization/i);
  assert.match(policy, /retention period/i);
  assert.match(policy, /Do not intentionally collect credentials/i);
  assert.match(policy, /minors/i);
});

test('evidence policy requires provenance and cryptographic integrity checks', () => {
  assert.match(policy, /cryptographic hash/i);
  assert.match(policy, /collection date and time in UTC/i);
  assert.match(policy, /Never fabricate, backdate, silently replace/i);
  assert.match(policy, /does not prove authorship, origin, truth, or legal admissibility/i);
});

test('publication policy separates allegations from findings and requires review', () => {
  assert.match(policy, /allegations are clearly distinguished from official findings/i);
  assert.match(policy, /second editor/i);
  assert.match(policy, /correction route/i);
});

test('README links to the governance framework', () => {
  assert.match(readme, /\[Legal & Ethical Governance Framework\]\(governance\/LEGAL_GOVERNANCE\.md\)/);
  assert.match(readme, /governance\/\s+# Legal, privacy, collection, and editorial controls/);
});
