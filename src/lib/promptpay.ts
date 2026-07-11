function crc16(payload: string) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function field(id: string, value: string) {
  return `${id}${value.length.toString().padStart(2, "0")}${value}`;
}

function normalizePromptPayId(promptPayId: string) {
  const digits = promptPayId.replace(/\D/g, "");
  if (digits.length === 10) return `0066${digits.slice(1)}`;
  return digits;
}

export function createPromptPayPayload(promptPayId: string, amount: number) {
  const merchantAccount = field("00", "A000000677010111") + field("01", normalizePromptPayId(promptPayId));
  const amountText = amount.toFixed(2);
  const crcPlaceholder = "6304";
  const withoutCrc = [
    field("00", "01"),
    field("01", "12"),
    field("29", merchantAccount),
    field("53", "764"),
    field("54", amountText),
    field("58", "TH"),
    crcPlaceholder,
  ].join("");
  return `${withoutCrc}${crc16(withoutCrc)}`;
}
