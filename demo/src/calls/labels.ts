// What each call tells the server it goes to. A call no rule covers has no label, and a run with one fails (SC-003).
// The rules are written from UmbraDB's, the node's and the prover's own routes, not from the package's labels, so that
// the two can be compared.
import type { Destination, Told } from './types.ts';

type Rule = readonly [destination: Destination, method: RegExp, route: RegExp, tells: string];

const area = '(?:shielded|dust)';

const rules: readonly Rule[] = [
  ['umbradb', /^GET$/, /^\/chain\/head$/, 'nothing of the wallet'],
  ['umbradb', /^GET$/, /^\/chain\/block\?height$/, 'a block height: the block a wallet starts at, or prices a transaction at'],
  ['umbradb', /^GET$/, /^\/chain\/blocks\?from&include&to$/, 'a client follows the chain'],
  ['umbradb', /^GET$/, /^\/chain\/blocks\?from&include&skip&to$/, 'the days the wallet has an old shielded movement in'],
  ['umbradb', /^GET$/, /^\/chain\/transaction\?identifier$/, 'one identifier of a transaction the wallet prepared'],
  ['umbradb', /^GET$/, /^\/chain\/parameters$/, 'nothing of the wallet'],
  ['umbradb', /^GET$/, /^\/contracts\/state\?address$/, 'a contract somebody looks at (asked by the contract run, not by the package)'],
  ['umbradb', /^GET$/, /^\/chain\/parameters\?height$/, 'a height: of the spend file (the same for every wallet), or a transaction being prepared'],
  ['umbradb', /^GET$/, /^\/unshielded\/(?:outputs|changes)\?/, 'the unshielded address'],
  ['umbradb', /^GET$/, new RegExp(`^/${area}/(?:\\d+/)?manifest$`), 'a client syncs, or prepares a transaction'],
  ['umbradb', /^GET$/, new RegExp(`^/${area}/(?:\\d+/)?file/[a-z-]+$`), 'the position in a public file, the same for every wallet at that height'],
  ['umbradb', /^GET$/, new RegExp(`^/${area}/\\d+/masks/[a-z-]+/\\d+/\\d+\\?genesis$`), 'the table masks held, the same for every wallet'],
  ['umbradb', /^POST$/, new RegExp(`^/${area}/\\d+/query/[a-z-]+\\?genesis$`), 'a private read was made, and its height; not which rows'],
  ['umbradb', /^OPEN$/, /^\/?$/, 'a client is connected'],
  ['umbradb', /^(?:un)?subscribe$/, /(?:^|,)unshielded\.changes(?:,|$)/, 'the unshielded address, and that its wallet is online'],
  ['umbradb', /^(?:un)?subscribe$/, /^(?:heights|(?:(?:shielded|dust)\.generations,?)+)$/, 'a client follows the chain'],
  ['node', /^OPEN$/, /./, 'a client is connected'],
  ['node', /^(?:POST|rpc)$/, /^(?:chain_getFinalizedHead|chain_getHeader|chain_getBlockHash|chain_getBlock|system_chain|system_name|system_version|system_properties|system_chainType|system_health)$/, 'nothing of the wallet'],
  ['node', /^(?:POST|rpc)$/, /^(?:state_getRuntimeVersion|state_getMetadata|state_subscribeRuntimeVersion|state_unsubscribeRuntimeVersion|chain_subscribe\w+|chain_unsubscribe\w+|rpc_methods|state_call|state_queryStorageAt|state_getStorage)$/, 'nothing of the wallet'],
  ['node', /^(?:POST|rpc)$/, /^author_\w+$/, 'a transaction the wallet submits'],
  ['prover', /^POST$/, /^\/(?:prove|check|k|prove-tx)$/, 'the private inputs of a proof (a prover the user runs)'],
  ['prover', /^GET$/, /^\/(?:version|health|ready|proof-versions|fetch-params\/\w+)$/, 'nothing of the wallet'],
  ['page', /^GET$/, /\/keys\//, 'a client makes a proof; the same public files for every wallet'],
  ['page', /^GET$/, /\/assets\//, 'nothing of the wallet'],
  ['indexer', /(?:)/, /(?:)/, 'what the midnight-indexer is told by midnight-wallet'],
];

export const toldBy = (destination: Destination, method: string, route: string): Told =>
  rules.find(([to, verb, path]) => to === destination && verb.test(method) && path.test(route))?.[3];
