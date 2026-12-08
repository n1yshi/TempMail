# tempmail-digital-api

## Usage

```js
import { createTempMail } from './src/tempmail.js';

const mail = await createTempMail({ lang: 'en' });

console.log(mail.address);

const status = await mail.checkInbox();
console.log(status);

const inbox = await mail.getInbox();
console.log(inbox.messages);
console.log(inbox.rawHtml);

const result = await mail.waitForMessage({
  intervalMs: 5000,
  timeoutMs: 120000,
});

console.log(result.status);
console.log(result.inbox.messages);

const nextAddress = await mail.rotateAddress();
console.log(nextAddress);
```

## API

### `createTempMail(options?)`
Creates and initializes a client.

Options:
- `lang`: `'en' | 'de' | 'es' | 'ru'` (default: `'en'`)
- `baseUrl`: default `https://tempmail.digital`
- `cookie`: optional existing session cookie
- `userAgent`: optional custom user agent

### `new TempMailClient(options?)`
Low-level constructor. Call `await client.init()` before using it.

### `client.getAddress()` / `client.address`
Returns the current temporary email address.

### `client.checkInbox(state?)`
Checks for new mail.

State fields:
- `knownCount`
- `knownLatestAt`

### `client.getInbox()`
Renders the inbox component and returns:

```js
{
  address: 'name@domain.tld',
  messages: [],
  rawHtml: '<div>...</div>'
}
```

`messages` is best-effort parsing. Use `rawHtml` for custom parsing when needed.

### `client.rotateAddress()`
Creates a new address and resets the session state.

### `client.waitForMessage(options?)`
Polls until a message appears.

Options:
- `intervalMs` (default `5000`)
- `timeoutMs` (default `120000`)
- `signal` (`AbortSignal`)
