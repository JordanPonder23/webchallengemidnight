// This file is part of midnightntwrk/example-counter.
// Copyright (C) 2025 Midnight Foundation
// SPDX-License-Identifier: Apache-2.0

import { type WalletContext } from './api';
import { stdin as input, stdout as output } from 'node:process';
import { createInterface, type Interface } from 'node:readline/promises';
import { type Logger } from 'pino';
import { type StartedDockerComposeEnvironment, type DockerComposeEnvironment } from 'testcontainers';
import { type PipelineProviders, type DeployedPipelineContract } from './common-types';
import { type Config, StandaloneConfig } from './config';
import * as api from './api';

let logger: Logger;

const GENESIS_MINT_WALLET_SEED = '0000000000000000000000000000000000000000000000000000000000000001';

// ─── Display Helpers ────────────────────────────────────────────────────────

const BANNER = `
╔══════════════════════════════════════════════════════════════╗
║                                                              ║
║              Pipeline Audit Contract                         ║
║              ─────────────────────                           ║
║              Privacy-preserving maintenance log demo         ║
║                                                              ║
╚══════════════════════════════════════════════════════════════╝
`;

const DIVIDER = '──────────────────────────────────────────────────────────────';

// ─── Menu Helpers ──────────────────────────────────────────────────────────

const WALLET_MENU = `
${DIVIDER}
  Wallet Setup
${DIVIDER}
  [1] Create a new wallet
  [2] Restore wallet from seed
  [3] Exit
${'─'.repeat(62)}
> `;

const contractMenu = (dustBalance: string) => `
${DIVIDER}
  Contract Actions${dustBalance ? `                    DUST: ${dustBalance}` : ''}
${DIVIDER}
  [1] Deploy pipeline audit contract
  [2] Join existing pipeline contract
  [3] Monitor DUST balance
  [4] Exit
${'─'.repeat(62)}
> `;

const pipelineMenu = (dustBalance: string) => `
${DIVIDER}
  Pipeline Actions${dustBalance ? `                     DUST: ${dustBalance}` : ''}
${DIVIDER}
  [1] Add contractor to whitelist
  [2] Submit maintenance task
  [3] Display contract state
  [4] Exit
${'─'.repeat(62)}
> `;

// ─── Wallet Setup ───────────────────────────────────────────────────────────

const buildWalletFromSeed = async (config: Config, rli: Interface): Promise<WalletContext> => {
  const seed = await rli.question('Enter your wallet seed: ');
  return await api.buildWalletAndWaitForFunds(config, seed);
};

const buildWallet = async (config: Config, rli: Interface): Promise<WalletContext | null> => {
  if (config instanceof StandaloneConfig) {
    return await api.buildWalletAndWaitForFunds(config, GENESIS_MINT_WALLET_SEED);
  }

  while (true) {
    const choice = await rli.question(WALLET_MENU);
    switch (choice.trim()) {
      case '1':
        return await api.buildFreshWallet(config);
      case '2':
        return await buildWalletFromSeed(config, rli);
      case '3':
        return null;
      default:
        logger.error(`Invalid choice: ${choice}`);
    }
  }
};

// ─── Contract Interaction ───────────────────────────────────────────────────

const getDustLabel = async (wallet: api.WalletContext['wallet']): Promise<string> => {
  try {
    const dust = await api.getDustBalance(wallet);
    return dust.available.toLocaleString();
  } catch {
    return '';
  }
};

const joinContract = async (providers: PipelineProviders, rli: Interface): Promise<DeployedPipelineContract> => {
  const contractAddress = await rli.question('Enter the contract address (hex): ');
  return await api.joinContract(providers, contractAddress);
};

const startDustMonitor = async (wallet: api.WalletContext['wallet'], rli: Interface): Promise<void> => {
  console.log('');
  const stopPromise = rli.question('  Press Enter to return to menu...\n').then(() => {});
  await api.monitorDustBalance(wallet, stopPromise);
  console.log('');
};

/**
 * Helper: Convert a string to a fixed-length byte array (Bytes<32>).
 * Pads with zeros if shorter, truncates if longer.
 */
