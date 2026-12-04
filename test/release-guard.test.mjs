import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('package and lockfile versions agree with the changelog', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lockfile = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  const firstHeading = changelog.match(/^## (.*)$/m)?.[0];

  assert.ok(typeof version === 'string' && version, 'package.json must have a version');
  assert.equal(lockfile.version, version, 'package-lock.json version must match package.json');
  assert.equal(lockfile.packages?.['']?.version, version, 'package-lock.json root package version must match package.json');
  assert.ok(firstHeading === '## Unreleased' || firstHeading === `## ${version}`,
    `Expected the first CHANGELOG.md section to be "## Unreleased" or "## ${version}", found ${JSON.stringify(firstHeading)}`);
});

test('English and Chinese READMEs link to each other and have the same section count', () => {
  const english=readFileSync(new URL('../README.md',import.meta.url),'utf8');
  const chinese=readFileSync(new URL('../README.zh-CN.md',import.meta.url),'utf8');
  assert.match(english,/\]\(README\.zh-CN\.md\)/);
  assert.match(chinese,/\]\(README\.md\)/);
  const sections=readme=>Array.from(readme.matchAll(/^## /gm)).length;
  assert.ok(sections(english)>0);
  assert.equal(sections(english),sections(chinese));
});

test('MeshJob spells resume without accents while keeping external input variants',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  for(const path of ['src/panel.js','src/profile.js','README.md','PRIVACY.md','docs/usage.md',
    'docs/integrations.md','MeshJob_SPEC.md','CHANGELOG.md']) {
    assert.doesNotMatch(read(path),/résumé/i,path);
  }
  for(const path of ['src/portability.js','test/fixtures/ats-autofill.mjs','scripts/session-flow.mjs']) {
    assert.match(read(path),/résumé/i,path);
  }
});
