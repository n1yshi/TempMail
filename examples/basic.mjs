import { createTempMail } from '../src/tempmail.js';

const mail = await createTempMail({ lang: 'en' });

console.log('Address:', mail.address);
console.log('Waiting for messages...');

const result = await mail.waitForMessage({
  intervalMs: 5000,
  timeoutMs: 300000,
});

console.log('Status:', result.status);
console.log('Messages:', result.inbox.messages);
