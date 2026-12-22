// The SDK's own packages use Node's `Buffer`, which the application has to provide in a browser; umbradb-sync does not.
// eslint-disable-next-line -- the npm package, not Node's module
import { Buffer } from 'buffer/';

Object.assign(globalThis, { Buffer });