const stringToBytes32 = (str: string): number[] => {
  const encoder = new TextEncoder();
  const bytes = Array.from(encoder.encode(str));
  while (bytes.length < 32) bytes.push(0);
  return bytes.slice(0, 32);
};

/**
 * Helper: Convert a string to a fixed-length byte array (Bytes<16>).
 */
const stringToBytes16 = (str: string): number[] => {
  const encoder = new TextEncoder();
  const bytes = Array.from(encoder.encode(str));
  while (bytes.length < 16) bytes.push(0);
  return bytes.slice(0, 16);
};

/**
 * Prompt user for contractor name and add to whitelist.
 */
const handleAddContractor = async (
  pipelineContract: DeployedPipelineContract,
  rli: Interface,
): Promise<void> => {
  const name = await rli.question('Enter contractor name (e.g. "Acme Pipeline Services"): ');
  const nameBytes = stringToBytes32(name);
  await api.withStatus(`Adding contractor "${name}"`, () =>
    api.addContractor(pipelineContract, nameBytes as any),
  );
};

/**
 * Prompt user for task details and submit a maintenance task.
 */
const handleSubmitTask = async (
  pipelineContract: DeployedPipelineContract,
  rli: Interface,
): Promise<void> => {
  const taskIdStr = await rli.question('Task ID (e.g. "TASK-001"): ');
  const segmentIdStr = await rli.question('Segment ID (e.g. "SEG-NORTH-42"): ');
  const contractorName = await rli.question('Contractor name (must be whitelisted): ');
  const timestampStr = await rli.question('Timestamp (unix seconds, or press Enter for now): ');
  const statusStr = await rli.question('Status (PENDING/COMPLETED/FAILED): ');
  const reportHashStr = await rli.question('Report hash (hex, or press Enter for placeholder): ');

  const timestamp = timestampStr.trim() === ''
    ? BigInt(Math.floor(Date.now() / 1000))
    : BigInt(timestampStr.trim());

  const taskId = stringToBytes32(taskIdStr);
  const segmentId = stringToBytes32(segmentIdStr);
  const contractorBytes = stringToBytes32(contractorName);
  const statusBytes = stringToBytes16(statusStr);
  const reportHash = reportHashStr.trim() === ''
    ? stringToBytes32('placeholder-hash')
    : stringToBytes32(reportHashStr);

  // Private data — these are opaque types
  const measurements = JSON.stringify({
    pressure: "72.4 PSI",
    temperature: "68°F",
    corrosionRate: "0.12 mm/year",
    notes: "Inspection completed. No anomalies detected.",
  });

  // Placeholder signature (in production, this would be a real cryptographic signature)
  const signature = Array.from(new TextEncoder().encode('mock-signature-' + taskIdStr));

  await api.withStatus('Submitting maintenance task', () =>
    api.submitTask(
      pipelineContract,
      taskId as any,
      segmentId as any,
      contractorBytes as any,
      timestamp as any,
      statusBytes as any,
      reportHash as any,
      measurements as any,
      signature as any,
    ),
  );
};

/**
 * Deploy or join flow.
 */
const deployOrJoin = async (
  providers: PipelineProviders,
  walletCtx: api.WalletContext,
  rli: Interface,
): Promise<DeployedPipelineContract | null> => {
  while (true) {
    const dustLabel = await getDustLabel(walletCtx.wallet);
    const choice = await rli.question(contractMenu(dustLabel));
    switch (choice.trim()) {
      case '1':
        try {
          const contract = await api.withStatus('Deploying pipeline contract', () =>
            api.deploy(providers, { placeholder: 0 }),
          );
          console.log(`  Contract deployed at: ${contract.deployTxData.public.contractAddress}\n`);
          return contract;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.log(`\n  ✗ Deploy failed: ${msg}`);
          if (e instanceof Error && e.cause) {
            let cause: unknown = e.cause;
            let depth = 0;
            while (cause && depth < 5) {
              const causeMsg =
                cause instanceof Error
                  ? `${cause.message}\n      ${cause.stack?.split('\n').slice(1, 3).join('\n      ') ?? ''}`
                  : String(cause);
              console.log(`    cause: ${causeMsg}`);
              cause = cause instanceof Error ? cause.cause : undefined;
              depth++;
            }
          }
          if (msg.toLowerCase().includes('dust') || msg.toLowerCase().includes('no dust')) {
            console.log('    Insufficient DUST for transaction fees. Use option [3] to monitor your balance.');
          }
          console.log('');
        }
        break;
      case '2':
        try {
          return await joinContract(providers, rli);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.log(`  ✗ Failed to join contract: ${msg}\n`);
        }
        break;
      case '3':
        await startDustMonitor(walletCtx.wallet, rli);
        break;
      case '4':
        return null;
      default:
        console.log(`  Invalid choice: ${choice}`);
    }
  }
};

