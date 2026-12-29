import { compare as compareSemver, valid as validSemver } from 'semver';

/**
 * Colour of a version compared with a reference one, as on the dashboard: newer is green, older is red,
 * equal (or not comparable) is muted.
 */
export function getComparedVersionClass(mainVersion: string, comparedVersion: string): string {
  const normalizedMainVersion = validSemver(mainVersion);
  const normalizedComparedVersion = validSemver(comparedVersion);
  if (!normalizedMainVersion || !normalizedComparedVersion) return 'text-muted-foreground';

  const comparison = compareSemver(normalizedComparedVersion, normalizedMainVersion);
  if (comparison < 0) return 'text-red-600 dark:text-red-400';
  if (comparison > 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-muted-foreground';
}
