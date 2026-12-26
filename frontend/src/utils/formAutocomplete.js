const sensitiveField = /\b(password|passcode|otp|one[-\s]?time(?: code)?|authenticator|recovery code|verification code|activation code|invitation code|membership code|organization code|security code|mfa|2fa|license number|licence number|vehicle registration|document|booking id|user id|ride id|reference)\b/i;
const sensitiveAutocomplete = new Set(["current-password", "new-password", "one-time-code"]);

export const getFormAutocomplete = (label, type, explicitValue) => {
  const fieldLabel = String(label || "").trim();

  if (
    type === "password" ||
    sensitiveField.test(fieldLabel) ||
    sensitiveAutocomplete.has(explicitValue)
  ) {
    return "off";
  }
  if (explicitValue) return explicitValue;
  if (type === "email") return "email";
  if (type === "tel" || /\b(phone|telephone)\b/i.test(fieldLabel)) return "tel";
  if (/^(organization name|official organization name)$/i.test(fieldLabel)) {
    return "organization";
  }
  if (/^(full name|name(?:\s*\(optional\))?|legal name for identity verification|representative full name|main administrator name)$/i.test(fieldLabel)) {
    return "name";
  }
  if (/^(complete )?address$/i.test(fieldLabel)) return "street-address";
  if (/^city$/i.test(fieldLabel)) return "address-level2";
  if (/^(state|state \/ region)$/i.test(fieldLabel)) {
    return "address-level1";
  }
  if (/^country$/i.test(fieldLabel)) return "country-name";
  if (/^(postal|zip)( code)?$/i.test(fieldLabel)) return "postal-code";

  return undefined;
};
