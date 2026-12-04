export const heroVersions = { a: 'pipeline-review-a', b: 'pipeline-review-b' } as const;
export const contactFirstVersions = { a: 'squeeze-quotes-a', b: 'squeeze-quotes-b' } as const;
export const sectorFirstVersions = { a: 'squeeze-sector-a', b: 'squeeze-sector-b' } as const;
export const squeezeVersions = { a: 'squeeze-email-a', b: 'squeeze-email-b' } as const;
export type HeroArm = keyof typeof heroVersions;
export const heroCookie = 'pb_squeeze_quotes_v1';

export function isHeroArm(value: unknown): value is HeroArm {
  return value === 'a' || value === 'b';
}