/**
 * Main interaction loop: add contractors, submit tasks, query state.
 */
const mainLoop = async (providers: PipelineProviders, walletCtx: api.WalletContext, rli: Interface): Promise<void> => {
  const pipelineContract = await deployOrJoin(providers, walletCtx, rli);
  if (pipelineContract === null) {
    return;
  }

  while (true) {
    const dustLabel = await getDustLabel(walletCtx.wallet);
    const choice = await rli.question(pipelineMenu(dustLabel));
    switch (choice.trim()) {
      case '1':
        try {
          await handleAddContractor(pipelineContract, rli);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.log(`  ✗ Add contractor failed: ${msg}\n`);
        }
        break;
      case '2':
        try {
          await handleSubmitTask(pipelineContract, rli);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.log(`  ✗ Submit task failed: ${msg}\n`);
        }
        break;
      case '3':
        await api.displayPipelineState(providers, pipelineContract);
        break;
      case '4':
        return;
      default:
        console.log(`  Invalid choice: ${choice}`);
    }
  }
};

// ─── Docker Port Mapping ────────────────────────────────────────────────────

const mapContainerPort = (env: StartedDockerComposeEnvironment, url: string, containerName: string) => {
  const mappedUrl = new URL(url);
  const container = env.getContainer(containerName);
  mappedUrl.port = String(container.getFirstMappedPort());
  return mappedUrl.toString().replace(/\/+$/, '');
};

// ─── Entry Point ────────────────────────────────────────────────────────────

export const run = async (config: Config, _logger: Logger, dockerEnv?: DockerComposeEnvironment): Promise<void> => {
  logger = _logger;
  api.setLogger(_logger);

  console.log(BANNER);

  const rli = createInterface({ input, output, terminal: true });
  let env: StartedDockerComposeEnvironment | undefined;

  try {
    if (dockerEnv !== undefined) {
      env = await dockerEnv.up();

      if (config instanceof StandaloneConfig) {
        config.indexer = mapContainerPort(env, config.indexer, 'counter-indexer');
        config.indexerWS = mapContainerPort(env, config.indexerWS, 'counter-indexer');
        config.node = mapContainerPort(env, config.node, 'counter-node');
        config.proofServer = mapContainerPort(env, config.proofServer, 'counter-proof-server');
      }
    }

    const walletCtx = await buildWallet(config, rli);
    if (walletCtx === null) {
      return;
    }

    try {
      const providers = await api.withStatus('Configuring providers', () => api.configureProviders(walletCtx, config));
      console.log('');

      await mainLoop(providers, walletCtx, rli);
    } catch (e) {
      if (e instanceof Error) {
        logger.error(`Error: ${e.message}`);
        logger.debug(`${e.stack}`);
      } else {
        throw e;
      }
    } finally {
      try {
        await walletCtx.wallet.stop();
      } catch (e) {
        logger.error(`Error stopping wallet: ${e}`);
      }
    }
  } finally {
    rli.close();
    rli.removeAllListeners();

    if (env !== undefined) {
      try {
        await env.down();
      } catch (e) {
        logger.error(`Error shutting down docker environment: ${e}`);
      }
    }

    logger.info('Goodbye.');
  }
};
