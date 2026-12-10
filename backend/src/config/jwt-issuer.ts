export function jwtIssuer(databaseName: string, secretVersion = '1'): string {
  return `geodurak:${databaseName}:jwt-v${secretVersion}`;
}
