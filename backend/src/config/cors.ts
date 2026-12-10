export function getAllowedOrigins(): string[] | false {
  const configured = process.env.CORS_ORIGIN
    ?.split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

  return configured?.length ? configured : false;
}
