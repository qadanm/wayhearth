# Wayhearth viewer SDK

Install the versioned SDK tarball from [GitHub Releases](https://github.com/qadanm/wayhearth/releases), or link it from a Wayhearth checkout. The SDK reads the same audience-scoped snapshot as its bearer link and creates URLs for calendar subscription and download. It has no access to owner APIs. It works with Fetch in Node or from the same origin in a browser. A browser on another origin needs a permitted integration or a trusted server relay. Do not expose capability paths in logs or analytics.

```js
import { createViewer } from '@qadanm/wayhearth';

const viewer = createViewer(process.env.VIEWER_URL, { locale: 'en' });
const snapshot = await viewer.snapshot();
console.log(snapshot.title);
const calendar = viewer.calendar();
```

Pass a direct viewer URL or the link shared in chat. The SDK resolves the chat link to the same installation and uses the same recipient scope. A forwarded calendar URL grants that scope as well. The SDK does not persist links or follow redirects. The legacy optional feed spelling can be selected with `legacyOptional: true`.
