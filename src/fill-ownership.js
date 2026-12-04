// The content script owns one ledger per document/frame. A stable field ID also
// works when the site's framework replaces the control during a render.
export const ownedPlanKey=({id,...choices})=>JSON.stringify(choices);

export function fillOwnership() {
  const roots=new WeakMap();
  const key=(scope,row)=>JSON.stringify([scope,row.domId||row.id,row.type,row.group]);
  return {
    remember(root,scope,row,value,plan) {
      if(!roots.has(root)) roots.set(root,new Map());
      roots.get(root).set(key(scope,row),{value,plan:ownedPlanKey(plan)});
    },
    forget(root,scope,row) {
      roots.get(root)?.delete(key(scope,row));
    },
    current(root,scope,row,value) {
      const fields=roots.get(root), id=key(scope,row), fill=fields?.get(id);
      if(fill?.value===value) return fill;
      fields?.delete(id);
      return undefined;
    }
  };
}

export const refreshOwnedFill=(fill,plan,rejected)=>!!fill&&(rejected||fill.plan!==ownedPlanKey(plan));
