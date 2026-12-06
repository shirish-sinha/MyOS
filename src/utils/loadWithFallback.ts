export type LoadResult<PrimaryData, FallbackData> =
  | { data: PrimaryData; isFallback: false }
  | { data: FallbackData; isFallback: true; primaryError: unknown };

/** Run the primary loader first and use fallback only when it rejects. */
export async function loadWithFallback<PrimaryData, FallbackData>(
  primaryLoader: () => Promise<PrimaryData>,
  fallbackLoader: () => Promise<FallbackData>
): Promise<LoadResult<PrimaryData, FallbackData>> {
  try {
    return { data: await primaryLoader(), isFallback: false };
  } catch (primaryError) {
    return {
      data: await fallbackLoader(),
      isFallback: true,
      primaryError,
    };
  }
}
