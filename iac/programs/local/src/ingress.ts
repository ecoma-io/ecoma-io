export interface IngressHostRoute {
  host: string;
  upstreamAddr: string;
}

export interface IngressConfigInput {
  hosts: readonly IngressHostRoute[];
  certDir: string;
  httpPort: number;
  httpsPort: number;
  upstreamTimeoutMs: number;
}

export const renderIngressConfig = (input: IngressConfigInput): string =>
  [
    'listeners:',
    '  - name: https',
    `    addr: 0.0.0.0:${input.httpsPort}`,
    '    tls: true',
    '  - name: http',
    `    addr: 0.0.0.0:${input.httpPort}`,
    '    tls: false',
    'tls:',
    '  default:',
    `    cert: ${input.certDir}/fbi.com.crt`,
    `    key: ${input.certDir}/fbi.com.key`,
    'edge:',
    '  country: "VN"',
    '  colo: "SGN"',
    'hosts:',
    ...input.hosts.flatMap((route) => [
      `  - host: "${route.host}"`,
      '    upstreams:',
      '      latest:',
      `        addr: "${route.upstreamAddr}"`,
      `        timeout_ms: ${input.upstreamTimeoutMs}`,
    ]),
    '',
  ].join('\n');
