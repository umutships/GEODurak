export function shouldEnableDevGeofence(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env.NODE_ENV === 'test' ||
    (env.NODE_ENV === 'development' && env.DEV_GEOFENCE_ENABLED === 'true')
  );
}
