// Site feedback takes precedence over the file selection written by autofill.
export function attachmentResult(name,{selected,indicators,errors}) {
  if(errors.length) return {state:'failed',error:errors[0]};
  if(indicators.some(text=>text===name||text.endsWith(' '+name)||text.startsWith(name+' ')))
    return {state:'filled',file:name};
  if(selected===name&&!indicators.length)
    return {state:'unconfirmed',error:'Uploaded; check the attachment on the page'};
  return {state:'failed',error:'The page did not confirm the attachment. Check the file on the page.'};
}
