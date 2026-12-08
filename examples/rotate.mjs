import { createTempMail } from '../src/tempmail.js';

const mail = await createTempMail({ lang: 'de' });
console.log('Current:', mail.address);

const next = await mail.rotateAddress();
console.log('Next:', next);
