import { s3FromScriptEnv } from './lib/node-s3';

// Check that the Worker's credentials can list the configured bucket before deployment.
await s3FromScriptEnv([]).list({ prefix: 'baselines/', maxKeys: 1 });
