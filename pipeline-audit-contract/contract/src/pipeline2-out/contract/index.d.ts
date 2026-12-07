import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export type Witnesses<PS> = {
}

export type ImpureCircuits<PS> = {
  bootstrapAdmin(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint): __compactRuntime.CircuitResults<PS, []>;
  onboardUser(context: __compactRuntime.CircuitContext<PS>,
              pubKeyX_0: bigint,
              pubKeyY_0: bigint,
              sigRx_0: bigint,
              sigRy_0: bigint,
              sigS_0: bigint,
              nonce_0: bigint,
              newUserPubKeyX_0: bigint,
              newUserPubKeyY_0: bigint,
              newRole_0: number): __compactRuntime.CircuitResults<PS, []>;
  addContractor(context: __compactRuntime.CircuitContext<PS>,
                pubKeyX_0: bigint,
                pubKeyY_0: bigint,
                sigRx_0: bigint,
                sigRy_0: bigint,
                sigS_0: bigint,
                nonce_0: bigint,
                vendorPubKeyX_0: bigint,
                vendorPubKeyY_0: bigint): __compactRuntime.CircuitResults<PS, []>;
  setIdentityStatus(context: __compactRuntime.CircuitContext<PS>,
                    pubKeyX_0: bigint,
                    pubKeyY_0: bigint,
                    sigRx_0: bigint,
                    sigRy_0: bigint,
                    sigS_0: bigint,
                    nonce_0: bigint,
                    targetKeyId_0: Uint8Array,
                    active_0: boolean): __compactRuntime.CircuitResults<PS, []>;
  proposeOnboard(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint,
                 newUserPubKeyX_0: bigint,
                 newUserPubKeyY_0: bigint,
                 requestedRole_0: number): __compactRuntime.CircuitResults<PS, []>;
  approvePendingOnboard(context: __compactRuntime.CircuitContext<PS>,
                        pubKeyX_0: bigint,
                        pubKeyY_0: bigint,
                        sigRx_0: bigint,
                        sigRy_0: bigint,
                        sigS_0: bigint,
                        nonce_0: bigint,
                        targetKeyId_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  setMemberAccess(context: __compactRuntime.CircuitContext<PS>,
                  pubKeyX_0: bigint,
                  pubKeyY_0: bigint,
                  sigRx_0: bigint,
                  sigRy_0: bigint,
                  sigS_0: bigint,
                  nonce_0: bigint,
                  targetKeyId_0: Uint8Array,
                  level_0: number,
                  rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  setProjectInfo(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint,
                 nameHash_0: Uint8Array,
                 descriptionHash_0: Uint8Array,
                 scopeHash_0: Uint8Array,
                 rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  submitTask(context: __compactRuntime.CircuitContext<PS>,
             pubKeyX_0: bigint,
             pubKeyY_0: bigint,
             sigRx_0: bigint,
             sigRy_0: bigint,
             sigS_0: bigint,
             nonce_0: bigint,
             taskId_0: Uint8Array,
             segmentId_0: Uint8Array,
             timestamp_0: bigint,
             status_0: number,
             reportHash_0: Uint8Array,
             measurementsHash_0: Uint8Array,
             rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, boolean>;
  getTaskStatus(context: __compactRuntime.CircuitContext<PS>,
                taskId_0: Uint8Array): __compactRuntime.CircuitResults<PS, Uint8Array>;
  discloseTaskDetails(context: __compactRuntime.CircuitContext<PS>,
                      pubKeyX_0: bigint,
                      pubKeyY_0: bigint,
                      sigRx_0: bigint,
                      sigRy_0: bigint,
                      sigS_0: bigint,
                      nonce_0: bigint,
                      taskId_0: Uint8Array,
                      field_0: number): __compactRuntime.CircuitResults<PS, Uint8Array>;
}

export type ProvableCircuits<PS> = {
  bootstrapAdmin(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint): __compactRuntime.CircuitResults<PS, []>;
  onboardUser(context: __compactRuntime.CircuitContext<PS>,
              pubKeyX_0: bigint,
              pubKeyY_0: bigint,
              sigRx_0: bigint,
              sigRy_0: bigint,
              sigS_0: bigint,
              nonce_0: bigint,
              newUserPubKeyX_0: bigint,
              newUserPubKeyY_0: bigint,
              newRole_0: number): __compactRuntime.CircuitResults<PS, []>;
  addContractor(context: __compactRuntime.CircuitContext<PS>,
                pubKeyX_0: bigint,
                pubKeyY_0: bigint,
                sigRx_0: bigint,
                sigRy_0: bigint,
                sigS_0: bigint,
                nonce_0: bigint,
                vendorPubKeyX_0: bigint,
                vendorPubKeyY_0: bigint): __compactRuntime.CircuitResults<PS, []>;
  setIdentityStatus(context: __compactRuntime.CircuitContext<PS>,
                    pubKeyX_0: bigint,
                    pubKeyY_0: bigint,
                    sigRx_0: bigint,
                    sigRy_0: bigint,
                    sigS_0: bigint,
                    nonce_0: bigint,
                    targetKeyId_0: Uint8Array,
                    active_0: boolean): __compactRuntime.CircuitResults<PS, []>;
  proposeOnboard(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint,
                 newUserPubKeyX_0: bigint,
                 newUserPubKeyY_0: bigint,
                 requestedRole_0: number): __compactRuntime.CircuitResults<PS, []>;
  approvePendingOnboard(context: __compactRuntime.CircuitContext<PS>,
                        pubKeyX_0: bigint,
                        pubKeyY_0: bigint,
                        sigRx_0: bigint,
                        sigRy_0: bigint,
                        sigS_0: bigint,
                        nonce_0: bigint,
                        targetKeyId_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  setMemberAccess(context: __compactRuntime.CircuitContext<PS>,
                  pubKeyX_0: bigint,
                  pubKeyY_0: bigint,
                  sigRx_0: bigint,
                  sigRy_0: bigint,
                  sigS_0: bigint,
                  nonce_0: bigint,
                  targetKeyId_0: Uint8Array,
                  level_0: number,
                  rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  setProjectInfo(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint,
                 nameHash_0: Uint8Array,
                 descriptionHash_0: Uint8Array,
                 scopeHash_0: Uint8Array,
                 rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  submitTask(context: __compactRuntime.CircuitContext<PS>,
             pubKeyX_0: bigint,
             pubKeyY_0: bigint,
             sigRx_0: bigint,
             sigRy_0: bigint,
             sigS_0: bigint,
             nonce_0: bigint,
             taskId_0: Uint8Array,
             segmentId_0: Uint8Array,
             timestamp_0: bigint,
             status_0: number,
             reportHash_0: Uint8Array,
             measurementsHash_0: Uint8Array,
             rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, boolean>;
  getTaskStatus(context: __compactRuntime.CircuitContext<PS>,
                taskId_0: Uint8Array): __compactRuntime.CircuitResults<PS, Uint8Array>;
  discloseTaskDetails(context: __compactRuntime.CircuitContext<PS>,
                      pubKeyX_0: bigint,
                      pubKeyY_0: bigint,
                      sigRx_0: bigint,
                      sigRy_0: bigint,
                      sigS_0: bigint,
                      nonce_0: bigint,
                      taskId_0: Uint8Array,
                      field_0: number): __compactRuntime.CircuitResults<PS, Uint8Array>;
}

export type PureCircuits = {
  deriveKeyIdPure(pubKeyX_0: bigint, pubKeyY_0: bigint): Uint8Array;
  computeChallengePure(sigRx_0: bigint,
                       sigRy_0: bigint,
                       pubKeyX_0: bigint,
                       pubKeyY_0: bigint,
                       nonce_0: bigint,
                       payloadDigest_0: bigint): bigint;
  onboardDigestPure(newUserPubKeyX_0: bigint,
                    newUserPubKeyY_0: bigint,
                    newRole_0: number): bigint;
  jubjubDPure(): bigint;
  addContractorDigestPure(vendorPubKeyX_0: bigint, vendorPubKeyY_0: bigint): bigint;
  submitTaskDigestPure(taskId_0: Uint8Array,
                       segmentId_0: Uint8Array,
                       timestamp_0: bigint,
                       status_0: number,
                       reportHash_0: Uint8Array,
                       measurementsHash_0: Uint8Array,
                       rand_0: Uint8Array): bigint;
  discloseDigestPure(taskId_0: Uint8Array, field_0: number): bigint;
  setIdentityStatusDigestPure(targetKeyId_0: Uint8Array, active_0: boolean): bigint;
  proposeOnboardDigestPure(newUserPubKeyX_0: bigint,
                           newUserPubKeyY_0: bigint,
                           requestedRole_0: number): bigint;
  approvePendingOnboardDigestPure(targetKeyId_0: Uint8Array): bigint;
  setMemberAccessDigestPure(targetKeyId_0: Uint8Array,
                            level_0: number,
                            rand_0: Uint8Array): bigint;
  setProjectInfoDigestPure(nameHash_0: Uint8Array,
                           descriptionHash_0: Uint8Array,
                           scopeHash_0: Uint8Array,
                           rand_0: Uint8Array): bigint;
  accessLevelMeetsPure(level_0: number, required_0: number): boolean;
  submitTaskCommitmentPure(taskId_0: Uint8Array,
                           segmentId_0: Uint8Array,
                           contractorId_0: Uint8Array,
                           timestamp_0: bigint,
                           status_0: number,
                           reportHash_0: Uint8Array,
                           measurementsHash_0: Uint8Array,
                           rand_0: Uint8Array): Uint8Array;
  memberAccessCommitmentPure(level_0: number, rand_0: Uint8Array): Uint8Array;
  projectInfoCommitmentPure(nameHash_0: Uint8Array,
                            descriptionHash_0: Uint8Array,
                            scopeHash_0: Uint8Array,
                            rand_0: Uint8Array): Uint8Array;
}

export type Circuits<PS> = {
  bootstrapAdmin(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint): __compactRuntime.CircuitResults<PS, []>;
  onboardUser(context: __compactRuntime.CircuitContext<PS>,
              pubKeyX_0: bigint,
              pubKeyY_0: bigint,
              sigRx_0: bigint,
              sigRy_0: bigint,
              sigS_0: bigint,
              nonce_0: bigint,
              newUserPubKeyX_0: bigint,
              newUserPubKeyY_0: bigint,
              newRole_0: number): __compactRuntime.CircuitResults<PS, []>;
  addContractor(context: __compactRuntime.CircuitContext<PS>,
                pubKeyX_0: bigint,
                pubKeyY_0: bigint,
                sigRx_0: bigint,
                sigRy_0: bigint,
                sigS_0: bigint,
                nonce_0: bigint,
                vendorPubKeyX_0: bigint,
                vendorPubKeyY_0: bigint): __compactRuntime.CircuitResults<PS, []>;
  setIdentityStatus(context: __compactRuntime.CircuitContext<PS>,
                    pubKeyX_0: bigint,
                    pubKeyY_0: bigint,
                    sigRx_0: bigint,
                    sigRy_0: bigint,
                    sigS_0: bigint,
                    nonce_0: bigint,
                    targetKeyId_0: Uint8Array,
                    active_0: boolean): __compactRuntime.CircuitResults<PS, []>;
  proposeOnboard(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint,
                 newUserPubKeyX_0: bigint,
                 newUserPubKeyY_0: bigint,
                 requestedRole_0: number): __compactRuntime.CircuitResults<PS, []>;
  approvePendingOnboard(context: __compactRuntime.CircuitContext<PS>,
                        pubKeyX_0: bigint,
                        pubKeyY_0: bigint,
                        sigRx_0: bigint,
                        sigRy_0: bigint,
                        sigS_0: bigint,
                        nonce_0: bigint,
                        targetKeyId_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  setMemberAccess(context: __compactRuntime.CircuitContext<PS>,
                  pubKeyX_0: bigint,
                  pubKeyY_0: bigint,
                  sigRx_0: bigint,
                  sigRy_0: bigint,
                  sigS_0: bigint,
                  nonce_0: bigint,
                  targetKeyId_0: Uint8Array,
                  level_0: number,
                  rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  setProjectInfo(context: __compactRuntime.CircuitContext<PS>,
                 pubKeyX_0: bigint,
                 pubKeyY_0: bigint,
                 sigRx_0: bigint,
                 sigRy_0: bigint,
                 sigS_0: bigint,
                 nonce_0: bigint,
                 nameHash_0: Uint8Array,
                 descriptionHash_0: Uint8Array,
                 scopeHash_0: Uint8Array,
                 rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, []>;
  submitTask(context: __compactRuntime.CircuitContext<PS>,
             pubKeyX_0: bigint,
             pubKeyY_0: bigint,
             sigRx_0: bigint,
             sigRy_0: bigint,
             sigS_0: bigint,
             nonce_0: bigint,
             taskId_0: Uint8Array,
             segmentId_0: Uint8Array,
             timestamp_0: bigint,
             status_0: number,
             reportHash_0: Uint8Array,
             measurementsHash_0: Uint8Array,
             rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, boolean>;
  getTaskStatus(context: __compactRuntime.CircuitContext<PS>,
                taskId_0: Uint8Array): __compactRuntime.CircuitResults<PS, Uint8Array>;
  discloseTaskDetails(context: __compactRuntime.CircuitContext<PS>,
                      pubKeyX_0: bigint,
                      pubKeyY_0: bigint,
                      sigRx_0: bigint,
                      sigRy_0: bigint,
                      sigS_0: bigint,
                      nonce_0: bigint,
                      taskId_0: Uint8Array,
                      field_0: number): __compactRuntime.CircuitResults<PS, Uint8Array>;
  deriveKeyIdPure(context: __compactRuntime.CircuitContext<PS>,
                  pubKeyX_0: bigint,
                  pubKeyY_0: bigint): __compactRuntime.CircuitResults<PS, Uint8Array>;
  computeChallengePure(context: __compactRuntime.CircuitContext<PS>,
                       sigRx_0: bigint,
                       sigRy_0: bigint,
                       pubKeyX_0: bigint,
                       pubKeyY_0: bigint,
                       nonce_0: bigint,
                       payloadDigest_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  onboardDigestPure(context: __compactRuntime.CircuitContext<PS>,
                    newUserPubKeyX_0: bigint,
                    newUserPubKeyY_0: bigint,
                    newRole_0: number): __compactRuntime.CircuitResults<PS, bigint>;
  jubjubDPure(context: __compactRuntime.CircuitContext<PS>): __compactRuntime.CircuitResults<PS, bigint>;
  addContractorDigestPure(context: __compactRuntime.CircuitContext<PS>,
                          vendorPubKeyX_0: bigint,
                          vendorPubKeyY_0: bigint): __compactRuntime.CircuitResults<PS, bigint>;
  submitTaskDigestPure(context: __compactRuntime.CircuitContext<PS>,
                       taskId_0: Uint8Array,
                       segmentId_0: Uint8Array,
                       timestamp_0: bigint,
                       status_0: number,
                       reportHash_0: Uint8Array,
                       measurementsHash_0: Uint8Array,
                       rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, bigint>;
  discloseDigestPure(context: __compactRuntime.CircuitContext<PS>,
                     taskId_0: Uint8Array,
                     field_0: number): __compactRuntime.CircuitResults<PS, bigint>;
  setIdentityStatusDigestPure(context: __compactRuntime.CircuitContext<PS>,
                              targetKeyId_0: Uint8Array,
                              active_0: boolean): __compactRuntime.CircuitResults<PS, bigint>;
  proposeOnboardDigestPure(context: __compactRuntime.CircuitContext<PS>,
                           newUserPubKeyX_0: bigint,
                           newUserPubKeyY_0: bigint,
                           requestedRole_0: number): __compactRuntime.CircuitResults<PS, bigint>;
  approvePendingOnboardDigestPure(context: __compactRuntime.CircuitContext<PS>,
                                  targetKeyId_0: Uint8Array): __compactRuntime.CircuitResults<PS, bigint>;
  setMemberAccessDigestPure(context: __compactRuntime.CircuitContext<PS>,
                            targetKeyId_0: Uint8Array,
                            level_0: number,
                            rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, bigint>;
  setProjectInfoDigestPure(context: __compactRuntime.CircuitContext<PS>,
                           nameHash_0: Uint8Array,
                           descriptionHash_0: Uint8Array,
                           scopeHash_0: Uint8Array,
                           rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, bigint>;
  accessLevelMeetsPure(context: __compactRuntime.CircuitContext<PS>,
                       level_0: number,
                       required_0: number): __compactRuntime.CircuitResults<PS, boolean>;
  submitTaskCommitmentPure(context: __compactRuntime.CircuitContext<PS>,
                           taskId_0: Uint8Array,
                           segmentId_0: Uint8Array,
                           contractorId_0: Uint8Array,
                           timestamp_0: bigint,
                           status_0: number,
                           reportHash_0: Uint8Array,
                           measurementsHash_0: Uint8Array,
                           rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, Uint8Array>;
  memberAccessCommitmentPure(context: __compactRuntime.CircuitContext<PS>,
                             level_0: number,
                             rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, Uint8Array>;
  projectInfoCommitmentPure(context: __compactRuntime.CircuitContext<PS>,
                            nameHash_0: Uint8Array,
                            descriptionHash_0: Uint8Array,
                            scopeHash_0: Uint8Array,
                            rand_0: Uint8Array): __compactRuntime.CircuitResults<PS, Uint8Array>;
}

export type Ledger = {
  roleRegistry: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): number;
    [Symbol.iterator](): Iterator<[Uint8Array, number]>
  };
  taskCommitments: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  approvedContractors: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<[Uint8Array, boolean]>
  };
  nonces: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  identityStatus: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<[Uint8Array, boolean]>
  };
  readonly projectInfoCommitment: Uint8Array;
  memberCommitments: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  membershipLog: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): { identityHash: Uint8Array,
                             levelCommitment: Uint8Array,
                             actingAdmin: Uint8Array
                           };
    [Symbol.iterator](): Iterator<[bigint, { identityHash: Uint8Array, levelCommitment: Uint8Array, actingAdmin: Uint8Array
}]>
  };
  readonly membershipLogSeq: bigint;
}

export type ContractReferenceLocations = any;

export declare const contractReferenceLocations : ContractReferenceLocations;

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>): __compactRuntime.ConstructorResult<PS>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
