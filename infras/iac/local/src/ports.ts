import { fnv1a32 } from '@workspace/deployment-id';

export interface LocalPorts {
  o2: number;
  ingressHttp: number;
  ingressHttps: number;
}

const PORT_STRIDE = 10;
const PORT_SLOTS = 300;
const PORT_BASE = 10_000;

export const pickLocalPorts = (schema: string): LocalPorts => {
  const base = PORT_BASE + (fnv1a32(schema) % PORT_SLOTS) * PORT_STRIDE;
  return {
    o2: base + 1,
    ingressHttp: base + 2,
    ingressHttps: base + 3,
  };
};
