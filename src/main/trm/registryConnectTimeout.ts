import http from 'node:http';
import https from 'node:https';
import type { Duplex } from 'node:stream';
import * as Core from 'trm-core';

/** Time allowed to resolve, reach and (https) handshake with a registry, not to answer a request. */
export const REGISTRY_CONNECT_TIMEOUT_MS = 5_000;

// Same options as Node's global agents.
const AGENT_OPTIONS: http.AgentOptions = { keepAlive: true, scheduling: 'lifo', timeout: 5_000 };

function limitConnectTime<T extends Duplex | null | undefined>(socket: T, connectedEvent: string, host: unknown): T {
  if (!socket) return socket;
  const timer = setTimeout(() => {
    socket.destroy(Object.assign(
      new Error(`Connection to ${host || 'registry'} timed out after ${REGISTRY_CONNECT_TIMEOUT_MS} ms`),
      { code: 'ETIMEDOUT' },
    ));
  }, REGISTRY_CONNECT_TIMEOUT_MS);
  const clear = () => clearTimeout(timer);
  socket.once(connectedEvent, clear);
  socket.once('close', clear);
  return socket;
}

class RegistryHttpAgent extends http.Agent {
  createConnection(...args: Parameters<http.Agent['createConnection']>): ReturnType<http.Agent['createConnection']> {
    return limitConnectTime(super.createConnection(...args), 'connect', args[0].host);
  }
}

class RegistryHttpsAgent extends https.Agent {
  createConnection(...args: Parameters<https.Agent['createConnection']>): ReturnType<https.Agent['createConnection']> {
    return limitConnectTime(super.createConnection(...args), 'secureConnect', args[0].host);
  }
}

interface RegistryAxiosInstance {
  defaults: { httpAgent?: http.Agent; httpsAgent?: https.Agent };
}

let installed = false;

/**
 * A network that silently drops the registry traffic (e.g. a customer VPN) leaves requests hanging for
 * minutes. trm-core has no timeout option, and one on the whole request would break slow downloads and
 * publishes: only the connection is limited. trm-core replaces the axios instance of a registry when it
 * authenticates, so the agents are set on every assignment.
 */
export function installRegistryConnectTimeout(): void {
  if (installed) return;
  installed = true;

  const httpAgent = new RegistryHttpAgent(AGENT_OPTIONS);
  const httpsAgent = new RegistryHttpsAgent(AGENT_OPTIONS);
  const instances = new WeakMap<object, RegistryAxiosInstance>();
  Object.defineProperty(Core.RegistryV2.prototype, '_axiosInstance', {
    configurable: true,
    get(this: object) {
      return instances.get(this);
    },
    set(this: object, instance: RegistryAxiosInstance) {
      instance.defaults.httpAgent = httpAgent;
      instance.defaults.httpsAgent = httpsAgent;
      instances.set(this, instance);
    },
  });
}
