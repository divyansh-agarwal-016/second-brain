export declare const DEVELOPMENT_BACKEND_URL: string;
export declare function isLocalNetworkHost(hostname: string): boolean;
export declare function resolveBackendUrl(
  configuredValue: string | undefined,
  mode: "development" | "production",
): string;
export declare function isPlaceholderHost(hostname: string): boolean;
