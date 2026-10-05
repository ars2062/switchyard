export const MIXED_PORT = 2080;
export const CLASH_API = "127.0.0.1:9090";

export function buildConfig(outbound: object, secret: string) {
  return {
    log: { level: "info" },
    inbounds: [{ type: "mixed", tag: "mixed-in", listen: "127.0.0.1", listen_port: MIXED_PORT }],
    outbounds: [{ ...outbound, tag: "proxy" }, { type: "direct", tag: "direct" }],
    route: { final: "proxy" },
    experimental: { clash_api: { external_controller: CLASH_API, secret } },
  };
}
