import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareReleaseVersion } from '../src/version.js';

test('a release tag can equal the installed version',()=>{
  assert.equal(compareReleaseVersion('v1.5.6','1.5.6'),0);
  assert.equal(compareReleaseVersion('1.5.6','1.5.6.0'),0);
});

test('a release can be older than the installed version',()=>{
  assert.equal(compareReleaseVersion('v1.4.99','1.5.6'),-1);
});

test('a release can be newer than the installed version',()=>{
  assert.equal(compareReleaseVersion('2.0.0','1.5.6'),1);
});

test('version components compare numerically',()=>{
  assert.equal(compareReleaseVersion('v1.5.10','1.5.9'),1);
  assert.equal(compareReleaseVersion('v1.5.9','1.5.10'),-1);
});

test('malformed release tags cannot report an update status',()=>{
  for(const tag of [undefined,12,'latest','v1..6','v1.5.6-beta','v1.5.6/other']) {
    assert.throws(()=>compareReleaseVersion(tag,'1.5.6'),TypeError);
  }
});
