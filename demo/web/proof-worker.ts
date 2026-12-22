/**
 * Stands in for the `web-worker` package under the SDK's in-page prover: one proof at a time, across all wallets of the
 * page. The SDK starts a worker a proof, all at once, and hands each its keys as lists of numbers: a shielded transfer's
 * five closed the page in Chrome at some 4 GB. Measured with a shielded transfer: two at a time peak at 3.7 GB and prove in
 * 90 s, one at a time at 2.6 GB and in 102 s. A worker that waits its turn takes no memory.
 */
export default class ProofWorker {
  #worker: Worker | undefined;
  #isOver = false;
  #end: () => void = () => undefined;
  readonly #held: ((worker: Worker) => void)[] = [];

  constructor(url: URL, options: WorkerOptions) {
    void navigator.locks.request('midnight-wallet proof', () => {
      if (this.#isOver) return undefined;
      this.#worker = new Worker(url, options);
      for (const call of this.#held.splice(0)) call(this.#worker);
      return new Promise<void>((resolve) => (this.#end = resolve));
    });
  }

  #once(call: (worker: Worker) => void): void {
    if (this.#worker === undefined) this.#held.push(call);
    else call(this.#worker);
  }
  postMessage(message: unknown): void {
    this.#once((worker) => worker.postMessage(message));
  }
  addEventListener(type: string, listener: EventListener): void {
    this.#once((worker) => worker.addEventListener(type, listener));
  }
  terminate(): void {
    this.#isOver = true;
    this.#worker?.terminate();
    this.#end();
  }
}
