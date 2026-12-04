import { execFileSync } from 'node:child_process';

// Optional guard before live scripts write output: MESHJOB_STORAGE_CHECK names a
// command that receives the target paths and must exit 0.
export function checkStorage(paths) {
  const command=process.env.MESHJOB_STORAGE_CHECK;
  if(command) execFileSync(command,paths,{stdio:'inherit'});
}
