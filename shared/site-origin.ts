/**
 * Alamat situs untuk mesin pencari dan link yang dibagikan. Kalau tidak diatur, dipakai alamat yang
 * sedang dibuka, supaya tetap benar di server mana pun.
 */
export function siteOrigin(configured: string, opened: URL): string {
  if (!configured) return opened.origin
  return new URL(configured.includes('://') ? configured : `https://${configured}`).origin
}
