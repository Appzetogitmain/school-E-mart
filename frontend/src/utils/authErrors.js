// The server answers a parent-login OTP request for a number it does not know with
// code ACCOUNT_NOT_FOUND. That is not a failure for a shopper who is not from any
// school: the login page uses it to offer "Continue as a customer" instead.
export const isAccountNotFound = (error) =>
  error?.response?.data?.code === 'ACCOUNT_NOT_FOUND';

// A customer name must be something a person typed, not just spaces.
export const cleanCustomerName = (value) => String(value || '').replace(/\s+/g, ' ').trim();

export const isValidCustomerName = (value) => cleanCustomerName(value).length >= 2;
