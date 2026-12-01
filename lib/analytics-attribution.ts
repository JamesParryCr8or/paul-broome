export const utmKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
export type Attribution = Partial<Record<(typeof utmKeys)[number], string>>;
