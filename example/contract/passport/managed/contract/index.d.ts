import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export type GrantScope = { op_withdraw_unshielded: boolean;
                           op_withdraw_shielded: boolean;
                           op_withdraw_shielded_to_contract: boolean;
                           read: boolean;
                           object_commit: Uint8Array;
                           per_call_cap: bigint;
                           cap: bigint;
                           expires_at: bigint;
                           rp_commit: Uint8Array;
                           read_pk_hash: Uint8Array;
                           window_len: bigint;
                           window_cap: bigint;
                           caller_commit: Uint8Array
                         };

export type GrantRecord = { epoch: bigint;
                            gen: bigint;
                            issued_at: bigint;
                            nonce: bigint;
                            spent_commit: Uint8Array;
                            window_start: bigint;
                            window_spent: bigint;
                            active: boolean;
                            scope: GrantScope
                          };

export type Witnesses<PS> = {
}

export type ImpureCircuits<PS> = {
  deposit_unshielded(context: __compactRuntime.CircuitContext<PS>,
                     color_0: Uint8Array,
                     amount_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  deposit_shielded(context: __compactRuntime.CircuitContext<PS>,
                   coin_0: { nonce: Uint8Array, color: Uint8Array, value: bigint
                           },
                   entry_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type ProvableCircuits<PS> = {
  deposit_unshielded(context: __compactRuntime.CircuitContext<PS>,
                     color_0: Uint8Array,
                     amount_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  deposit_shielded(context: __compactRuntime.CircuitContext<PS>,
                   coin_0: { nonce: Uint8Array, color: Uint8Array, value: bigint
                           },
                   entry_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type PureCircuits = {
}

export type Circuits<PS> = {
  deposit_unshielded(context: __compactRuntime.CircuitContext<PS>,
                     color_0: Uint8Array,
                     amount_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  deposit_shielded(context: __compactRuntime.CircuitContext<PS>,
                   coin_0: { nonce: Uint8Array, color: Uint8Array, value: bigint
                           },
                   entry_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type Ledger = {
  readonly round: bigint;
  readonly enc_key: Uint8Array;
  inbox: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): Uint8Array;
    [Symbol.iterator](): Iterator<[bigint, Uint8Array]>
  };
  readonly inbox_count: bigint;
  unshielded_balances: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  readonly spec_version: bigint;
  devices: {
    isEmpty(): boolean;
    size(): bigint;
    member(elem_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<Uint8Array>
  };
  readonly device_epoch: bigint;
  readonly device_count: bigint;
  readonly auth_nonce: bigint;
  readonly boot: Uint8Array;
  readonly booted: boolean;
  grants: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): GrantRecord;
    [Symbol.iterator](): Iterator<[Uint8Array, GrantRecord]>
  };
  readonly grant_generation: bigint;
  readonly recovery_pk: __compactRuntime.JubjubPoint;
  recovery_phi: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): bigint;
    [Symbol.iterator](): Iterator<[bigint, bigint]>
  };
  readonly recovery_phi_len: bigint;
  readonly recovery_session: Uint8Array;
  readonly recovery_wrap: Uint8Array;
  readonly recovery_version: bigint;
  readonly pending_recovery: boolean;
  readonly pending_entry: Uint8Array;
  readonly pending_recovery_pk: __compactRuntime.JubjubPoint;
  readonly pending_not_before: bigint;
  readonly veto_window: bigint;
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               encryption_key_0: Uint8Array): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
