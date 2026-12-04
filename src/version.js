function versionParts(version) {
  if(typeof version!=='string'||!/^\d+(?:\.\d+){0,3}$/.test(version)) throw new TypeError('Invalid version');
  return version.split('.').map(part=>BigInt(part));
}

export function compareReleaseVersion(tag,currentVersion) {
  const release=versionParts(typeof tag==='string'?tag.replace(/^v/,''):tag);
  const current=versionParts(currentVersion);
  for(let index=0;index<Math.max(release.length,current.length);index++) {
    const left=release[index]??0n, right=current[index]??0n;
    if(left!==right) return left>right?1:-1;
  }
  return 0;
}
