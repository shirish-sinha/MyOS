/**
 * Date and time formatting helpers
 */

export function getGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) {
    return 'Good morning';
  } else if (hour < 18) {
    return 'Good afternoon';
  } else {
    return 'Good evening';
  }
}

export function formatCurrentDate(now: Date = new Date()): {
  weekday: string;
  formatted: string;
} {
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
  const formatted = now.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return { weekday, formatted };
}
