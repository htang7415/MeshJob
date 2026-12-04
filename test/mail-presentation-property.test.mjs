import assert from 'node:assert/strict';
import test from 'node:test';
import { seededRandom } from '../scripts/discover-bench.mjs';
import { classifyMail } from '../src/mail.js';
import { mailCorpus } from './fixtures/mail.mjs';
import { recruitingMail } from './fixtures/recruiting-mail.mjs';

const wrap=(text,width)=>text.split('\n').map(line=>{
  const rows=[];
  let current='';
  for(const word of line.split(' ')) {
    if(current.length+word.length+1>width&&current) {
      rows.push(current);
      current=word;
    } else current=current?current+' '+word:word;
  }
  return [...rows,current].join('\n');
}).join('\n');

test('recruiting mail category and urgency survive presentation changes',()=>{
  const random=seededRandom(15701);
  const corpus=[...mailCorpus.map(([, ,subject,text,from])=>({subject,text,from})),...recruitingMail];
  const outcome=mail=>{
    const {category,urgent}=classifyMail(mail);
    return {category,urgent};
  };
  for(const mail of corpus) {
    const plain=mail.text.replace(/\r\n?/g,'\n');
    const expected=outcome(mail);
    const width=60+Math.floor(random()*13);
    for(const [transform,text] of [
      ['wrap',wrap(plain,width)],['LF',plain],['CRLF',plain.replaceAll('\n','\r\n')],
      ['CR',plain.replaceAll('\n','\r')],['greeting','Hello there,\n\n'+plain],
      ['sign-off',plain+'\n\nBest regards,\nRecruiting'],['footer',plain+'\n\n--\nThis mailbox is unmonitored.'],
      ['typographic quotes',plain.replaceAll("'",'’')],['NBSP',plain.replaceAll(' ','\u00a0')]
    ]) assert.deepEqual(outcome({...mail,text}),expected,JSON.stringify({transform,subject:mail.subject,text}));
  }
});
