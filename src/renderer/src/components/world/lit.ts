/** Wood in the light of the hour: at night the shade of the sky lies over it. */
export const lit = (color: string) => `color-mix(in srgb, ${color}, var(--shade) calc(var(--lamps) * 26%))`
