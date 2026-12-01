export const heroVersions = { a: 'pipeline-review-a', b: 'pipeline-review-b' } as const;
export const squeezeVersions = { a: 'squeeze-quotes-a', b: 'squeeze-quotes-b' } as const;
export type HeroArm = keyof typeof heroVersions;
export const heroCookie = 'pb_squeeze_quotes_v1';

export function isHeroArm(value: unknown): value is HeroArm {
  return value === 'a' || value === 'b';
}
