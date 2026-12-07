import { Pipeline, type PipelinePrivateState } from '@midnight-ntwrk/counter-contract';
import type { MidnightProviders } from '@midnight-ntwrk/midnight-js/types';
import type { DeployedContract, FoundContract } from '@midnight-ntwrk/midnight-js/contracts';
import type { ProvableCircuitId } from '@midnight-ntwrk/compact-js';

export type PipelineCircuits = ProvableCircuitId<Pipeline.Contract<PipelinePrivateState>>;

export const PipelinePrivateStateId = 'pipelinePrivateState';

export type PipelineProviders = MidnightProviders<PipelineCircuits, typeof PipelinePrivateStateId, PipelinePrivateState>;

export type PipelineContract = Pipeline.Contract<PipelinePrivateState>;

export type DeployedPipelineContract = DeployedContract<PipelineContract> | FoundContract<PipelineContract>;
