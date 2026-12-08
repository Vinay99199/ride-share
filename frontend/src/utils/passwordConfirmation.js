export const getPasswordConfirmationError = (password, confirmation) => {
  if (!password || !confirmation || password === confirmation) return "";
  return "Passwords do not match.";
};
