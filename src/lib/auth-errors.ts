/** Shown when an email isn't allowed to register (LectureLoop is NYU-only). */
export const NYU_ONLY_MESSAGE =
  "LectureLoop is only open to NYU students. Please use your @nyu.edu or @stern.nyu.edu email.";

/**
 * Turns a Supabase auth error into a message people understand. Shared by the student
 * sign-in (/auth) and the admin sign-in (/admin) so both say the same thing.
 */
export function friendlyAuthError(message: string): string {
  // Supabase reports the database's NYU-only check as a generic error; explain it instead.
  if (/database error saving new user|only open to NYU|check_violation/i.test(message))
    return NYU_ONLY_MESSAGE;
  // Supabase's email sending limit (many sign-ups or resets at once).
  if (/rate limit|over_email_send_rate_limit|too many requests/i.test(message))
    return "We're sending a lot of emails right now. Please wait a few minutes and try again.";
  if (/for security purposes, you can only request this after/i.test(message))
    return "Please wait a minute before asking for another email.";
  if (/email not confirmed/i.test(message))
    return "Please confirm your email first: open the link we sent to your NYU inbox.";
  if (/invalid login credentials/i.test(message))
    return 'That email and password don\'t match. Try again, or use "Forgot password?".';
  return message;
}

/** True when the message (raw or friendly) means the email and password don't match. */
export function isWrongCredentials(message: string): boolean {
  return /invalid login credentials|email and password don't match/i.test(message);
}
