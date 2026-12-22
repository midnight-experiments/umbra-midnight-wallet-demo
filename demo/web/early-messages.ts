/**
 * Loaded first in the SDK's proof worker. The worker's WebAssembly loads while its module starts, and a browser drops a
 * message that finds no listener, so the first one is held until there is a listener. A proof that fails there is a
 * rejection nobody handles; made an error, it reaches the wallet, which would otherwise wait ten minutes.
 */
const early: MessageEvent[] = [];
const hold = (event: MessageEvent): void => void early.push(event);
const add = self.addEventListener.bind(self);
add('message', hold);
self.addEventListener = (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void => {
  add(type, listener, options);
  if (type !== 'message') return;
  self.addEventListener = add;
  self.removeEventListener('message', hold);
  for (const { data } of early.splice(0)) self.dispatchEvent(new MessageEvent('message', { data: data as unknown }));
};
add('unhandledrejection', ({ reason }) => self.reportError(reason));
