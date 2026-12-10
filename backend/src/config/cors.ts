export function getAllowedOrigins(): string[] | false {
  const configured = process.env.CORS_ORIGIN?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return configured?.length ? configured : false;
}

export function corsOriginCallback(
  origin: string | undefined,
  callback: (error: Error | null, allowed?: boolean) => void,
): void {
  const allowedOrigins = getAllowedOrigins();
  callback(
    null,
    !origin || (allowedOrigins !== false && allowedOrigins.includes(origin)),
  );
}
