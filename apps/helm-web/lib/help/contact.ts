/** Use only the address approved for traveler support. */
export function supportEmailHref(address: string | undefined, subject: string): string | null {
  const email = address?.trim();
  if (!email || !/^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email)) return null;
  return "mailto:" + email + "?subject=" + encodeURIComponent(subject);
}
