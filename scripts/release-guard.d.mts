export function validateBuildInfo(args: {
  info: unknown;
  expectedVersion: string;
  currentHead: string;
  payloadVersion?: string | null;
}): { ok: boolean; errors: string[] };

export function staleArtifactNames(names: string[], currentZipName: string): string[];
