import type * as MainModule from '../src/index.ts';
import type { Env } from '../cloudflare.config.ts';

declare global {
  namespace Cloudflare {
    interface Env extends InferWorkerEnv {}
    interface GlobalProps {
      mainModule: typeof MainModule;
    }
  }
}

type InferWorkerEnv = Env;

export {};
