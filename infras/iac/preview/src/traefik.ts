export interface PreviewRouterInput {
  routerName: string;
  host: string;
  port: number;
}

export const previewRouterLabels = ({
  routerName,
  host,
  port,
}: PreviewRouterInput): Record<string, string> => ({
  'traefik.enable': 'true',
  [`traefik.http.routers.${routerName}.rule`]: `Host(\`${host}\`)`,
  [`traefik.http.routers.${routerName}.entrypoints`]: 'web',
  [`traefik.http.routers.${routerName}.middlewares`]: 'cf-only@docker',
  [`traefik.http.services.${routerName}.loadbalancer.server.port`]:
    String(port),
});
