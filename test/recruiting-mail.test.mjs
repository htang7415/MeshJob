import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { classifyMail, mailText } from '../src/mail.js';
import { ambiguousUrgent, mailCorpus, mailFixtures } from './fixtures/mail.mjs';
import { recruitingMail } from './fixtures/recruiting-mail.mjs';

for (const mail of recruitingMail) {
  test(`recruiting mail | ${mail.style} | ${mail.subject}`, () => {
    const reading = classifyMail(mail);
    assert.equal(reading.category, mail.expected);
    if (mail.urgent !== undefined) assert.equal(reading.urgent, mail.urgent);
  });
}

function hardWrap(text, width) {
  return text.split(/\r\n?|\n/).map(line => {
    const lines = [];
    let current = '';
    for (const word of line.trim().split(/\s+/)) {
      if (current && current.length + word.length + 1 > width) {
        lines.push(current);
        current = '';
      }
      current = current ? `${current} ${word}` : word;
    }
    return [...lines, current].join('\n');
  }).join('\n');
}

const wrappingMails = [
  ...recruitingMail,
  ...Object.values(mailFixtures).flat().map(([subject, text]) => ({subject, text})),
  ...mailCorpus.map(([, , subject, text, from]) => ({subject, text, from})),
  ...ambiguousUrgent.map(([subject, text]) => ({subject, text})),
];

for (const width of [60, 72]) {
  test(`hard wrapping at ${width} columns preserves recruiting mail classification`, () => {
    const differences = [];
    for (const mail of wrappingMails) {
      const plain = classifyMail(mail);
      const wrapped = classifyMail({...mail, text: hardWrap(mail.text, width)});
      if (!isDeepStrictEqual(wrapped, plain)) {
        differences.push({subject: mail.subject, plain, wrapped});
      }
    }
    assert.deepEqual(differences, []);
  });
}

test('list items and structural line breaks keep requests independent of a preceding condition', () => {
  const before = 'We received your application. If you need help, contact the hiring team';
  for (const boundary of ['\n- ', '\n* ', '\n• ', '\n2. ', '\n2) ', ':\n', '\n\n', '\n   \n',
    '\nNEXT STEPS\n', '\nNext steps\n', '\nHello Sam,\n', '\nKind regards,\n',
    '\n--mail-part\n', '\nContent-Type: text/plain\n', '\n> Earlier message\n', '\nOn Monday, the coordinator wrote:\n']) {
    const text = `${before}${boundary}schedule your interview`;
    const {category, urgent} = classifyMail({text});
    assert.deepEqual({category, urgent}, {category: 'interview', urgent: true}, text);
  }
});

test('rejection after a conditional sentence survives removal of a promotional footer', () => {
  const text = mailText('If you have another active application, its status is unchanged. You were not selected for this position. Unsubscribe from job alerts.');
  assert.equal(classifyMail({ text }).category, 'rejection');
});
