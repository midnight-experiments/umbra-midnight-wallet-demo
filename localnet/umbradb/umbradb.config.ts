// UmbraDB for spec 00097's test chain: every module the package reads, and mod-contracts for the demo, from block 0.
import {
  CORE_BLOCK_PARSED,
  CORE_CHAIN_EVENTS,
  CORE_CONTRACT_LOGS,
  CORE_CONTRACT_STATES,
  CORE_CONTRACT_TX_STATES,
  CORE_DUST_GENERATIONS,
  CORE_DUST_SPENDS,
  CORE_LEDGER_PARAMETERS,
  CORE_LEDGER_STATE,
  CORE_TX_IDENTIFIERS,
  CORE_TX_RESULTS,
  CORE_UNSHIELDED,
  coreEntry,
  defineConfig,
  MOD_CHAIN,
  MOD_CONTRACTS,
  MOD_DUST,
  MOD_DUST_FIRST_COINS,
  MOD_DUST_GENERATION_PATHS,
  MOD_DUST_PATHS,
  MOD_DUST_SPENDS,
  MOD_SHIELDED,
  MOD_SHIELDED_COMMITMENTS,
  MOD_SHIELDED_NULLIFIERS,
  MOD_SHIELDED_OUTPUTS,
  MOD_SHIELDED_PATHS,
  MOD_UNSHIELDED,
} from "umbradb";

// Node.js's process, declared here so the check needs no @types/node beside the configuration.
declare const process: { readonly env: Readonly<Record<string, string | undefined>> };

const setting = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`set ${name} `);
  return value;
};

const dataDir = setting("UMBRADB_DATA_DIR");

export const modules = [
  MOD_CHAIN,
  MOD_CONTRACTS,
  MOD_UNSHIELDED,
  MOD_SHIELDED,
  MOD_SHIELDED_COMMITMENTS,
  MOD_SHIELDED_OUTPUTS,
  MOD_SHIELDED_NULLIFIERS,
  MOD_SHIELDED_PATHS,
  MOD_DUST,
  MOD_DUST_SPENDS,
  MOD_DUST_FIRST_COINS,
  MOD_DUST_PATHS,
  MOD_DUST_GENERATION_PATHS,
];

export default defineConfig({
  history: `${dataDir}/umbradb.history.json`,
  entries: [
    coreEntry({
      start: 0,
      config: {
        network: "undeployed",
        node: setting("UMBRADB_NODE_URL"),
        database: {
          kind: "postgres",
          host: setting("UMBRADB_PG_HOST"),
          port: Number(setting("UMBRADB_PG_PORT")),
          user: "postgres",
          name: "umbradb",
          ssl: "disable",
        },
        listen: { api: setting("UMBRADB_API_LISTEN"), admin: setting("UMBRADB_ADMIN_LISTEN") },
        // The demo page is served from another port of this machine.
        apiCorsOrigins: "*",
      },
    }),
    CORE_CHAIN_EVENTS.entry({ start: 0, config: {} }),
    CORE_BLOCK_PARSED.entry({ start: 0, config: {} }),
    CORE_TX_IDENTIFIERS.entry({ start: 0, config: {} }),
    CORE_TX_RESULTS.entry({ start: 0, config: {} }),
    CORE_LEDGER_STATE.entry({ start: 0, config: {} }),
    CORE_LEDGER_PARAMETERS.entry({ start: 0, config: {} }),
    CORE_CONTRACT_STATES.entry({ start: 0, config: {} }),
    CORE_CONTRACT_LOGS.entry({ start: 0, config: {} }),
    CORE_CONTRACT_TX_STATES.entry({ start: 0, config: {} }),
    CORE_DUST_SPENDS.entry({ start: 0, config: {} }),
    CORE_DUST_GENERATIONS.entry({ start: 0, config: {} }),
    CORE_UNSHIELDED.entry({ start: 0, config: {} }),
    MOD_CHAIN.entry({ start: 0, config: {} }),
    MOD_CONTRACTS.entry({ start: 0, config: {} }),
    MOD_UNSHIELDED.entry({ start: 0, config: {} }),
    MOD_SHIELDED.entry({ start: 0, config: { folder: `${dataDir}/mod-shielded` } }),
    MOD_SHIELDED_COMMITMENTS.entry({ start: 0, config: {} }),
    MOD_SHIELDED_OUTPUTS.entry({ start: 0, config: {} }),
    MOD_SHIELDED_NULLIFIERS.entry({ start: 0, config: {} }),
    MOD_SHIELDED_PATHS.entry({ start: 0, config: {} }),
    MOD_DUST.entry({ start: 0, config: { folder: `${dataDir}/mod-dust` } }),
    MOD_DUST_SPENDS.entry({ start: 0, config: {} }),
    MOD_DUST_FIRST_COINS.entry({ start: 0, config: {} }),
    MOD_DUST_PATHS.entry({ start: 0, config: {} }),
    MOD_DUST_GENERATION_PATHS.entry({ start: 0, config: {} }),
  ],
});
