/**
 * Accept only absolute public web URLs. Keeping this small helper shared by
 * the merchant form and Convex mutation prevents a link that previews in the
 * browser from being rejected only after a merchant submits it.
 */
export function optionalHttpUrl(value?: string, label = "URL"): string | undefined {
  const url = value?.trim();
  if (!url) return undefined;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
  } catch {
    throw new Error(`${label} must be a valid http(s) URL.`);
  }

  return url;
}
