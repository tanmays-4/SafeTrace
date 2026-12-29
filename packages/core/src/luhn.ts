// Luhn checksum: the check digit every real payment card number satisfies.
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Card networks start with known prefixes; this cuts false alarms on random digit runs. */
export function plausibleCardPrefix(digits: string): boolean {
  return /^(4|5[1-5]|2[2-7]|3[47]|6011|65|35)/.test(digits);
}
