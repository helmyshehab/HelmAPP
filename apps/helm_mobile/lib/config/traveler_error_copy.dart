/// Traveler-safe copy for recoverable load and auth failures.
///
/// Screens keep a Retry action. Raw exception text stays out of the UI.
const travelerLoadFailureDetail = 'Check your connection and try again.';

const travelerSignInFailureDetail =
    'Could not sign in. Check your email and password, then try again.';

const travelerSignUpFailureDetail =
    'Could not create the account. Try again.';

const travelerSignOutFailureDetail = 'Could not sign out. Try again.';

const travelerTripOptionsFailureDetail =
    'Could not load trip options. Try again.';

const travelerTripOptionsGenerateFailureDetail =
    'Could not generate trip options. Try again.';
