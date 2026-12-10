export interface TraefikStaticOptions {
  dockerNetwork: string;
}

export const traefikCommandArgs = ({
  dockerNetwork,
}: TraefikStaticOptions): string[] => [
  '--providers.docker=true',
  '--providers.docker.exposedByDefault=false',
  `--providers.docker.network=${dockerNetwork}`,
  '--entrypoints.web.address=:80',
];

export const cfOnlyMiddlewareLabels = (
  cfIpRanges: string[],
): Record<string, string> => ({
  'traefik.http.middlewares.cf-only.ipallowlist.sourcerange':
    cfIpRanges.join(','),
});

export const o2RouterLabels = (host: string): Record<string, string> => ({
  'traefik.enable': 'true',
  [`traefik.http.routers.o2.rule`]: `Host(\`${host}\`)`,
  [`traefik.http.routers.o2.entrypoints`]: 'web',
  [`traefik.http.routers.o2.middlewares`]: 'cf-only@docker',
  [`traefik.http.services.o2.loadbalancer.server.port`]: '5080',
});
