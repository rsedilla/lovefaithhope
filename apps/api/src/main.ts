import { createApp, mailerFor } from './app.js';
import { ConfigError, loadConfig } from './config/config.js';
import { log } from './common/logger.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    // ConfigError messages name the variable, never its value.
    log('error', 'startup.config_invalid', {
      reason: error instanceof ConfigError ? error.message : 'unknown',
    });
    process.exit(1);
  }

  const app = await createApp(config, mailerFor(config));
  await app.listen(config.port, '0.0.0.0');
  log('info', 'startup.listening', {
    port: config.port,
    appEnv: config.appEnv,
    accounts: config.accountsOn ? 'on' : 'off',
    mailTransport: config.mailTransport,
    feeList: config.feeList.length > 0 ? 'set' : 'not_set',
  });
}

main().catch((error: unknown) => {
  log('error', 'startup.failed', {
    errorName: error instanceof Error ? error.name : 'unknown',
    reason: error instanceof Error && error.name === 'StartupError' ? error.message : undefined,
  });
  process.exit(1);
});
