type ServiceStatus = { status: string; cancelled?: boolean };

export function bookingFulfillmentStatus(services: readonly ServiceStatus[]) {
  return services.length > 0 && services.every(({ status }) => status === 'confirmed')
    ? 'confirmed'
    : 'awaiting_operations';
}

export function canOpenTripMode(
  paymentStatus: string | undefined,
  services: readonly ServiceStatus[],
  fulfillmentStatus: ReturnType<typeof bookingFulfillmentStatus>,
): boolean {
  if (paymentStatus !== 'deposit_paid' && paymentStatus !== 'paid_in_full') return false;
  if (fulfillmentStatus === 'confirmed') return true;

  // A supplier cancellation should not hide the services that still run.
  return services.some(({ status }) => status === 'confirmed') &&
    services.some(({ cancelled }) => cancelled === true) &&
    services.every(({ status, cancelled }) =>
      status === 'confirmed' || status === 'pending' || cancelled === true);
}
