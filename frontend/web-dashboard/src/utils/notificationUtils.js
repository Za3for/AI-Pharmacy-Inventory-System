/**
 * Maps a notification's entity_type to the corresponding review/action route.
 */
export function resolveNotificationRoute(notification, isAdmin = true) {
  const type = String(notification?.entity_type || '').toLowerCase();
  if (type === 'ai_monitoring') return isAdmin ? '/ai-monitoring?tab=alerts' : '/alerts';
  if (type === 'ai_recommendation') return '/recommendations';
  if (type === 'transfer' || type === 'purchase') return '/operations';
  return '/alerts';
}
